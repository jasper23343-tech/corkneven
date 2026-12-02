import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';
import { Noise2D, clamp, smoothstep } from './noise';
import type { BendDef, DropDef, KickerDef, ParkDef, PitchDef, RailDef, RollerDef } from './parks';

const DEG = Math.PI / 180;
const TABLE_START = -400;
const TABLE_STEP = 0.5;
const PLATEAU = 0.08; // gradient under a kicker's take-off and deck

/** A tree or rock standing in the run. Hitting one is a crash. */
export type Obstacle = { kind: 'tree' | 'rock'; x: number; y: number; z: number; r: number; h: number; scale: number; rot: number };

/** Precomputed kicker profile in world space. */
export type KickerShape = {
  def: KickerDef;
  cx: number; // world x of centre
  z0: number;
  y0: number; // base height at z0 (centre)
  rampLen: number;
  tanLip: number;
  faceLen: number;
  deckRaise: number; // deck height above the plateau
  deckEnd: number; // z where knuckle starts
  knuckleLen: number;
  tanLand: number;
  landLen: number;
  landEnd: number;
  halfWidth: number;
};

export type RailShape = {
  def: RailDef;
  points: THREE.Vector3[]; // polyline along rail top
  halfWidth: number; // capture/visual half width (box wider)
  rampStart: number;
  baseCx: number;
};

/**
 * Analytic terrain oracle shared by physics and rendering: base mountain +
 * groomed park corridor + feature stamps. All heights are exact functions so
 * normals are smooth at any sample resolution.
 */
/** Extra gradient of the start drop (≈ 28° total with the base slope). */
const DROP_IN = 0.36;
/** Berm strength: bank height per metre off-centre per unit curvature. */
const BERM = 12;

export class Terrain {
  readonly park: ParkDef;
  readonly noise: Noise2D;
  readonly kickers: KickerShape[] = [];
  readonly rails: RailShape[] = [];
  readonly rollers: RollerDef[] = [];
  /** Sorted by z. */
  readonly obstacles: Obstacle[] = [];
  private readonly profile: Float32Array;
  readonly bends: BendDef[] = [];
  readonly pitches: PitchDef[] = [];
  readonly drops: DropDef[] = [];
  /** Course centre line and its curvature, tabulated like the profile. */
  private readonly cxTable: Float32Array;
  private readonly cxxTable: Float32Array;
  readonly startZ = -18;
  readonly finishZ: number;

  constructor(park: ParkDef) {
    this.park = park;
    this.noise = new Noise2D(park.seed);
    this.finishZ = park.length;

    // Course line first: kickers and rails are placed relative to it.
    for (const f of park.features) if (f.type === 'bend') this.bends.push(f);
    for (const f of park.features) if (f.type === 'pitch') this.pitches.push(f);
    for (const f of park.features) if (f.type === 'drop') this.drops.push(f);
    const cxCount = Math.ceil((park.length + 900) / TABLE_STEP);
    this.cxTable = new Float32Array(cxCount);
    this.cxxTable = new Float32Array(cxCount);
    for (let i = 0; i < cxCount; i += 1) this.cxTable[i] = this.rawCenterX(TABLE_START + i * TABLE_STEP);
    const k = Math.round(2 / TABLE_STEP);
    for (let i = k; i < cxCount - k; i += 1) this.cxxTable[i] = (this.cxTable[i + k] - 2 * this.cxTable[i] + this.cxTable[i - k]) / 4;

    // Kicker geometry first: their landings are part of the slope profile.
    for (const f of park.features) if (f.type === 'kicker') this.kickers.push(this.buildKicker(f));
    // Integrate the along-slope gradient into a lookup table.
    const count = Math.ceil((park.length + 900) / TABLE_STEP);
    this.profile = new Float32Array(count);
    let y = 0;
    for (let i = 0; i < count; i += 1) {
      const z = TABLE_START + i * TABLE_STEP;
      this.profile[i] = y;
      y -= this.slopeAt(z) * TABLE_STEP;
    }
    // Re-anchor so the drop-in sits at y = 0.
    const anchor = this.profileAt(0);
    for (let i = 0; i < count; i += 1) this.profile[i] -= anchor;

    for (const f of park.features) if (f.type === 'roller') this.rollers.push(f);
    for (const f of park.features) if (f.type === 'rail') this.rails.push(this.buildRail(f));
    this.checkLayout();
    this.buildObstacles();
  }

