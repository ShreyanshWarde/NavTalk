'use client';

import { useNavStore } from '@/store/useNavStore';
import { processSpatialTick } from '@/lib/spatial-engine';
import { tickSimulator } from '@/lib/simulator-engine';
import { AudioPipeline } from '@/lib/audio-pipeline';
import { GeminiLiveClient } from '@/lib/gemini-live-client';
import {
  acquireHardwareLocks,
  primeSilentKeepalive,
} from '@/lib/hardware-locks';
import { saveRecentDestination } from '@/lib/local-preferences';
import {
  formatArrivalTrigger,
  formatRerouteTrigger,
  formatThresholdTrigger,
} from '@/lib/prompts';
import type { LatLng, NormalizedRoute } from '@/types/navigation';

export class NavigationController {
  private audio = new AudioPipeline();
  private gemini: GeminiLiveClient | null = null;
  private teardownHardware: (() => void) | null = null;
  private geoWatchId: number | null = null;
  private simInterval: ReturnType<typeof setInterval> | null = null;
  private lastSimTick = 0;
  private offRouteDriftUntil = 0;
  private driftHeading: number | null = null;
  private firstFix = true;
  private pushToTalkActive = false;

  async start(): Promise<void> {
    // Prime keepalive audio synchronously on the click gesture before any awaits
    primeSilentKeepalive();

    const store = useNavStore.getState();
    store.setIsStarting(true);
    store.setErrorMessage(null);

    try {
      // 1. Unlock audio + mic on user gesture (non-fatal if blocked/insecure origin)
      let audioReady = false;
      let audioFailureReason = '';
      try {
        await this.audio.unlockAndStart((chunk) => {
          this.gemini?.sendAudioChunk(chunk);
        });
        audioReady = true;
      } catch (audioErr) {
        audioFailureReason =
          audioErr instanceof Error ? audioErr.message : 'Audio initialization failed';
        console.warn('Audio pipeline unavailable, continuing without voice:', audioErr);
      }

      // 2. Hardware locks
      this.teardownHardware = await acquireHardwareLocks({
        onToggleTalk: () => this.toggleTalk(),
        onRepeatLast: () => this.repeatLast(),
      });

      // 3. Compute route
      const route = await this.computeRoute();
      store.setRoute(route);
      if (store.destinationPlaceId && store.destinationName) {
        const updated = saveRecentDestination({
          placeId: store.destinationPlaceId,
          mainText: store.destinationName,
          secondaryText: store.destinationSecondaryText,
          fullText: store.destinationSecondaryText
            ? `${store.destinationName}, ${store.destinationSecondaryText}`
            : store.destinationName,
        });
        store.setRecentDestinations(updated);
      }
      store.setNavigationStatus('NAVIGATING');
      store.setSimulatorPlaying(store.simulatorEnabled);

      // 4. Connect Gemini Live (only if audio pipeline is ready)
      if (audioReady) {
        this.gemini = new GeminiLiveClient({
          audio: this.audio,
          voiceName: store.voiceName,
          onControlNavigation: (action) => {
            if (action === 'STOP_NAVIGATION') void this.stop();
            if (action === 'TOGGLE_MUTE') {
              const muted = !useNavStore.getState().isMuted;
              useNavStore.getState().setIsMuted(muted);
              this.audio.setMuted(muted);
            }
            if (action === 'FORCE_REROUTE') void this.reroute();
          },
          onForceReroute: () => void this.reroute(),
        });

        try {
          await this.gemini.connect();
        } catch (err) {
          console.warn('Gemini Live unavailable, continuing without voice', err);
          store.addTranscript({
            role: 'system',
            text: 'Voice co-pilot unavailable — navigation map still active. Check GEMINI_API_KEY.',
            timestamp: Date.now(),
          });
          store.setVoiceOrbState('disconnected');
        }
      } else {
        store.addTranscript({
          role: 'system',
          text: `Voice co-pilot unavailable (${audioFailureReason}) — navigation map still active.`,
          timestamp: Date.now(),
        });
        store.setVoiceOrbState('disconnected');
      }

      // 5. Start GPS or simulator loop
      if (store.simulatorEnabled) {
        this.startSimulatorLoop();
      } else {
        this.startGeolocationWatch();
      }
    } catch (error) {
      await this.audio.stop().catch(() => undefined);
      this.teardownHardware?.();
      this.teardownHardware = null;
      store.setErrorMessage(
        error instanceof Error ? error.message : 'Failed to start navigation'
      );
      store.setNavigationStatus('SETUP');
    } finally {
      useNavStore.getState().setIsStarting(false);
    }
  }

