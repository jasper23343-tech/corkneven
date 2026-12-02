/** Fully procedural Web Audio: no sample files. */

type Loop = { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };

export type AudioMix = { master: number; sfx: number; music: number };

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private noise!: AudioBuffer;
  private wind: Loop | null = null;
  private carve: Loop | null = null;
  private hiss: Loop | null = null;
  private grind: Loop | null = null;
  private grindTone: OscillatorNode | null = null;
  private padNodes: OscillatorNode[] = [];
  private mix: AudioMix = { master: 0.8, sfx: 0.9, music: 0.35 };
  private padTimer = 0;
  private padStep = 0;

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture. */
  unlock(): void {
    if (!this.ctx) this.init();
    void this.ctx?.resume();
  }

  setMix(mix: AudioMix): void {
    this.mix = { ...mix };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(mix.master, t, 0.05);
    this.sfx.gain.setTargetAtTime(mix.sfx, t, 0.05);
    this.music.gain.setTargetAtTime(mix.music * 0.5, t, 0.2);
  }

  private init(): void {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.music = ctx.createGain();
    this.sfx.connect(this.master);
    this.music.connect(this.master);

    // Noise buffer (pink-ish).
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i += 1) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
    }

    // Generated reverb impulse: a snowy, open valley.
    this.reverb = ctx.createConvolver();
    const irLen = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let c = 0; c < 2; c += 1) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < irLen; i += 1) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3.2);
    }
    this.reverb.buffer = ir;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.25;
    this.reverbSend.connect(this.reverb).connect(this.master);

    this.wind = this.makeLoop('bandpass', 500, 0.6);
    this.hiss = this.makeLoop('lowpass', 900, 0.5);
    this.carve = this.makeLoop('bandpass', 2400, 0.9);
    this.grind = this.makeLoop('bandpass', 3400, 7);
    this.grindTone = ctx.createOscillator();
    this.grindTone.type = 'sawtooth';
    this.grindTone.frequency.value = 96;
    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'bandpass';
    toneFilter.frequency.value = 1900;
    toneFilter.Q.value = 3;
    this.grindTone.connect(toneFilter).connect(this.grind.gain);
    this.grindTone.start();
    this.setMix(this.mix);
    this.startPad();
  }

  private makeLoop(type: BiquadFilterType, freq: number, q: number): Loop {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.sfx);
    src.start(0, Math.random() * 1.5);
    return { src, filter, gain };
  }

  /** Continuous layers, called every frame. */
  updateContinuous(state: { speed: number; mode: string; skid: number; edge: number; paused: boolean }): void {
    if (!this.ctx || !this.wind) return;
    const t = this.ctx.currentTime;
    const s = state.paused ? 0 : 1;
    const sp = Math.min(state.speed / 25, 1.4);
    const air = state.mode === 'air' ? 1 : 0;
    const ground = state.mode === 'ground' ? 1 : 0;
    this.wind.gain.gain.setTargetAtTime(s * (0.05 + sp * 0.32 + air * 0.12), t, 0.12);
    this.wind.filter.frequency.setTargetAtTime(300 + sp * 900 + air * 600, t, 0.2);
    this.hiss!.gain.gain.setTargetAtTime(s * ground * (0.05 + sp * 0.35), t, 0.06);
    this.hiss!.filter.frequency.setTargetAtTime(500 + sp * 1200, t, 0.1);
    const carve = Math.min(1, state.skid / 7) * 0.7 + Math.abs(state.edge) * sp * 0.35;
    this.carve!.gain.gain.setTargetAtTime(s * ground * carve * 0.55, t, 0.04);
    this.carve!.filter.frequency.setTargetAtTime(1600 + carve * 2000, t, 0.05);
    const rail = state.mode === 'rail' ? 1 : 0;
    this.grind!.gain.gain.setTargetAtTime(s * rail * (0.25 + sp * 0.2), t, 0.03);
    if (this.grindTone) this.grindTone.frequency.setTargetAtTime(80 + sp * 50, t, 0.1);
  }

  private env(node: AudioNode, at: number, peak: number, attack: number, decay: number, dest: AudioNode = this.sfx, send = 0): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    node.connect(g).connect(dest);
    if (send > 0) {
      const sg = ctx.createGain();
      sg.gain.value = send;
      g.connect(sg).connect(this.reverbSend);
    }
    return g;
  }

  private noiseBurst(at: number, type: BiquadFilterType, freq: number, q: number, peak: number, decay: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f);
    this.env(f, at, peak, 0.005, decay);
    src.start(at, Math.random());
    src.stop(at + decay + 0.1);
  }

  private tone(at: number, freq: number, type: OscillatorType, peak: number, decay: number, glideTo?: number, send = 0.3, dest?: AudioNode): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + decay);
    this.env(o, at, peak, 0.008, decay, dest ?? this.sfx, send);
    o.start(at);
    o.stop(at + decay + 0.05);
  }

  pop(charge: number): void {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(t, 'highpass', 1800, 0.7, 0.35, 0.08);
    this.tone(t, 160 + charge * 60, 'sine', 0.35, 0.16, 70, 0);
  }

  land(impact: number, grade: string): void {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const k = Math.min(1, impact / 10);
    this.tone(t, 85, 'sine', 0.4 + k * 0.4, 0.28, 45, 0);
    this.noiseBurst(t, 'lowpass', 900 + k * 900, 0.6, 0.35 + k * 0.4, 0.35);
    if (grade === 'stomp') this.tone(t + 0.02, 880, 'triangle', 0.06, 0.3, undefined, 0.5);
  }

  crash(): void {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(t, 'lowpass', 700, 0.8, 0.8, 0.9);
    this.tone(t, 70, 'sine', 0.7, 0.5, 35, 0);
    this.tone(t + 0.05, 220, 'sawtooth', 0.06, 0.35, 110, 0.2);
  }

  railOn(): void {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 1250, 'square', 0.08, 0.12, 900, 0.3);
    this.noiseBurst(t, 'bandpass', 4200, 5, 0.3, 0.12);
  }

  trick(points: number, line: number): void {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const base = 523.25; // C5
    const steps = Math.min(5, 2 + Math.floor(Math.log10(Math.max(points, 10)) - 2));
    for (let i = 0; i < steps; i += 1) {
      const note = PENTA[Math.min(PENTA.length - 1, i + line)];
      this.tone(t + i * 0.055, base * Math.pow(2, note / 12), 'triangle', 0.09, 0.4, undefined, 0.6);
    }
  }

  banked(points: number): void {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const chord = points > 20000 ? [0, 4, 7, 12, 16] : [0, 4, 7, 12];
    chord.forEach((n, i) => this.tone(t + i * 0.03, 392 * Math.pow(2, n / 12), 'sine', 0.08, 1.0, undefined, 0.8));
  }

  lineLost(): void {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 330, 'triangle', 0.08, 0.35, 196, 0.4);
  }

  ui(kind: 'move' | 'select' | 'back' = 'select'): void {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const f = kind === 'move' ? 1400 : kind === 'back' ? 600 : 1046;
    this.tone(t, f, 'sine', 0.06, 0.08, undefined, 0.1);
  }

  medal(level: number): void {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    [0, 7, 12, 16, 19].slice(0, 2 + level).forEach((n, i) => this.tone(t + i * 0.11, 523 * Math.pow(2, n / 12), 'triangle', 0.1, 0.6, undefined, 0.8));
  }

  /** Slow generative pad for ambience. */
  private startPad(): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    filter.connect(this.music);
    for (let i = 0; i < 3; i += 1) {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'sine' : 'triangle';
      o.detune.value = (i - 1) * 6;
      const g = ctx.createGain();
      g.gain.value = 0.05;
      o.connect(g).connect(filter);
      o.start();
      this.padNodes.push(o);
    }
    this.advancePad();
  }

  private advancePad(): void {
    if (!this.ctx) return;
    const chords = [
      [146.83, 220, 293.66],
      [130.81, 196, 261.63],
      [174.61, 220, 261.63],
      [164.81, 246.94, 329.63],
    ];
    const chord = chords[this.padStep % chords.length];
    const t = this.ctx.currentTime;
    this.padNodes.forEach((o, i) => o.frequency.setTargetAtTime(chord[i], t, 1.6));
    this.padStep += 1;
  }

  tick(dt: number): void {
    this.padTimer += dt;
    if (this.padTimer > 7) {
      this.padTimer = 0;
      this.advancePad();
    }
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
