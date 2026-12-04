'use client';

import {
  EndSensitivity,
  GoogleGenAI,
  Modality,
  type Session,
} from '@google/genai';
import { useNavStore } from '@/store/useNavStore';
import {
  NAVTALK_SYSTEM_INSTRUCTION,
  TOOL_DECLARATIONS,
} from '@/lib/prompts';
import type { AudioPipeline } from '@/lib/audio-pipeline';
import type {
  ControlNavigationAction,
  NavigationContextPayload,
  UpcomingStepPayload,
} from '@/types/gemini-live';

export type NavControlHandler = (action: ControlNavigationAction) => void;
export type ForceRerouteHandler = () => void;

interface GeminiLiveClientOptions {
  audio: AudioPipeline;
  voiceName?: string;
  onControlNavigation?: NavControlHandler;
  onForceReroute?: ForceRerouteHandler;
}

function buildNavigationContext(): NavigationContextPayload {
  const state = useNavStore.getState();
  const { route, currentStepIndex, telemetry, spokenHistory, navigationStatus } =
    state;
  const step = route?.steps[currentStepIndex] ?? null;
  const next = route?.steps[currentStepIndex + 1] ?? null;

  const remainingSteps = route?.steps.slice(currentStepIndex) ?? [];
  const remainingTripDistanceMeters = remainingSteps.reduce(
    (sum, s) => sum + s.distanceMeters,
    0
  );
  const remainingTripSeconds = remainingSteps.reduce(
    (sum, s) => sum + s.staticDurationSeconds,
    0
  );

  return {
    status: navigationStatus,
    travelMode: route?.travelMode ?? 'DRIVE',
    speedKmh: Math.round((telemetry.speedMetersPerSecond || 0) * 3.6),
    distanceToCurrentManeuverMeters: Math.round(
      telemetry.distanceToManeuverMeters || state.distanceToManeuverMeters || 0
    ),
    currentStep: step
      ? {
          stepIndex: step.stepIndex,
          maneuver: step.maneuver,
          instruction: step.rawInstruction,
          totalStepLengthMeters: step.distanceMeters,
        }
      : null,
    nextStepAfterThis: next
      ? {
          stepIndex: next.stepIndex,
          distanceAfterTurnMeters: next.distanceMeters,
          maneuver: next.maneuver,
          instruction: next.rawInstruction,
        }
      : null,
    remainingTripDistanceMeters: Math.round(remainingTripDistanceMeters),
    remainingTripMinutes: Math.max(1, Math.round(remainingTripSeconds / 60)),
    isOffRoute: telemetry.isOffRoute,
    lastSpokenAnnouncements: spokenHistory.slice(-3).map((s) => ({
      secondsAgo: Math.round((Date.now() - s.timestamp) / 1000),
      text: s.text,
    })),
  };
}

function buildUpcomingSteps(count = 3): UpcomingStepPayload[] {
  const state = useNavStore.getState();
  const { route, currentStepIndex } = state;
  if (!route) return [];
  const n = Math.min(5, Math.max(1, count));
  return route.steps.slice(currentStepIndex, currentStepIndex + n).map((s) => ({
    stepIndex: s.stepIndex,
    distanceMeters: s.distanceMeters,
    durationSeconds: s.staticDurationSeconds,
    maneuver: s.maneuver,
    instruction: s.rawInstruction,
  }));
}

