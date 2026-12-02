import * as THREE from 'three';
import type { Intents } from '../core/Input';
import type { LandingGrade, Skier, SkierEvent } from './Skier';

export type GrabName = 'Mute' | 'Tail' | 'Japan';

export type TrickResult = {
  name: string;
  base: number;
  multiplier: number;
  points: number;
  degrees: number;
  inversions: number;
  grabs: GrabName[];
  airTime: number;
  grade: LandingGrade | 'rail';
  kind: 'air' | 'rail';
};

export type LineState = {
  tricks: TrickResult[];
  pending: number; // unbanked points
  multiplier: number;
  bankTimer: number; // seconds of snow time before banking
};

const BANK_DELAY = 3;
const _w = new THREE.Vector3();
const _up = new THREE.Vector3();

/** Reads the skier each tick while airborne/railing and turns motion into named, scored tricks. */
export class TrickSystem {
  // Air accumulation.
  private totalAngle = 0;
  private readonly axisSum = new THREE.Vector3();
  private spinYaw = 0;
  private inversions = 0;
  private inverted = false;
  private readonly grabTime: Record<GrabName, number> = { Mute: 0, Tail: 0, Japan: 0 };
  private takeoffSwitch = false;
  private chill = false;
  private fromRail = false;
  private lastRailName: string | null = null;
  private airActive = false;

  // Rail accumulation.
  private railName = '';
  private railStanceChanges = 0;
  private lastSlideSign = 0;

  readonly line: LineState = { tricks: [], pending: 0, multiplier: 1, bankTimer: 0 };
  total = 0;
  bestTrick: TrickResult | null = null;
  private readonly history: string[] = [];
  readonly listeners: Array<(e: TrickEvent) => void> = [];

  reset(): void {
    this.total = 0;
    this.bestTrick = null;
    this.history.length = 0;
    this.clearLine();
    this.airActive = false;
  }

  private clearLine(): void {
    this.line.tricks = [];
    this.line.pending = 0;
    this.line.multiplier = 1;
    this.line.bankTimer = 0;
  }

  private emit(e: TrickEvent): void {
    for (const fn of this.listeners) fn(e);
  }

  /** Current in-air readout for the HUD. */
  liveLabel(skier: Skier): string {
    if (skier.mode === 'rail') return this.railName;
    if (skier.mode !== 'air' || skier.airTime < 0.2) return '';
    const degrees = Math.round(this.totalAngle / Math.PI) * 180;
    const grabs = this.activeGrabs();
    const parts: string[] = [];
    if (degrees >= 180) parts.push(String(degrees));
    if (this.inversions > 0) parts.push(this.inversions > 1 ? `${this.inversions}x flip` : 'flip');
    if (grabs.length) parts.push(grabs.join('-'));
    return parts.join(' · ');
  }

  private activeGrabs(): GrabName[] {
    return (Object.keys(this.grabTime) as GrabName[]).filter((g) => this.grabTime[g] >= 0.3);
  }