  /** Jumps and rails must sit on straight course; warn (dev aid) when a bend overlaps one. */
  private checkLayout(): void {
    if (!import.meta.env?.DEV) return;
    for (const b of this.bends) {
      const b0 = b.z;
      const b1 = b.z + b.length;
      for (const k of this.kickers) if (b1 > k.z0 - 20 && b0 < k.landEnd + 4) console.warn(`[${this.park.id}] bend at ${b.z} overlaps ${k.def.label}`);
      for (const r of this.rails) if (b1 > r.def.z - 12 && b0 < r.def.z + r.def.length + 4) console.warn(`[${this.park.id}] bend at ${b.z} overlaps ${r.def.label}`);
      for (const d of this.drops) if (b1 > d.z - 15 && b0 < d.z + 35) console.warn(`[${this.park.id}] bend at ${b.z} overlaps drop at ${d.z}`);
    }
  }

  /**
   * Trees and rocks scattered through the run. A centre lane (|dx| < 6) always
   * stays clear; next to kickers and rails they keep to the edges.
   */
  private buildObstacles(): void {
    const rng = createSeededRandom(this.park.seed * 13 + 5);
    const busy = (z: number) =>
      this.kickers.some((k) => z > k.z0 - 40 && z < k.landEnd + 12) ||
      this.rails.some((r) => z > r.def.z - 25 && z < r.def.z + r.def.length + 8);
    for (let z = 60 + rng() * 10; z < this.finishZ - 30; z += 9 + rng() * 10) {
      const edgeOnly = busy(z);
      const side = rng() < 0.5 ? -1 : 1;
      const tree = rng() < 0.68;
      const scale = tree ? 0.75 + rng() * 0.5 : 0.7 + rng() * 0.7;
      const r = tree ? 0.75 * scale : 1.1 * scale;
      const minDx = (edgeOnly ? 12.5 : 6) + r;
      if (minDx > 17) continue;
      const dx = side * (minDx + rng() * (17 - minDx));
      const x = this.centerX(z) + dx;
      this.obstacles.push({ kind: tree ? 'tree' : 'rock', x, y: this.featureHeight(x, z), z, r, h: tree ? 4.5 * scale : 1.3 * scale, scale, rot: rng() * Math.PI * 2 });
    }
  }

  /** Along-fall-line gradient: flat drop-in plateau, main pitch, finish run-out. */
  private slopeAt(z: number): number {
    const s = this.park.slope;
    const pitch = s * smoothstep(-24, 10, z);
    const runout = (s - 0.05) * smoothstep(this.park.length + 10, this.park.length + 70, z);
    const variation = 0.035 * Math.sin(z / 47 + this.park.seed) * smoothstep(20, 60, z);
    const upper = 0.25 * (1 - smoothstep(-120, -40, z)); // steeper headwall above the plateau
    let steep = 0;
    for (const p of this.pitches) steep += p.grade * smoothstep(p.z, p.z + 10, z) * (1 - smoothstep(p.z + p.length - 10, p.z + p.length, z));
    // Drops: lip (slight rise) -> steep face -> steep landing that eases back out.
    for (const d of this.drops) {
      if (z < d.z - 2 || z > d.z + 70) continue;
      const face = d.height / 0.85;
      const z1 = d.z + 5;
      const z2 = z1 + face;
      const band = (a: number, b: number, e: number) => smoothstep(a - e, a + e, z) * (1 - smoothstep(b - e, b + e, z));
      const landing = 0.42 * smoothstep(z2 - 0.8, z2 + 0.8, z) * (1 - smoothstep(z2 + 18, z2 + 45, z));
      steep += -0.22 * band(d.z, z1, 1.2) + 0.85 * band(z1, z2, 0.8) + landing;
    }
    // Steep drop-in right below the start: the rider is up to speed in seconds.
    const dropIn = DROP_IN * smoothstep(-24, -12, z) * (1 - smoothstep(22, 58, z));
    // Each kicker reshapes the whole slope: a gentle plateau under the take-off
    // and deck, then a full-width landing pitch that only ever goes downhill.
    let feature = 0;
    for (const k of this.kickers) feature += this.kickerGrade(k, z) - s;
    return Math.max(0.02, pitch - runout + variation + upper + dropIn + steep + feature);
  }