  private async computeRoute(from?: LatLng): Promise<NormalizedRoute> {
    const store = useNavStore.getState();
    const origin =
      from ??
      store.telemetry.currentLocation ??
      store.origin;

    if (!origin) {
      throw new Error('Origin GPS location is unavailable');
    }

    const destination = store.destinationPlaceId
      ? { placeId: store.destinationPlaceId }
      : store.destination;

    if (!destination) {
      throw new Error('Please select a destination');
    }

    const res = await fetch('/api/routes/compute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin,
        destination,
        travelMode: store.travelMode,
        heading: store.telemetry.headingDegrees ?? undefined,
        destinationName: store.destinationName,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to compute route');
    }

    return data.route as NormalizedRoute;
  }

  private startGeolocationWatch(): void {
    if (!navigator.geolocation) {
      useNavStore
        .getState()
        .setErrorMessage('Geolocation is not supported in this browser');
      return;
    }

    this.geoWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        this.onGpsUpdate({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        }, {
          speedMps: pos.coords.speed && pos.coords.speed > 0 ? pos.coords.speed : 0,
          accuracyMeters: pos.coords.accuracy,
          headingDegrees: pos.coords.heading ?? null,
        });
      },
      (err) => {
        useNavStore.getState().setErrorMessage(err.message);
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
    );
  }

  private startSimulatorLoop(): void {
    this.lastSimTick = performance.now();
    this.simInterval = setInterval(() => {
      const now = performance.now();
      const deltaSeconds = Math.min(0.5, (now - this.lastSimTick) / 1000);
      this.lastSimTick = now;

      const store = useNavStore.getState();
      if (!store.route) return;

      const driftActive = performance.now() < this.offRouteDriftUntil;
      const sim = tickSimulator({
        route: store.route,
        progressMeters: store.simulatorProgressMeters,
        speed: store.simulatorSpeed,
        playing: store.simulatorPlaying,
        deltaSeconds,
        offRouteDriftActive: driftActive,
        driftHeading: this.driftHeading,
      });

      store.setSimulatorProgress(sim.progressMeters);
      this.onGpsUpdate(sim.location, {
        speedMps: sim.speedMps,
        accuracyMeters: 5,
        headingDegrees: sim.headingDegrees,
      });
    }, 250);
  }

  private onGpsUpdate(
    rawGps: LatLng,
    meta: {
      speedMps: number;
      accuracyMeters: number;
      headingDegrees: number | null;
    }
  ): void {
    const store = useNavStore.getState();
    const route = store.route;
    if (!route || store.navigationStatus === 'ARRIVED') {
      store.updateTelemetry({
        currentLocation: rawGps,
        ...meta,
        speedMetersPerSecond: meta.speedMps,
      });
      return;
    }

    const result = processSpatialTick({
      rawGps,
      speedMps: meta.speedMps,
      accuracyMeters: meta.accuracyMeters,
      headingDegrees: meta.headingDegrees,
      route,
      currentStepIndex: store.currentStepIndex,
      offRouteConsecutiveTicks: store.telemetry.offRouteConsecutiveTicks,
      isRerouting: store.isRerouting,
      isFirstFix: this.firstFix,
    });

    this.firstFix = false;
    store.updateTelemetry(result.telemetry);
    store.setCurrentStepIndex(result.currentStepIndex);
    store.setDistanceToManeuver(
      result.telemetry.distanceToManeuverMeters ?? 0
    );

    if (result.thresholdCrossing) {
      const crossing = result.thresholdCrossing;
      store.markThresholdAnnounced(crossing.stepIndex, crossing.level);
      this.gemini?.sendNavTrigger(
        formatThresholdTrigger(crossing),
        crossing.level === 'final'
      );
    }

    if (result.arrived) {
      store.setNavigationStatus('ARRIVED');
      this.gemini?.sendNavTrigger(
        formatArrivalTrigger(route.destinationName),
        true
      );
      store.setSimulatorPlaying(false);
    }

    if (result.shouldReroute) {
      void this.reroute();
    }
  }

  async reroute(): Promise<void> {
    const store = useNavStore.getState();
    if (store.isRerouting) return;

    const from = store.telemetry.currentLocation ?? store.origin;
    if (!from) return;

    store.setIsRerouting(true);
    store.setNavigationStatus('REROUTING');
    store.addTranscript({
      role: 'system',
      text: 'Off-route detected — recalculating…',
      timestamp: Date.now(),
    });

    try {
      const route = await this.computeRoute(from);
      store.setRoute(route);
      store.setNavigationStatus('NAVIGATING');
      this.firstFix = true;
      this.offRouteDriftUntil = 0;

      const first = route.steps[0];
      this.gemini?.sendNavTrigger(
        formatRerouteTrigger(
          first?.rawInstruction || 'Continue on the new route',
          first?.distanceMeters || 0
        ),
        true
      );
    } catch (error) {
      store.setErrorMessage(
        error instanceof Error ? error.message : 'Reroute failed'
      );
      store.setNavigationStatus('NAVIGATING');
    } finally {
      useNavStore.getState().setIsRerouting(false);
    }
  }

  simulateMissedTurn(): void {
    const store = useNavStore.getState();
    this.driftHeading = store.telemetry.headingDegrees ?? 0;
    this.offRouteDriftUntil = performance.now() + 6000;
    store.addTranscript({
      role: 'system',
      text: 'Simulator: injecting 80m perpendicular off-route drift for 6s',
      timestamp: Date.now(),
    });
  }

  toggleTalk(): void {
    const store = useNavStore.getState();
    if (store.listeningMode === 'PUSH_TO_TALK') {
      this.pushToTalkActive = !this.pushToTalkActive;
      if (this.pushToTalkActive) {
        this.gemini?.startPushToTalk();
        this.audio.setMuted(false);
        this.audio.playCue('start');
      } else {
        this.gemini?.endPushToTalk();
        this.audio.playCue('stop');
      }
      return;
    }

    // Hands-free: tap interrupts AI and plays listening cue
    this.bargeIn();
    this.audio.playCue('start');
  }

  bargeIn(): void {
    this.gemini?.bargeIn();
    this.audio.flushPlayback();
  }

  repeatLast(): void {
    const last = useNavStore.getState().spokenHistory.slice(-1)[0];
    if (!last) return;
    this.gemini?.sendNavTrigger(
      `[SYSTEM_NAV_TRIGGER: REPEAT]\nRepeat this announcement to the driver now: "${last.text}"`,
      true
    );
  }

  async stop(): Promise<void> {
    if (this.geoWatchId != null) {
      navigator.geolocation.clearWatch(this.geoWatchId);
      this.geoWatchId = null;
    }
    if (this.simInterval) {
      clearInterval(this.simInterval);
      this.simInterval = null;
    }
    await this.gemini?.disconnect();
    this.gemini = null;
    await this.audio.stop();
    this.teardownHardware?.();
    this.teardownHardware = null;
    this.pushToTalkActive = false;
    this.firstFix = true;
    this.offRouteDriftUntil = 0;
    this.driftHeading = null;
    useNavStore.getState().resetNavigation();
  }
}