  onSkierEvent(e: SkierEvent, skier: Skier): void {
    switch (e.type) {
      case 'takeoff':
        this.beginAir(e.switch, e.chill, e.fromRail);
        break;
      case 'land':
        if (this.airActive) this.resolveAir(e.grade, e.airTime);
        this.airActive = false;
        break;
      case 'crash':
        this.airActive = false;
        if (this.line.tricks.length || this.line.pending > 0) this.emit({ type: 'lineLost', points: Math.round(this.line.pending) });
        this.clearLine();
        break;
      case 'railOn': {
        // Rotation into the rail counts as part of the rail trick.
        const on = this.airActive && this.totalAngle > 2.5 ? `${Math.round(this.totalAngle / Math.PI) * 180} on ` : '';
        this.airActive = false;
        this.railStanceChanges = 0;
        this.lastSlideSign = Math.sign(Math.round(e.slide / (Math.PI / 2)));
        const stance = Math.abs(Math.round(e.slide / (Math.PI / 2))) % 2 === 1 ? 'Slide' : '50-50';
        this.railName = `${on}${stance}`;
        void skier;
        break;
      }
      case 'railOff': {
        const meters = e.distance;
        const base = 140 * meters + 450 * this.railStanceChanges + (this.railName.includes('on') ? 900 : 0);
        const kindLabel = e.rail.def.kind === 'box' ? 'Box' : 'Rail';
        const swap = this.railStanceChanges > 0 ? ` (${this.railStanceChanges} swap${this.railStanceChanges > 1 ? 's' : ''})` : '';
        const name = `${this.railName} ${kindLabel}${swap}`;
        this.lastRailName = name;
        this.addTrick({
          name,
          base,
          multiplier: 1,
          points: 0,
          degrees: 0,
          inversions: 0,
          grabs: [],
          airTime: 0,
          grade: 'rail',
          kind: 'rail',
        });
        break;
      }
      default:
        break;
    }
  }

  private beginAir(sw: boolean, chill: boolean, fromRail: boolean): void {
    this.airActive = true;
    this.totalAngle = 0;
    this.axisSum.set(0, 0, 0);
    this.spinYaw = 0;
    this.inversions = 0;
    this.inverted = false;
    this.grabTime.Mute = 0;
    this.grabTime.Tail = 0;
    this.grabTime.Japan = 0;
    this.takeoffSwitch = sw;
    this.chill = chill;
    this.fromRail = fromRail;
  }

  /** Per simulation tick. */
  update(dt: number, skier: Skier, input: Intents): void {
    if (skier.mode === 'air' && this.airActive) {
      const w = skier.angVel;
      const mag = w.length();
      this.totalAngle += mag * dt;
      this.axisSum.addScaledVector(w, dt);
      _w.copy(w).applyQuaternion(skier.quat);
      this.spinYaw += _w.y * dt;
      _up.set(0, 1, 0).applyQuaternion(skier.quat);
      if (!this.inverted && _up.y < 0.25) {
        this.inverted = true;
        this.inversions += 1;
      } else if (this.inverted && _up.y > 0.7) {
        this.inverted = false;
      }
      if (input.grabMute) this.grabTime.Mute += dt;
      if (input.grabTail) this.grabTime.Tail += dt;
      if (input.grabJapan) this.grabTime.Japan += dt;
      if (skier.chill) this.chill = true;
    } else if (skier.mode === 'rail') {
      const sign = Math.round(skier.railSlide / (Math.PI / 2));
      if (sign !== this.lastSlideSign) {
        this.railStanceChanges += 1;
        this.lastSlideSign = sign;
      }
    } else if (skier.mode === 'ground') {
      if (this.line.tricks.length > 0) {
        this.line.bankTimer += dt;
        if (this.line.bankTimer >= BANK_DELAY) this.bank();
      }
    }
  }

  private bank(): void {
    const pts = Math.round(this.line.pending);
    this.total += pts;
    this.emit({ type: 'banked', points: pts, tricks: this.line.tricks.length, multiplier: this.line.multiplier });
    this.clearLine();
  }

  /** Force-bank at the finish. */
  finishRun(): void {
    if (this.line.tricks.length) this.bank();
  }