  /** Fall-line gradient the slope takes around a kicker. */
  private kickerGrade(k: KickerShape, z: number): number {
    const s = this.park.slope;
    const sp = PLATEAU;
    const lip = k.z0 + k.rampLen;
    if (z < lip - 4 || z > k.landEnd + 14) return s;
    if (z < lip + 2) return s + (sp - s) * smoothstep(lip - 4, lip + 2, z);
    if (z < k.deckEnd) return sp;
    if (z < k.deckEnd + k.knuckleLen) return sp + (k.tanLand - sp) * smoothstep(k.deckEnd, k.deckEnd + k.knuckleLen, z);
    if (z < k.landEnd) return k.tanLand;
    return k.tanLand + (s - k.tanLand) * smoothstep(k.landEnd, k.landEnd + 14, z);
  }

  private profileAt(z: number): number {
    const f = (z - TABLE_START) / TABLE_STEP;
    const i = clamp(Math.floor(f), 0, this.profile.length - 2);
    const t = clamp(f - i, 0, 1);
    return this.profile[i] + (this.profile[i + 1] - this.profile[i]) * t;
  }

  /** Course centre line: a gentle meander plus the park's S-curves. */
  private rawCenterX(z: number): number {
    const m = this.park.meander;
    let x = m * Math.sin(z / 140 + 0.7) + m * 0.4 * Math.sin(z / 61 + 2.1);
    // Curvature eases in and out from zero (x'' ∝ sin 2πt), so the berm and the turn build up
    // gradually instead of appearing as a step at the start of the bend.
    for (const b of this.bends) {
      const t = clamp((z - b.z) / b.length, 0, 1);
      x += b.shift * (t - Math.sin(2 * Math.PI * t) / (2 * Math.PI));
    }
    return x;
  }

  centerX(z: number): number {
    const f = (z - TABLE_START) / TABLE_STEP;
    const i = clamp(Math.floor(f), 0, this.cxTable.length - 2);
    const t = clamp(f - i, 0, 1);
    return this.cxTable[i] + (this.cxTable[i + 1] - this.cxTable[i]) * t;
  }

  /** Course direction as a yaw angle (0 = straight down +z). */
  courseYaw(z: number): number {
    return Math.atan2(this.centerX(z + 1) - this.centerX(z - 1), 2);
  }

  /** Curvature of the centre line (second derivative of x along z). */
  curvature(z: number): number {
    const f = (z - TABLE_START) / TABLE_STEP;
    const i = clamp(Math.floor(f), 0, this.cxxTable.length - 2);
    const t = clamp(f - i, 0, 1);
    return this.cxxTable[i] + (this.cxxTable[i + 1] - this.cxxTable[i]) * t;
  }

  /** Mountain + corridor, no features. */
  baseHeight(x: number, z: number): number {
    const n = this.noise;
    const dx = x - this.centerX(z);
    const adx = Math.abs(dx);
    let y = this.profileAt(z);
    const wild = smoothstep(22, 52, adx);
    // Gentle groomed undulation inside the corridor.
    y += 0.3 * n.fbm(x / 30, z / 30, 1) * (1 - wild);
    // Valley walls and rough off-piste.
    y += 26 * smoothstep(30, 170, adx) + 0.09 * Math.max(adx - 30, 0);
    y += wild * (6 * n.fbm(x / 70, z / 70, 4) + 7 * n.ridged(x / 140, z / 140, 3));
    // Big ridges far away so the horizon reads as alpine.
    y += smoothstep(120, 400, adx) * 60 * n.ridged(x / 260, z / 260, 4);
    // Rideable side walls: the groomed run sits in a gully you can carve up into.
    y += this.park.walls * smoothstep(13, 27, adx) + 0.02 * Math.max(0, adx - 14) ** 1.3;
    // Banked turns: in a curve only the outside of the run is built up (a berm). It rises
    // smoothly from the centre line and blends into the hillside, so the inside never digs a trench.
    const cv = this.curvature(z);
    if (cv !== 0) {
      const u = -Math.sign(cv) * dx; // metres toward the outside of the turn
      // Rises from the centre line, levels off at the top of the side wall.
      const ramp = u <= 0 ? 0 : u < 8 ? (u * u) / 16 : u < 22 ? u - 4 : 18;
      y += Math.abs(cv) * BERM * ramp * (1 - smoothstep(30, 70, adx));
    }
    for (const r of this.rollers) {
      const u = (z - r.z) / r.length;
      if (u > -0.5 && u < 0.5) y += r.height * 0.5 * (1 + Math.cos(u * Math.PI * 2)) * (1 - smoothstep(14, 20, adx));
    }
    return y;
  }

