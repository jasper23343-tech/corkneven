import * as THREE from 'three';

/** Per-frame layout (floats). */
const STRIDE = 18;
export const REPLAY_HZ = 30;
const GRABS = ['none', 'Mute', 'Tail', 'Japan'] as const;
const MODES = ['ground', 'air', 'rail', 'crash'] as const;

export type ReplaySample = {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  vel: THREE.Vector3;
  crouch: number;
  edge: number;
  squash: number;
  tuck: number;
  brake: number;
  skid: number;
  grab: (typeof GRABS)[number];
  mode: (typeof MODES)[number];
};

export type ReplayLabel = { t: number; text: string; points: number };

export type ReplayData = { parkId: string; frames: Float32Array; count: number; labels: ReplayLabel[]; score: number };

export class ReplayRecorder {
  private buf = new Float32Array(STRIDE * REPLAY_HZ * 60);
  private count = 0;
  private acc = 0;
  private labels: ReplayLabel[] = [];
  time = 0;

  reset(): void {
    this.count = 0;
    this.acc = 0;
    this.time = 0;
    this.labels = [];
  }

  label(text: string, points: number): void {
    this.labels.push({ t: this.time, text, points });
  }

  /** Called every sim tick; records at REPLAY_HZ. */
  record(dt: number, s: Omit<ReplaySample, 'grab' | 'mode'> & { grab: string; mode: string }): void {
    this.time += dt;
    this.acc += dt;
    if (this.acc < 1 / REPLAY_HZ && this.count > 0) return;
    this.acc = 0;
    if ((this.count + 1) * STRIDE > this.buf.length) {
      if (this.buf.length > STRIDE * REPLAY_HZ * 600) return; // 10 min cap
      const next = new Float32Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    const o = this.count * STRIDE;
    const b = this.buf;
    b[o] = s.pos.x;
    b[o + 1] = s.pos.y;
    b[o + 2] = s.pos.z;
    b[o + 3] = s.quat.x;
    b[o + 4] = s.quat.y;
    b[o + 5] = s.quat.z;
    b[o + 6] = s.quat.w;
    b[o + 7] = s.vel.x;
    b[o + 8] = s.vel.y;
    b[o + 9] = s.vel.z;
    b[o + 10] = s.crouch;
    b[o + 11] = s.edge;
    b[o + 12] = s.squash;
    b[o + 13] = s.tuck;
    b[o + 14] = s.brake;
    b[o + 15] = s.skid;
    b[o + 16] = Math.max(0, GRABS.indexOf(s.grab as (typeof GRABS)[number]));
    b[o + 17] = Math.max(0, MODES.indexOf(s.mode as (typeof MODES)[number]));
    this.count += 1;
  }

  finish(parkId: string, score: number): ReplayData {
    return { parkId, frames: this.buf.slice(0, this.count * STRIDE), count: this.count, labels: [...this.labels], score };
  }
}

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

export class ReplayPlayer {
  time = 0;
  speed = 1;
  playing = true;
  readonly sample: ReplaySample = {
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    vel: new THREE.Vector3(),
    crouch: 0,
    edge: 0,
    squash: 0,
    tuck: 0,
    brake: 0,
    skid: 0,
    grab: 'none',
    mode: 'ground',
  };

  constructor(readonly data: ReplayData) {}

  get duration(): number {
    return Math.max(0, (this.data.count - 1) / REPLAY_HZ);
  }

  update(dt: number): void {
    if (this.playing) this.time += dt * this.speed;
    if (this.time >= this.duration) {
      this.time = this.duration;
      this.playing = false;
    }
    if (this.time < 0) this.time = 0;
    this.evaluate(this.time);
  }

  seek(t: number): void {
    this.time = Math.max(0, Math.min(this.duration, t));
    this.evaluate(this.time);
  }

  currentLabel(): ReplayLabel | null {
    let best: ReplayLabel | null = null;
    for (const l of this.data.labels) if (l.t <= this.time && this.time - l.t < 2.2) best = l;
    return best;
  }

  private evaluate(t: number): void {
    const f = t * REPLAY_HZ;
    const i = Math.min(this.data.count - 1, Math.floor(f));
    const j = Math.min(this.data.count - 1, i + 1);
    const k = f - i;
    const b = this.data.frames;
    const a = i * STRIDE;
    const c = j * STRIDE;
    const L = (n: number) => b[a + n] + (b[c + n] - b[a + n]) * k;
    const s = this.sample;
    s.pos.set(L(0), L(1), L(2));
    _qa.set(b[a + 3], b[a + 4], b[a + 5], b[a + 6]);
    _qb.set(b[c + 3], b[c + 4], b[c + 5], b[c + 6]);
    s.quat.slerpQuaternions(_qa, _qb, k);
    s.vel.set(L(7), L(8), L(9));
    s.crouch = L(10);
    s.edge = L(11);
    s.squash = L(12);
    s.tuck = L(13);
    s.brake = L(14);
    s.skid = L(15);
    s.grab = GRABS[b[a + 16] | 0] ?? 'none';
    s.mode = MODES[b[a + 17] | 0] ?? 'ground';
  }
}

export function encodeReplay(d: ReplayData): string {
  const bytes = new Uint8Array(d.frames.buffer, d.frames.byteOffset, d.frames.byteLength);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return JSON.stringify({ p: d.parkId, c: d.count, l: d.labels, s: d.score, f: btoa(bin) });
}

export function decodeReplay(json: string): ReplayData | null {
  try {
    const o = JSON.parse(json) as { p: string; c: number; l: ReplayLabel[]; s: number; f: string };
    const bin = atob(o.f);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return { parkId: o.p, count: o.c, labels: o.l, score: o.s, frames: new Float32Array(bytes.buffer) };
  } catch {
    return null;
  }
}
