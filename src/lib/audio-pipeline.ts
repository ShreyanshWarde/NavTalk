type PcmChunkHandler = (base64Pcm: string) => void;

export class AudioPipeline {
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private recorderNode: AudioWorkletNode | null = null;
  private playerNode: AudioWorkletNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private onPcmChunk: PcmChunkHandler | null = null;
  private muted = false;

  async unlockAndStart(onPcmChunk: PcmChunkHandler): Promise<void> {
    this.onPcmChunk = onPcmChunk;

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      throw new Error(
        'Voice requires HTTPS or http://localhost (current origin is not a secure context).'
      );
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        'Microphone access (getUserMedia) is unavailable in this browser or context.'
      );
    }

    this.audioContext = new AudioContext({ sampleRate: 48000 });
    try {
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }

      if (!this.audioContext.audioWorklet) {
        throw new Error(
          'AudioWorklet is unavailable. Open the app via http://localhost:3000 or HTTPS.'
        );
      }

      await this.audioContext.audioWorklet.addModule('/worklets/pcm-recorder-worklet.js');
      await this.audioContext.audioWorklet.addModule('/worklets/pcm-player-worklet.js');

      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);
      this.recorderNode = new AudioWorkletNode(this.audioContext, 'pcm-recorder-worklet');
      this.playerNode = new AudioWorkletNode(this.audioContext, 'pcm-player-worklet');

      this.recorderNode.port.onmessage = (event) => {
        if (event.data?.type === 'PCM_CHUNK' && event.data.buffer && !this.muted) {
          this.onPcmChunk?.(arrayBufferToBase64(event.data.buffer));
        }
      };

      this.sourceNode.connect(this.recorderNode);
      // Recorder does not need to connect to destination
      this.playerNode.connect(this.audioContext.destination);
    } catch (error) {
      await this.stop().catch(() => undefined);
      throw error;
    }
  }

  playPcmBase64(base64: string): void {
    if (!this.playerNode) return;
    const buffer = base64ToArrayBuffer(base64);
    this.playerNode.port.postMessage({ type: 'PCM', buffer }, [buffer]);
  }

  /** Instant barge-in: flush playback ring buffer in <10ms */
  flushPlayback(): void {
    this.playerNode?.port.postMessage({ type: 'FLUSH' });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.recorderNode?.port.postMessage({ type: muted ? 'MUTE' : 'UNMUTE' });
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Short synthesized chime so the user hears when listening starts/stops. */
  playCue(kind: 'start' | 'stop'): void {
    const ctx = this.audioContext;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const notes = kind === 'start' ? [587.33, 880] : [659.25, 440];
    const peakGain = kind === 'start' ? 0.14 : 0.08;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = now + idx * 0.07;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peakGain, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t0);
      osc.stop(t0 + 0.095);
    });
  }

  async stop(): Promise<void> {
    this.flushPlayback();
    this.recorderNode?.disconnect();
    this.playerNode?.disconnect();
    this.sourceNode?.disconnect();
    this.mediaStream?.getTracks().forEach((t) => t.stop());
    await this.audioContext?.close().catch(() => undefined);

    this.recorderNode = null;
    this.playerNode = null;
    this.sourceNode = null;
    this.mediaStream = null;
    this.audioContext = null;
  }
}

export function createSilentWavDataUri(durationSeconds = 1): string {
  const sampleRate = 8000;
  const numSamples = sampleRate * durationSeconds;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  // samples already zeroed

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}