export class GeminiLiveClient {
  private session: Session | null = null;
  private audio: AudioPipeline;
  private voiceName: string;
  private onControlNavigation?: NavControlHandler;
  private onForceReroute?: ForceRerouteHandler;
  private connected = false;
  private pendingTriggerTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: GeminiLiveClientOptions) {
    this.audio = options.audio;
    this.voiceName = options.voiceName ?? 'Puck';
    this.onControlNavigation = options.onControlNavigation;
    this.onForceReroute = options.onForceReroute;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<void> {
    const tokenRes = await fetch('/api/gemini/token', { method: 'POST' });
    if (!tokenRes.ok) {
      const err = await tokenRes.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to mint Gemini ephemeral token');
    }
    const { token } = (await tokenRes.json()) as { token: string };

    const model =
      process.env.NEXT_PUBLIC_GEMINI_LIVE_MODEL || 'gemini-3.1-flash-live-preview';

    const ai = new GoogleGenAI({
      apiKey: token,
      httpOptions: { apiVersion: 'v1alpha' },
    });

    const store = useNavStore.getState();

    this.session = await ai.live.connect({
      model,
      config: {
        responseModalities: [Modality.AUDIO],
        systemInstruction: NAVTALK_SYSTEM_INSTRUCTION,
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: this.voiceName },
          },
        },
        realtimeInputConfig: {
          automaticActivityDetection: {
            endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
            silenceDurationMs: 350,
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
        contextWindowCompression: { slidingWindow: {} },
        sessionResumption: {},
      },
      callbacks: {
        onopen: () => {
          this.connected = true;
          store.setVoiceOrbState(
            store.listeningMode === 'PUSH_TO_TALK' ? 'push_to_talk' : 'listening'
          );
          store.addTranscript({
            role: 'system',
            text: 'Gemini Live connected',
            timestamp: Date.now(),
          });
        },
        onmessage: (message) => {
          void this.handleMessage(message);
        },
        onerror: (e) => {
          console.error('Gemini Live error', e);
          useNavStore.getState().setErrorMessage('Voice co-pilot connection error');
          useNavStore.getState().setVoiceOrbState('disconnected');
        },
        onclose: () => {
          this.connected = false;
          useNavStore.getState().setVoiceOrbState('disconnected');
        },
      },
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async handleMessage(message: any): Promise<void> {
    const store = useNavStore.getState();

    if (message.serverContent?.interrupted) {
      this.audio.flushPlayback();
      store.setIsAiSpeaking(false);
      store.setVoiceOrbState(
        store.listeningMode === 'PUSH_TO_TALK' ? 'push_to_talk' : 'listening'
      );
    }

    const parts = message.serverContent?.modelTurn?.parts;
    if (parts) {
      for (const part of parts) {
        if (part.inlineData?.data) {
          store.setIsAiSpeaking(true);
          store.setVoiceOrbState('speaking');
          this.audio.playPcmBase64(part.inlineData.data);
        }
      }
    }

    if (message.serverContent?.inputTranscription?.text) {
      const text = message.serverContent.inputTranscription.text;
      store.setIsUserSpeaking(true);
      store.addTranscript({ role: 'user', text, timestamp: Date.now() });
    }

    if (message.serverContent?.outputTranscription?.text) {
      const text = message.serverContent.outputTranscription.text;
      store.addTranscript({ role: 'assistant', text, timestamp: Date.now() });
      const stepIndex = store.currentStepIndex;
      store.addSpokenInstruction({
        timestamp: Date.now(),
        stepIndex,
        text,
        distanceAtAnnouncementMeters: store.distanceToManeuverMeters,
      });
    }

    if (message.serverContent?.turnComplete) {
      store.setIsAiSpeaking(false);
      store.setIsUserSpeaking(false);
      store.setVoiceOrbState(
        store.listeningMode === 'PUSH_TO_TALK' ? 'push_to_talk' : 'listening'
      );
    }

    const toolCall = message.toolCall;
    if (toolCall?.functionCalls?.length) {
      store.setVoiceOrbState('thinking');
      store.addTranscript({
        role: 'system',
        text: `Tool: ${toolCall.functionCalls.map((f: { name: string }) => f.name).join(', ')}`,
        timestamp: Date.now(),
      });

      const functionResponses = [];
      for (const fc of toolCall.functionCalls) {
        const result = this.executeTool(fc.name, fc.args ?? {});
        functionResponses.push({
          id: fc.id,
          name: fc.name,
          response: { result },
        });
      }

      await this.session?.sendToolResponse({ functionResponses });
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private executeTool(name: string, args: Record<string, any>): unknown {
    if (name === 'get_navigation_context') {
      return buildNavigationContext();
    }
    if (name === 'get_upcoming_steps') {
      return { steps: buildUpcomingSteps(Number(args.count) || 3) };
    }
    if (name === 'control_navigation') {
      const action = String(args.action) as ControlNavigationAction;
      if (action === 'FORCE_REROUTE') {
        this.onForceReroute?.();
      }
      this.onControlNavigation?.(action);
      return { ok: true, action };
    }
    return { error: `Unknown tool: ${name}` };
  }

  sendAudioChunk(base64Pcm: string): void {
    if (!this.session || !this.connected) return;
    const store = useNavStore.getState();
    if (store.isMuted) return;
    if (
      store.listeningMode === 'PUSH_TO_TALK' &&
      store.voiceOrbState !== 'listening'
    ) {
      return;
    }

    void this.session.sendRealtimeInput({
      audio: {
        data: base64Pcm,
        mimeType: 'audio/pcm;rate=16000',
      },
    });
  }

  /**
   * Proactive turn announcement. Delays if user is speaking unless final.
   */
  sendNavTrigger(text: string, isFinal = false): void {
    if (!this.session || !this.connected) return;

    const dispatch = () => {
      useNavStore.getState().addTranscript({
        role: 'system',
        text: text.split('\n')[0] ?? text,
        timestamp: Date.now(),
      });
      void this.session?.sendClientContent({
        turns: [{ role: 'user', parts: [{ text }] }],
        turnComplete: true,
      });
    };

    if (this.pendingTriggerTimer) {
      clearTimeout(this.pendingTriggerTimer);
      this.pendingTriggerTimer = null;
    }

    const { isUserSpeaking } = useNavStore.getState();
    if (isUserSpeaking && !isFinal) {
      this.pendingTriggerTimer = setTimeout(dispatch, 1500);
    } else {
      dispatch();
    }
  }

  bargeIn(): void {
    this.audio.flushPlayback();
    useNavStore.getState().setIsAiSpeaking(false);
  }

  startPushToTalk(): void {
    useNavStore.getState().setVoiceOrbState('listening');
    useNavStore.getState().setIsUserSpeaking(true);
    this.bargeIn();
  }

  endPushToTalk(): void {
    useNavStore.getState().setIsUserSpeaking(false);
    useNavStore.getState().setVoiceOrbState('push_to_talk');
    if (this.session && this.connected) {
      void this.session.sendRealtimeInput({ audioStreamEnd: true });
    }
  }

  async disconnect(): Promise<void> {
    if (this.pendingTriggerTimer) clearTimeout(this.pendingTriggerTimer);
    try {
      this.session?.close();
    } catch {
      // ignore
    }
    this.session = null;
    this.connected = false;
  }
}
