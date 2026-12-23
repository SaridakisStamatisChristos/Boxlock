/** Small synthesised wood sounds. Silent until the first gesture, as browsers require. */
export class Sound {
  on = true;
  private context: AudioContext | null = null;
  private noise: AudioBuffer | null = null;

  private ready(): AudioContext | null {
    if (!this.on) return null;
    try {
      this.context ??= new AudioContext();
      if (this.context.state === 'suspended') void this.context.resume();
      if (!this.noise) {
        this.noise = this.context.createBuffer(1, this.context.sampleRate / 2, this.context.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      return this.context;
    } catch {
      return null;
    }
  }

  private tap(frequency: number, length: number, gain: number, delay = 0, q = 7): void {
    const c = this.ready();
    if (!c || !this.noise) return;
    const t = c.currentTime + delay;
    const source = c.createBufferSource();
    source.buffer = this.noise;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = frequency;
    band.Q.value = q;
    const level = c.createGain();
    level.gain.setValueAtTime(gain, t);
    level.gain.exponentialRampToValueAtTime(0.0001, t + length);
    source.connect(band).connect(level).connect(c.destination);
    source.start(t, Math.random() * 0.2);
    source.stop(t + length);
  }

  slide(notches: number): void {
    this.tap(900, 0.05 + notches * 0.04, 0.1, 0, 1.2);
    this.tap(420, 0.07, 1.1, 0.02 + notches * 0.03);
  }

  knock(): void {
    this.tap(210, 0.11, 2.2);
    this.tap(260, 0.09, 1.2, 0.09);
  }

  open(): void {
    [392, 523, 659, 784].forEach((f, i) => this.tap(f, 0.7, 2.4, 0.18 + i * 0.13, 60));
  }
}