  private resolveAir(grade: LandingGrade, airTime: number): void {
    const degreesRaw = (this.totalAngle * 180) / Math.PI;
    const degrees = Math.round(degreesRaw / 180) * 180;
    const grabs = this.activeGrabs();
    if (grade === 'crash') return;
    if (degrees < 180 && this.inversions === 0 && grabs.length === 0 && airTime < 0.9) {
      // Small hop, nothing to score but keep the line alive.
      return;
    }
    const axis = this.axisSum.clone();
    const len = axis.length() || 1;
    axis.divideScalar(len);
    const spinShare = Math.abs(axis.y);
    const flipShare = Math.abs(axis.x);
    const rollShare = Math.abs(axis.z);

    let core = '';
    const dbl = ['', '', 'Double ', 'Triple ', 'Quad '];
    const mult = dbl[Math.min(this.inversions, 4)] ?? `${this.inversions}x `;
    if (this.inversions === 0) {
      core = degrees >= 180 ? `${degrees}` : '';
      if (degrees >= 180 && spinShare < 0.85) core = `Off-axis ${degrees}`;
    } else if (spinShare < 0.38) {
      if (rollShare > flipShare) core = `${mult}Sideflip`;
      else core = `${mult}${this.axisSum.x > 0 ? 'Frontflip' : 'Backflip'}`;
    } else {
      const family = rollShare > flipShare ? 'Flatspin' : this.axisSum.x > 0 ? 'Bio' : 'Cork';
      core = `${mult}${family} ${degrees}`;
    }

    const dir = this.spinYaw > 0.5 ? 'Left ' : this.spinYaw < -0.5 ? 'Right ' : '';
    const prefix = `${this.takeoffSwitch ? 'Switch ' : ''}${degrees >= 180 ? dir : ''}`;
    const grabName = grabs.length ? ` ${grabs.join('-')}` : '';
    const chill = this.chill && (degrees >= 180 || this.inversions > 0) ? 'Chill ' : '';
    let name = `${chill}${prefix}${core}${grabName}`.replace(/\s+/g, ' ').trim();
    if (!core) name = `${chill}${this.takeoffSwitch ? 'Switch ' : ''}Straight air${grabName}`.trim();
    if (this.fromRail && this.lastRailName) name = `${name} off`;

    // Scoring.
    const halfTurns = Math.max(degrees / 180, this.inversions * 2);
    const offAxis = this.inversions > 0 && spinShare >= 0.38 ? 2 * this.inversions : 0;
    const h = halfTurns + offAxis;
    let base = h > 0 ? 300 * Math.pow(h, 1.55) : 150;
    base += Math.max(0, airTime - 0.4) * 400;
    let m = 1;
    if (grabs.length) {
      const longest = Math.max(...grabs.map((g) => this.grabTime[g]));
      m *= longest >= 0.9 ? 1.4 : 1.2;
      if (grabs.length >= 2) m *= 1.15;
    }
    if (this.takeoffSwitch) m *= 1.1;
    if (chill) m *= 1.1;
    if (this.fromRail) m *= 1.25;
    let bonus = 0;
    if (grade === 'stomp') {
      m *= 1.2;
      bonus = 400;
    } else if (grade === 'sketchy') {
      m *= 0.55;
    }
    this.addTrick({ name, base: base + bonus, multiplier: m, points: 0, degrees, inversions: this.inversions, grabs, airTime, grade, kind: 'air' });
  }

  private addTrick(t: TrickResult): void {
    // Variety: repeats of the same trick in the last four pay less.
    const key = t.name.replace(/ (Mute|Tail|Japan)(-\w+)*$/, '');
    const repeats = this.history.slice(-4).filter((h) => h === key).length;
    const variety = [1, 0.7, 0.5, 0.3, 0.3][repeats];
    this.history.push(key);
    const lineMul = 1 + 0.3 * this.line.tricks.length;
    t.multiplier *= variety;
    t.points = Math.round(t.base * t.multiplier);
    this.line.tricks.push(t);
    this.line.multiplier = lineMul;
    this.line.pending = this.line.tricks.reduce((s, x) => s + x.points, 0) * lineMul;
    this.line.bankTimer = 0;
    if (!this.bestTrick || t.points > this.bestTrick.points) this.bestTrick = t;
    this.emit({ type: 'trick', trick: t, repeats, line: this.line.tricks.length });
  }
}

export type TrickEvent =
  | { type: 'trick'; trick: TrickResult; repeats: number; line: number }
  | { type: 'banked'; points: number; tricks: number; multiplier: number }
  | { type: 'lineLost'; points: number };
