/**
 * Mic Float32 -> 16kHz Int16 PCM chunker for Gemini Live.
 * Posts base64 PCM chunks every ~100ms (1600 samples @ 16kHz).
 */
class PcmRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._targetRate = 16000;
    this._chunkSamples = 1600; // 100ms @ 16kHz
    this._ratio = sampleRate / this._targetRate;
    this._muted = false;

    this.port.onmessage = (event) => {
      if (event.data?.type === 'MUTE') this._muted = true;
      if (event.data?.type === 'UNMUTE') this._muted = false;
    };
  }

  _downsample(input) {
    if (sampleRate === this._targetRate) {
      return input;
    }
    const outLength = Math.floor(input.length / this._ratio);
    const result = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const idx = i * this._ratio;
      const i0 = Math.floor(idx);
      const i1 = Math.min(i0 + 1, input.length - 1);
      const frac = idx - i0;
      result[i] = input[i0] * (1 - frac) + input[i1] * frac;
    }
    return result;
  }

  _floatToInt16(float32) {
    const int16 = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return int16;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input || this._muted) return true;

    const down = this._downsample(input);
    for (let i = 0; i < down.length; i++) {
      this._buffer.push(down[i]);
    }

    while (this._buffer.length >= this._chunkSamples) {
      const chunk = this._buffer.splice(0, this._chunkSamples);
      const int16 = this._floatToInt16(Float32Array.from(chunk));
      this.port.postMessage({ type: 'PCM_CHUNK', buffer: int16.buffer }, [int16.buffer]);
    }

    return true;
  }
}

registerProcessor('pcm-recorder-worklet', PcmRecorderProcessor);