  /** Full snow surface height. */
  height(x: number, z: number): number {
    let y = this.featureHeight(x, z);
    for (let i = 0; i < this.rails.length; i += 1) {
      const r = this.rails[i];
      if (z < r.rampStart || z > r.def.z) continue;
      const u = (z - r.rampStart) / (r.def.z - r.rampStart);
      const lateral = 1 - smoothstep(r.halfWidth + 1.0, r.halfWidth + 2.4, Math.abs(x - r.baseCx));
      y += (r.def.height - 0.12) * smoothstep(0, 1, u) * lateral;
    }
    return y;
  }

  /** Base mountain plus kickers (no rail on-ramps). Kicker stamps only ever build snow up. */
  featureHeight(x: number, z: number): number {
    let y = this.baseHeight(x, z);
    for (let i = 0; i < this.kickers.length; i += 1) {
      const k = this.kickers[i];
      if (z < k.z0 || z > k.deckEnd + k.knuckleLen + 6) continue;
      const adx = Math.abs(x - k.cx);
      const mask = 1 - smoothstep(k.halfWidth, k.halfWidth + 3.5, adx);
      if (mask <= 0) continue;
      y += this.kickerOffset(k, z) * mask;
    }
    return y;
  }

  /** Height of the take-off / deck above the smooth plateau. */
  private kickerOffset(k: KickerShape, z: number): number {
    const u = z - k.z0;
    if (u < 0) return 0;
    if (u <= k.rampLen) return ((k.tanLip + this.park.slope) * u * u) / (2 * k.rampLen);
    const uf = u - k.rampLen;
    const lipH = k.def.lipHeight;
    if (uf <= k.faceLen) return lipH + (k.deckRaise - lipH) * smoothstep(0, k.faceLen, uf);
    if (z <= k.deckEnd) return k.deckRaise;
    return k.deckRaise * (1 - smoothstep(k.deckEnd, k.deckEnd + k.knuckleLen + 6, z));
  }

  private buildKicker(def: KickerDef): KickerShape {
    const tanLip = Math.tan(def.lipDeg * DEG);
    const rampLen = (2 * def.lipHeight) / (tanLip + this.park.slope);
    const cx = this.centerX(def.z + rampLen) + def.x;
    const faceLen = 0.9;
    const deckEnd = def.z + rampLen + faceLen + def.deck;
    const knuckleLen = 9;
    const landLen = def.deck * 1.6 + 22;
    return {
      def,
      cx,
      z0: def.z,
      y0: 0, // set once the profile exists (offset of the local base from the profile)
      rampLen,
      tanLip,
      faceLen,
      deckRaise: 0.5 * def.lipHeight,
      deckEnd,
      knuckleLen,
      tanLand: Math.tan(def.landingDeg * DEG),
      landLen,
      landEnd: deckEnd + knuckleLen + landLen,
      halfWidth: def.width / 2,
    };
  }

  private buildRail(def: RailDef): RailShape {
    const baseCx = this.centerX(def.z) + def.x;
    const halfWidth = def.kind === 'box' ? 0.32 : 0.05;
    const top = (z: number) => this.featureHeight(baseCx, z) + def.height;
    const points: THREE.Vector3[] = [];
    const z0 = def.z;
    const z1 = def.z + def.length;
    if (def.kind === 'kink') {
      const za = z0 + def.length * 0.35;
      const y0 = top(z0);
      points.push(new THREE.Vector3(baseCx, y0, z0));
      points.push(new THREE.Vector3(baseCx, y0 - 0.06 * (za - z0), za));
      points.push(new THREE.Vector3(baseCx, top(z1), z1));
    } else {
      points.push(new THREE.Vector3(baseCx, top(z0), z0));
      points.push(new THREE.Vector3(baseCx, top(z1), z1));
    }
    return { def, points, halfWidth, rampStart: z0 - 3.4, baseCx };
  }

  normal(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const e = 0.08;
    const hL = this.height(x - e, z);
    const hR = this.height(x + e, z);
    const hD = this.height(x, z - e);
    const hU = this.height(x, z + e);
    return out.set(hL - hR, 2 * e, hD - hU).normalize();
  }

  /** Normal of the unfeatured base, used for mesh shading in the far field. */
  baseNormal(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const e = 0.5;
    return out
      .set(this.baseHeight(x - e, z) - this.baseHeight(x + e, z), 2 * e, this.baseHeight(x, z - e) - this.baseHeight(x, z + e))
      .normalize();
  }

  /** Start position for a run. */
  spawnPoint(out: THREE.Vector3): THREE.Vector3 {
    const z = this.startZ;
    const x = this.centerX(z);
    return out.set(x, this.height(x, z), z);
  }
}
