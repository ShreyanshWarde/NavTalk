/**
 * 24kHz Int16 PCM ring-buffer player with instant FLUSH for barge-in (<10ms).
 */
class PcmPlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._capacity = 24000 * 30; // 30 seconds
    this._buffer = new Float32Array(this._capacity);
    this._write = 0;
    this._read = 0;
    this._available = 0;
    this._inputRate = 24000;
    this._ratio = this._inputRate / sampleRate;
    this._readFrac = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'FLUSH') {
        this._write = 0;
        this._read = 0;
        this._available = 0;
        this._readFrac = 0;
        this._buffer.fill(0);
        return;
      }
      if (msg.type === 'PCM' && msg.buffer) {
        this._enqueueBuffer(msg.buffer);
      }
    };
  }

  _enqueueBuffer(buffer) {
    const int16 = new Int16Array(buffer);
    for (let i = 0; i < int16.length; i++) {
      if (this._available >= this._capacity) break;
      const sample = int16[i] / 32768;
      this._buffer[this._write] = sample;
      this._write = (this._write + 1) % this._capacity;
      this._available++;
    }
  }

  process(_inputs, outputs) {
    const output = outputs[0]?.[0];
    if (!output) return true;

    for (let i = 0; i < output.length; i++) {
      if (this._available < 2) {
        output[i] = 0;
        continue;
      }

      const idx = this._read;
      const next = (idx + 1) % this._capacity;
      const frac = this._readFrac;
      output[i] = this._buffer[idx] * (1 - frac) + this._buffer[next] * frac;

      this._readFrac += this._ratio;
      while (this._readFrac >= 1 && this._available > 0) {
        this._readFrac -= 1;
        this._read = (this._read + 1) % this._capacity;
        this._available--;
      }
    }

    return true;
  }
}

registerProcessor('pcm-player-worklet', PcmPlayerProcessor);
