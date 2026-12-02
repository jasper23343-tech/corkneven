import * as THREE from 'three';
import type { Intents } from '../core/Input';
import { clamp, damp, wrapAngle } from '../world/noise';
import type { KickerShape, RailShape, Terrain } from '../world/Terrain';

export type SkierMode = 'ground' | 'air' | 'rail' | 'crash';
export type LandingGrade = 'stomp' | 'clean' | 'sketchy' | 'crash';

export type SkierEvent =
  | { type: 'pop'; charge: number }
  | { type: 'takeoff'; speed: number; switch: boolean; charged: boolean; chill: boolean; fromRail: boolean }
  | { type: 'land'; grade: LandingGrade; tilt: number; yawErr: number; impact: number; switch: boolean; airTime: number; hop: boolean }
  | { type: 'crash'; reason: string; impact: number }
  | { type: 'recover' }
  | { type: 'railOn'; rail: RailShape; slide: number }
  | { type: 'railOff'; rail: RailShape; distance: number; popped: boolean }
  | { type: 'finish' };

export const TUNING = {
  gravity: 9.81,
  mu: 0.035,
  muBrake: 0.5,
  muSkid: 0.22,
  dragUpright: 0.0042,
  dragTuck: 0.0021,
  gripBase: 15,
  turnLow: 2.4,
  turnHigh: 1.15,
  pushSpeed: 6, // pole-push assist on flats below this speed
  launchSlack: 0.03,
  adhesion: 5.5, // extra normal pull (m/s²) that keeps skis on small rollers; lips still launch
  bumpAdhesion: 3.5, // extra hold away from kicker lips, so bumps, berms and wall edges don't throw you
  popBase: 1.3,
  popCharge: 1.8,
  maxCharge: 0.55,
  spinRate: 8.6,
  flipRate: 6.1,
  rollRate: 5.6,
  rateResponse: 9,
  chargedMul: 1.22,
  chillMul: 0.55,
  railFriction: 0.06,
  crashTime: 1.0,
  recoverGrace: 0.9, // after getting up: no crest launches and no flip/roll input
};

const UP = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _f = new THREE.Vector3();
const _l = new THREE.Vector3();
const _g = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/** Custom ski physics: one body on an analytic snow surface. */
export class Skier {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly prevPos = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();
  readonly prevQuat = new THREE.Quaternion();
  /** Body-frame angular velocity (x pitch/flip, y spin, z roll). */
  readonly angVel = new THREE.Vector3();
  readonly groundNormal = new THREE.Vector3(0, 1, 0);

  mode: SkierMode = 'ground';
  heading = 0; // ski-tip yaw (world)
  edge = 0; // -1..1 lean used by the rig and fx
  skid = 0; // lateral slip speed (m/s)
  crouch = 0; // 0..1 visual compression
  charge = 0;
  tuck = 0;
  brake = 0;
  airTime = 0;
  groundTime = 0;
  switchStance = false;
  chill = false;
  charged = false;
  landingSquash = 0;
  crashTimer = 0;
  finished = false;
  rail: RailShape | null = null;
  railSeg = 0;
  railDist = 0;
  railSlide = 0; // stance relative to rail (radians)
  private railCooldown = 0;
  private popHeld = false;
  private sinceGround = 0;
  private pendingPop = 0;
  /**
   * Unplanned air: a crest or bump threw the rider up without a pop and not off a kicker.
   * Held carve/tuck keys must not turn into spins and flips, and the body absorbs the landing.
   */
  hop = false;
  /** Keys already held when an un-popped launch happened; ignored in the air until released. */
  private latch = { steer: false, flip: false, roll: false };
  /** Seconds left in which crests don't launch and air flips are ignored (after a crash). */
  private grace = 0;
  /** The current flight started from a rail or box. */
  private railAir = false;
  private crashSpeed = 0;

  constructor(
    private readonly terrain: Terrain,
    private readonly emit: (e: SkierEvent) => void,
    private readonly rng: () => number,
  ) {
    this.reset();
  }

  reset(): void {
    this.terrain.spawnPoint(this.pos);
    this.vel.set(0, 0, 2.5);
    this.heading = 0;
    this.mode = 'ground';
    this.angVel.set(0, 0, 0);
    this.crashTimer = 0;
    this.finished = false;
    this.rail = null;
    this.charge = 0;
    this.airTime = 0;
    this.groundTime = 0;
    this.switchStance = false;
    this.grace = 0;
    this.railAir = false;
    this.terrain.normal(this.pos.x, this.pos.z, this.groundNormal);
    this.groundOrientation(this.quat);
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
  }

  get speed(): number {
    return this.vel.length();
  }

  /** Orientation for standing on the snow with skis along `heading`. */
  groundOrientation(out: THREE.Quaternion): THREE.Quaternion {
    const n = this.groundNormal;
    _f.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    _f.addScaledVector(n, -_f.dot(n)).normalize();
    _l.crossVectors(n, _f).normalize(); // +x body axis (left in screen terms)
    _m.makeBasis(_l, n, _f);
    return out.setFromRotationMatrix(_m);
  }

  step(dt: number, input: Intents): void {
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    this.railCooldown = Math.max(0, this.railCooldown - dt);
    this.grace = Math.max(0, this.grace - dt);
    this.landingSquash = Math.max(0, this.landingSquash - dt * 3.2);

    switch (this.mode) {
      case 'ground':
        this.stepGround(dt, input);
        break;
      case 'air':
        this.stepAir(dt, input);
        break;
      case 'rail':
        this.stepRail(dt, input);
        break;
      case 'crash':
        this.stepCrash(dt);
        break;
    }

    if (this.mode === 'ground' || this.mode === 'air') this.checkObstacles();

    if (!this.finished && this.pos.z > this.terrain.finishZ) {
      this.finished = true;
      this.emit({ type: 'finish' });
    }
    this.popHeld = input.pop;
  }

  // ---------------------------------------------------------------- ground
  private stepGround(dt: number, input: Intents): void {
    const t = TUNING;
    const n = this.terrain.normal(this.pos.x, this.pos.z, this.groundNormal);
    this.groundTime += dt;
    this.sinceGround = 0;

    const speed = this.vel.length();
    this.tuck += ((input.flip > 0 ? 1 : 0) - this.tuck) * damp(6, dt);
    this.brake += ((input.flip < 0 ? 1 : 0) - this.brake) * damp(8, dt);

    // Pop charge.
    if (input.pop) this.charge = Math.min(t.maxCharge, this.charge + dt);
    const targetCrouch = input.pop ? 0.35 + 0.65 * (this.charge / t.maxCharge) : this.tuck * 0.55;
    this.crouch += (targetCrouch - this.crouch) * damp(12, dt);

    // Steering: carve radius tightens at low speed, brake swings the skis across.
    const turnRate = t.turnHigh + (t.turnLow - t.turnHigh) * Math.exp(-speed / 9);
    const steer = input.steer * (1 - this.tuck * 0.35);
    this.heading -= steer * turnRate * dt;
    this.edge += (clamp(-steer * Math.min(1, speed / 8), -1, 1) - this.edge) * damp(7, dt);

    // Ski frame on the slope.
    _f.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    _f.addScaledVector(n, -_f.dot(n)).normalize();
    _l.crossVectors(n, _f).normalize();

    // Gravity along the slope.
    _g.set(0, -t.gravity, 0);
    _g.addScaledVector(n, -_g.dot(n));
    this.vel.addScaledVector(_g, dt);

    // Edge grip removes lateral velocity up to the grip budget; the rest skids.
    const vl = this.vel.dot(_l);
    const grip = (t.gripBase + Math.abs(this.edge) * 6) * Math.max(0.3, n.y) * (1 - this.brake * 0.75);
    const maxDv = grip * dt;
    const dv = clamp(-vl, -maxDv, maxDv);
    this.vel.addScaledVector(_l, dv);
    const skidNow = Math.abs(vl + dv);
    this.skid += (skidNow + this.brake * Math.min(speed, 12) * 0.6 - this.skid) * damp(10, dt);

    // Switch detection (riding backwards).
    const vf = this.vel.dot(_f);
    if (speed > 1.5) this.switchStance = vf < 0;

    // Friction and drag.
    const sp = this.vel.length();
    if (sp > 1e-4) {
      const mu = t.mu + t.muBrake * this.brake + t.muSkid * clamp(this.skid / 6, 0, 1);
      const drag = (t.dragUpright + (t.dragTuck - t.dragUpright) * this.tuck) * sp * sp;
      const decel = Math.min(sp / dt, mu * t.gravity * n.y + drag);
      this.vel.addScaledVector(this.vel, -(decel * dt) / sp);
    }
    // Soft park boundary: near the fences the skis are steered back toward the
    // corridor (the rider never pins against the edge), plus a gentle push.
    const dxc = this.pos.x - this.terrain.centerX(this.pos.z);
    const over = Math.abs(dxc) - 23.5;
    if (over > 0) {
      const away = Math.sign(dxc) * Math.sin(this.heading); // >0 when heading further out
      if (away > -0.25 && Math.abs(input.steer) < 0.5) this.heading -= Math.sign(dxc) * Math.min(2.2, over * 0.6) * dt;
      this.vel.x -= Math.sign(dxc) * Math.min(10, over * 3) * dt;
    }
    // Not steering: the skis ease round to follow the course through its curves
    // (and back toward the middle), so hands-off riding stays on the run.
    if (Math.abs(input.steer) < 0.05 && speed > 3 && this.brake < 0.5) {
      const ahead = this.pos.z + Math.min(14, speed * 0.6);
      const want = this.terrain.courseYaw(ahead) + clamp(-Math.sign(dxc) * Math.max(0, Math.abs(dxc) - 7) * 0.03, -0.22, 0.22) + (this.switchStance ? Math.PI : 0);
      const err = wrapAngle(want - this.heading);
      this.heading += clamp(err * 3, -1.5, 1.5) * dt;
    }
    // Slow and not steering: skis drift round toward the fall line like real skis do.
    if (speed < 3 && this.groundTime > 1.5 && Math.abs(input.steer) < 0.05) {
      const fall = Math.atan2(n.x, n.z); // downhill yaw
      const dh = wrapAngle(fall - this.heading);
      if (!this.switchStance && Math.abs(dh) > 0.6) this.heading += Math.sign(dh) * (1 - speed / 3) * 1.2 * dt;
    }
    // Pole push on flats so the rider never gets stuck.
    if (sp < t.pushSpeed && this.brake < 0.1) {
      const dir = this.switchStance ? -1 : 1;
      this.vel.addScaledVector(_f, dir * 2.2 * dt * (1 - sp / t.pushSpeed));
    }

    // Pop on release.
    let popImpulse = 0;
    if (!input.pop && this.popHeld && this.charge > 0.04) {
      const k = this.charge / t.maxCharge;
      popImpulse = t.popBase + t.popCharge * k;
      this.charged = k > 0.7;
      this.emit({ type: 'pop', charge: k });
      this.charge = 0;
    } else if (!input.pop) {
      this.charge = Math.max(0, this.charge - dt * 2);
    }

    this.pos.addScaledVector(this.vel, dt);

    // Surface following / takeoff detection.
    const h = this.terrain.height(this.pos.x, this.pos.z);
    this.terrain.normal(this.pos.x, this.pos.z, _n);
    const vn = this.vel.dot(_n);
    const needAccel = vn / dt;
    if (popImpulse > 0) {
      this.pos.y = Math.max(this.pos.y, h);
      this.vel.addScaledVector(_n, popImpulse);
      this.launchAssist(popImpulse);
      this.enterAir(false);
    } else if (this.grace <= 0 && (this.pos.y > h + 0.35 || needAccel > t.gravity * _n.y + t.adhesion + (this.lipKicker() ? 0 : t.bumpAdhesion))) {
      // Lip or crest: the snow falls away faster than gravity can hold us.
      this.pendingPop = 0.14; // late-pop window
      this.launchAssist(0);
      this.enterAir(false);
      this.hop = !this.lipKicker();
      this.latch = { steer: Math.abs(input.steer) > 0.05, flip: input.flip !== 0, roll: input.roll !== 0 };
    } else {
      this.pos.y = h;
      if (vn !== 0) this.vel.addScaledVector(_n, -vn);
      this.groundNormal.copy(_n);
      this.groundOrientation(this.quat);
    }

    if (this.mode === 'ground') this.tryRail(false);
  }

  /** Kicker whose lip the rider is leaving right now, if any. */
  private lipKicker(): KickerShape | null {
    for (const k of this.terrain.kickers) {
      const lip = k.z0 + k.rampLen;
      if (this.pos.z < lip - 2.5 || this.pos.z > lip + k.faceLen + 2.5) continue;
      if (Math.abs(this.pos.x - k.cx) > k.halfWidth + 0.8) continue;
      return k;
    }
    return null;
  }

  /**
   * Launch assist: nudge take-off speed (at most ±25%) so the flight lands in
   * the landing's sweet spot. Bigger pops aim further down the landing. Slow
   * riders still come up short and very fast ones still overshoot a little.
   */
  private launchAssist(pop: number): void {
    const k = this.lipKicker();
    if (!k) return;
    const v = this.vel.length();
    const vh = Math.hypot(this.vel.x, this.vel.z);
    if (v < 3 || vh < 2 || this.vel.z < 1) return;
    const landStart = k.deckEnd + k.knuckleLen * 0.6;
    const popFrac = clamp(pop / (TUNING.popBase + TUNING.popCharge), 0, 1);
    const prefer = 0.12 + 0.22 * popFrac;
    const sinA = this.vel.y / v;
    const cosA = vh / v;
    let best = Infinity;
    let bestV = v;
    for (let f = 0; f <= 0.6001; f += 0.04) {
      const zt = landStart + k.landLen * f;
      const dz = zt - this.pos.z;
      const xt = this.pos.x + (this.vel.x / this.vel.z) * dz;
      const D = dz * (vh / this.vel.z); // horizontal distance along travel
      const dy = this.terrain.height(xt, zt) - this.pos.y;
      const denom = 2 * cosA * cosA * (D * (sinA / cosA) - dy);
      if (denom <= 0) continue;
      const ideal = Math.sqrt((TUNING.gravity * D * D) / denom) * 1.015; // tiny margin for air drag
      const vv = clamp(ideal, v * 0.75, v * 1.25);
      if (vv !== ideal) continue; // unreachable target for this rider's speed
      const tFlight = D / (ideal * cosA);
      const n = this.terrain.normal(xt, zt, _n);
      // Arrival velocity in world space (travel direction kept).
      const hx = (this.vel.x / vh) * ideal * cosA;
      const hz = (this.vel.z / vh) * ideal * cosA;
      const vy = ideal * sinA - TUNING.gravity * tFlight;
      const impact = -(hx * n.x + vy * n.y + hz * n.z);
      const score = impact + Math.abs(f - prefer) * 6;
      if (score < best) {
        best = score;
        bestV = ideal;
      }
    }
    if (best === Infinity) {
      // Nothing reachable inside ±25%: help as much as allowed toward the landing.
      const zt = landStart + k.landLen * 0.1;
      const dz = zt - this.pos.z;
      const D = dz * (vh / this.vel.z);
      const dy = this.terrain.height(this.pos.x + (this.vel.x / this.vel.z) * dz, zt) - this.pos.y;
      const denom = 2 * cosA * cosA * (D * (sinA / cosA) - dy);
      bestV = denom > 0 ? clamp(Math.sqrt((TUNING.gravity * D * D) / denom), v * 0.75, v * 1.25) : v * 1.25;
    }
    this.vel.multiplyScalar(bestV / v);
  }

  private enterAir(fromRail: boolean): void {
    this.mode = 'air';
    this.airTime = 0;
    this.railAir = fromRail;
    this.hop = false;
    this.latch = { steer: false, flip: false, roll: false };
    if (!fromRail) this.chill = false;
    this.angVel.set(0, 0, 0);
    this.emit({
      type: 'takeoff',
      speed: this.vel.length(),
      switch: this.switchStance,
      charged: this.charged,
      chill: this.chill,
      fromRail,
    });
  }

  // ---------------------------------------------------------------- air
  private stepAir(dt: number, input: Intents): void {
    const t = TUNING;
    this.airTime += dt;
    this.sinceGround += dt;
    this.crouch += ((input.grabMute || input.grabTail || input.grabJapan ? 0.8 : 0.15) - this.crouch) * damp(8, dt);

    // Late pop: releasing within a short window after leaving a lip still pops.
    if (this.pendingPop > 0) {
      this.pendingPop -= dt;
      if (!input.pop && this.popHeld && this.charge > 0.04) {
        const k = this.charge / t.maxCharge;
        this.vel.y += (t.popBase + t.popCharge * k) * 0.85;
        this.launchAssist(t.popBase + t.popCharge * k);
        this.charged = k > 0.7;
        this.emit({ type: 'pop', charge: k });
        this.charge = 0;
        this.pendingPop = 0;
        this.hop = false;
        this.latch = { steer: false, flip: false, roll: false };
      }
    } else {
      this.charge = 0;
    }
    if (this.airTime < 0.12 && input.chill) this.chill = true;

    // Ballistics.
    this.vel.y -= t.gravity * dt;
    const sp = this.vel.length();
    this.vel.addScaledVector(this.vel, -0.0012 * sp * dt);
    this.pos.addScaledVector(this.vel, dt);

    // Rotation model.
    let mul = 1;
    if (this.charged) mul *= t.chargedMul;
    if (this.chill) mul *= t.chillMul;
    const up = _a.set(0, 1, 0).applyQuaternion(this.quat);
    const upright = up.y;

    // Just after getting up, or just off a rail, held keys don't throw a trick.
    // Keys held through an un-popped take-off (carving, tucking) don't throw tricks until re-pressed.
    if (this.latch.steer && Math.abs(input.steer) < 0.05) this.latch.steer = false;
    if (this.latch.flip && input.flip === 0) this.latch.flip = false;
    if (this.latch.roll && input.roll === 0) this.latch.roll = false;
    if (this.latch.steer || this.latch.flip || this.latch.roll) {
      input = { ...input, steer: this.latch.steer ? 0 : input.steer, flip: this.latch.flip ? 0 : input.flip, roll: this.latch.roll ? 0 : input.roll };
    }
    // On an unplanned hop, carve/tuck keys are ignored entirely (pop to make it a real jump).
    const steerIn = this.hop || (this.railAir && this.airTime < 0.3) ? 0 : input.steer;
    const flipIn = this.hop || this.grace > 0 ? 0 : input.flip;
    const rollIn = this.hop || this.grace > 0 ? 0 : input.roll;
    input = { ...input, steer: steerIn, flip: flipIn, roll: rollIn };

    // Spin (body yaw).
    let targetSpin: number;
    if (input.steer !== 0 && Math.abs(input.steer) > 0.05) {
      targetSpin = -Math.sign(input.steer) * Math.min(1, Math.abs(input.steer) * 1.2) * t.spinRate * mul;
    } else {
      targetSpin = this.spinSettleRate(upright);
    }
    // Flip (body pitch): W front (+), S back (-).
    let targetFlip: number;
    let targetRoll: number;
    if (input.flip !== 0) targetFlip = input.flip * t.flipRate * mul * (Math.abs(input.steer) > 0.05 ? 1.2 : 1);
    else targetFlip = this.flipMomentum(this.angVel.x, upright, 0);
    if (input.roll !== 0) targetRoll = -input.roll * t.rollRate * mul;
    else targetRoll = this.flipMomentum(this.angVel.z, upright, 2);

    // Self-levelling once mostly upright and no flip/roll input.
    if (input.flip === 0 && input.roll === 0 && upright > 0.3) {
      const target = this.predictLandingNormal(_b);
      const axis = _l.crossVectors(up, target);
      const s = axis.length();
      if (s > 1e-4) {
        const angle = Math.asin(Math.min(1, s));
        axis.multiplyScalar((Math.min(angle * 7, 5.5) * mul) / s);
        _qi.copy(this.quat).invert();
        axis.applyQuaternion(_qi);
        targetFlip = axis.x;
        targetRoll = axis.z;
      }
    }

    const r = damp(t.rateResponse, dt);
    this.angVel.x += (targetFlip - this.angVel.x) * r;
    this.angVel.y += (targetSpin - this.angVel.y) * r;
    this.angVel.z += (targetRoll - this.angVel.z) * r;

    const w = this.angVel.length();
    if (w > 1e-5) {
      _b.copy(this.angVel).divideScalar(w);
      _q.setFromAxisAngle(_b, w * dt);
      this.quat.multiply(_q).normalize();
    }

    this.tryRail(true);
    if (this.mode !== 'air') return;

    // Ground contact.
    const h = this.terrain.height(this.pos.x, this.pos.z);
    if (this.pos.y <= h && this.vel.y <= 0.5) {
      this.pos.y = h;
      this.land();
    }
  }

  /** Spin keeps momentum after release and eases into the nearest 180. */
  private spinSettleRate(upright: number): number {
    const cur = this.angVel.y;
    if (upright < 0.35) return cur;
    const fwd = _b.set(0, 0, 1).applyQuaternion(this.quat);
    const yawBody = Math.atan2(fwd.x, fwd.z);
    const yawVel = Math.atan2(this.vel.x, this.vel.z);
    const rel = wrapAngle(yawBody - yawVel);
    // Signed error to the nearest aligned/switch orientation.
    const err = rel - Math.round(rel / Math.PI) * Math.PI;
    const dir = Math.sign(cur);
    // Close to a clean orientation, or barely spinning: capture it (PD-style).
    if (Math.abs(err) < 0.5 && (Math.abs(cur) < 3 || Math.sign(-err) !== dir)) return -err * 9;
    if (Math.abs(cur) < 0.2) return -err * 6;
    // Otherwise keep spinning in the same direction, decelerating to arrive.
    const r = ((rel % Math.PI) + Math.PI) % Math.PI; // 0..PI
    const rem = dir > 0 ? Math.PI - r : r;
    const settle = Math.sqrt(2 * 18 * rem);
    return dir * Math.max(2.2, Math.min(Math.abs(cur), settle));
  }

  /** Flips and rolls keep turning until the rider is upright again. */
  private flipMomentum(cur: number, upright: number, axis: 0 | 2): number {
    if (upright > 0.3) return cur * 0.9;
    const min = axis === 0 ? 4.2 : 3.8;
    return Math.abs(cur) < 0.2 ? cur : Math.sign(cur) * Math.max(min, Math.abs(cur));
  }

  private predictLandingNormal(out: THREE.Vector3): THREE.Vector3 {
    const lead = Math.min(0.5, Math.max(0.15, this.airTime));
    const x = this.pos.x + this.vel.x * lead;
    const z = this.pos.z + this.vel.z * lead;
    this.terrain.normal(x, z, out);
    return out.lerp(UP, 0.25).normalize();
  }

  private land(): void {
    const n = this.terrain.normal(this.pos.x, this.pos.z, this.groundNormal);
    const up = _a.set(0, 1, 0).applyQuaternion(this.quat);
    const tilt = Math.acos(clamp(up.dot(n), -1, 1));
    const fwd = _b.set(0, 0, 1).applyQuaternion(this.quat);
    fwd.addScaledVector(n, -fwd.dot(n));
    const vt = _f.copy(this.vel).addScaledVector(n, -this.vel.dot(n));
    let yawErr = 0;
    let sw = false;
    if (fwd.lengthSq() > 1e-6 && vt.lengthSq() > 1e-6) {
      const ang = fwd.angleTo(vt);
      sw = ang > Math.PI / 2;
      yawErr = sw ? Math.PI - ang : ang;
    }
    const impact = Math.max(0, -this.vel.dot(n));
    const deg = 180 / Math.PI;
    const tDeg = tilt * deg;
    const yDeg = yawErr * deg;

    // Coming off a rail or box the skis are allowed to swing back round on touchdown.
    // Hops off bumps are absorbed: only a truly huge impact or landing upside down crashes.
    const yawCrash = this.railAir || this.hop ? 100 : 60;
    const tiltCrash = this.hop ? 70 : 50;
    let grade: LandingGrade;
    if (impact > (this.hop ? 17 : 15) || tDeg > tiltCrash || yDeg > yawCrash) grade = 'crash';
    else if (tDeg < 18 && yDeg < 15 && impact < 9) grade = 'stomp';
    else if (tDeg < 30 && yDeg < 28 && impact < 11) grade = 'clean';
    else grade = 'sketchy';

    const airTime = this.airTime;
    this.emit({ type: 'land', grade, tilt: tDeg, yawErr: yDeg, impact, switch: sw, airTime, hop: this.hop });
    if (grade === 'crash') {
      this.startCrash(impact > 15 ? 'flat landing' : 'over-rotated', impact);
      return;
    }

    // Keep tangential speed; sketchy and flat landings scrub some.
    this.vel.addScaledVector(n, -this.vel.dot(n));
    let keep = 1 - Math.max(0, impact - 6) * 0.025;
    if (grade === 'sketchy') keep -= 0.18;
    this.vel.multiplyScalar(clamp(keep, 0.45, 1));
    // Snap skis to the body heading; slip angle becomes a skid.
    const yawBody = Math.atan2(fwd.x, fwd.z);
    this.heading = yawBody;
    this.switchStance = sw;
    this.mode = 'ground';
    this.groundTime = 0;
    this.railAir = false;
    this.charged = false;
    this.chill = false;
    this.angVel.set(0, 0, 0);
    this.landingSquash = Math.min(1, 0.35 + impact / 10);
    this.skid = Math.max(this.skid, yawErr * 8 + impact * 0.4);
  }

  // ---------------------------------------------------------------- rails
  private tryRail(airborne: boolean): void {
    if (this.railCooldown > 0) return;
    for (const rail of this.terrain.rails) {
      const pts = rail.points;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        _a.subVectors(b, a);
        const len = _a.length();
        _a.divideScalar(len);
        _b.subVectors(this.pos, a);
        const s = _b.dot(_a);
        if (s < -0.2 || s > len) continue;
        const px = a.x + _a.x * s;
        const py = a.y + _a.y * s;
        const pz = a.z + _a.z * s;
        const lateral = Math.hypot(this.pos.x - px, this.pos.z - pz);
        if (lateral > rail.halfWidth + 0.5) continue;
        const dy = this.pos.y - py;
        if (dy < -0.4 || dy > (airborne ? 0.9 : 0.5)) continue;
        if (airborne && this.vel.y > 1.5) continue;
        const along = this.vel.dot(_a);
        if (along < 1.5) continue;
        // Engage.
        this.rail = rail;
        this.railSeg = i;
        this.railDist = 0;
        const fwd = _l.set(0, 0, 1).applyQuaternion(this.quat);
        const railYaw = Math.atan2(_a.x, _a.z);
        const bodyYaw = Math.atan2(fwd.x, fwd.z);
        const rel = wrapAngle(bodyYaw - railYaw);
        // Snap to the nearest of 0 / ±90 / 180 stances.
        this.railSlide = Math.round(rel / (Math.PI / 2)) * (Math.PI / 2);
        this.pos.set(px, py, pz);
        this.vel.copy(_a).multiplyScalar(Math.max(along, 3));
        if (airborne) this.landingSquash = 0.5;
        this.mode = 'rail';
        this.angVel.set(0, 0, 0);
        this.emit({ type: 'railOn', rail, slide: this.railSlide });
        return;
      }
    }
  }

  private stepRail(dt: number, input: Intents): void {
    const rail = this.rail;
    if (!rail) {
      this.mode = 'air';
      return;
    }
    const a = rail.points[this.railSeg];
    const b = rail.points[this.railSeg + 1];
    const dir = _a.subVectors(b, a);
    const len = dir.length();
    dir.divideScalar(len);
    let speed = this.vel.dot(dir);
    speed += -TUNING.gravity * dir.y * dt;
    speed -= TUNING.railFriction * TUNING.gravity * dt + 0.0025 * speed * speed * dt;
    speed = Math.max(speed, 2.5);
    // A/D rotate the slide stance.
    this.railSlide = wrapAngle(this.railSlide - input.steer * 4.2 * dt);
    if (Math.abs(input.steer) < 0.05) {
      const snap = Math.round(this.railSlide / (Math.PI / 2)) * (Math.PI / 2);
      this.railSlide += (snap - this.railSlide) * damp(10, dt);
    }
    this.vel.copy(dir).multiplyScalar(speed);
    this.pos.addScaledVector(this.vel, dt);
    this.railDist += speed * dt;
    this.crouch += (0.4 - this.crouch) * damp(8, dt);

    // Orientation: stand on the rail with the slide stance.
    const railYaw = Math.atan2(dir.x, dir.z);
    this.heading = railYaw + this.railSlide;
    this.groundNormal.set(0, 1, 0);
    this.groundOrientation(this.quat);

    _b.subVectors(this.pos, a);
    const s = _b.dot(dir);
    let popped = false;
    if (!input.pop && this.popHeld) popped = true;
    if (s >= len) {
      if (this.railSeg < rail.points.length - 2) {
        this.railSeg += 1;
        return;
      }
    }
    if (s >= len || popped) {
      if (popped) this.vel.y += 3.2;
      this.vel.y += 0.6;
      this.emit({ type: 'railOff', rail, distance: this.railDist, popped });
      this.rail = null;
      this.railCooldown = 0.35;
      this.enterAir(true);
    }
  }

  /** Trees and rocks: running into one is a crash; the rider is pushed clear of it. */
  private checkObstacles(): void {
    for (const o of this.terrain.obstacles) {
      if (o.z < this.pos.z - 2.5) continue;
      if (o.z > this.pos.z + 2.5) break;
      const dx = this.pos.x - o.x;
      const dz = this.pos.z - o.z;
      const d = Math.hypot(dx, dz);
      const reach = o.r + 0.3;
      if (d >= reach || this.pos.y > o.y + o.h) continue;
      const nx = d > 1e-3 ? dx / d : 1;
      const nz = d > 1e-3 ? dz / d : 0;
      this.pos.x = o.x + nx * reach;
      this.pos.z = o.z + nz * reach;
      const into = this.vel.x * nx + this.vel.z * nz;
      if (into < 0) {
        this.vel.x -= into * nx * 1.3;
        this.vel.z -= into * nz * 1.3;
      }
      this.startCrash(o.kind === 'tree' ? 'hit a tree' : 'hit a rock', Math.abs(into));
      return;
    }
  }

  // ---------------------------------------------------------------- crash
  private startCrash(reason: string, impact: number): void {
    this.mode = 'crash';
    this.crashSpeed = this.vel.length();
    this.railAir = false;
    this.crashTimer = TUNING.crashTime;
    this.angVel.set(4 + this.rng() * 3, 2 - this.rng() * 4, 3 - this.rng() * 6);
    this.emit({ type: 'crash', reason, impact });
  }

  private stepCrash(dt: number): void {
    this.crashTimer -= dt;
    const n = this.terrain.normal(this.pos.x, this.pos.z, this.groundNormal);
    _g.set(0, -TUNING.gravity, 0).addScaledVector(n, TUNING.gravity * n.y);
    this.vel.addScaledVector(_g, dt);
    this.vel.multiplyScalar(1 - Math.min(1, 1.7 * dt));
    this.pos.addScaledVector(this.vel, dt);
    const h = this.terrain.height(this.pos.x, this.pos.z);
    if (this.pos.y < h + 0.25) {
      this.pos.y = h + 0.25;
      const vn = this.vel.dot(n);
      if (vn < 0) this.vel.addScaledVector(n, -vn * 1.25);
    } else {
      this.vel.y -= TUNING.gravity * dt;
    }
    this.angVel.multiplyScalar(1 - Math.min(1, 1.3 * dt));
    const w = this.angVel.length();
    if (w > 1e-4) {
      _q.setFromAxisAngle(_b.copy(this.angVel).divideScalar(w), w * dt);
      this.quat.multiply(_q).normalize();
    }
    if (this.crashTimer <= 0) this.recover();
  }

  private recover(): void {
    const cxr = this.terrain.centerX(this.pos.z);
    this.pos.x = cxr + clamp(this.pos.x - cxr, -18, 18);
    // Never get up with a tree or rock straight ahead: step to the clear side of it.
    for (let i = 0; i < 4; i += 1) {
      const hit = this.terrain.obstacles.find((o) => o.z > this.pos.z - 1 && o.z < this.pos.z + 30 && Math.abs(o.x - this.pos.x) < o.r + 1.2);
      if (!hit) break;
      const dir = Math.sign(cxr - hit.x) || 1;
      this.pos.x = hit.x + dir * (hit.r + 1.6);
    }
    this.pos.y = this.terrain.height(this.pos.x, this.pos.z);
    this.heading = 0;
    // Face down the fall line, nudged back toward the park centre.
    const cx = this.terrain.centerX(this.pos.z);
    this.heading = clamp((cx - this.pos.x) * 0.03, -0.4, 0.4);
    this.terrain.normal(this.pos.x, this.pos.z, this.groundNormal);
    // Get back up already moving: along the snow (never into or off it), at a
    // good share of the speed the crash started with.
    const n = this.groundNormal;
    this.vel.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    this.vel.addScaledVector(n, -this.vel.dot(n)).normalize();
    this.vel.multiplyScalar(clamp(this.crashSpeed * 0.6, 9, 20));
    this.mode = 'ground';
    this.groundTime = 0;
    this.grace = TUNING.recoverGrace;
    this.charge = 0;
    this.tuck = 0;
    this.switchStance = false;
    this.angVel.set(0, 0, 0);
    this.groundOrientation(this.quat);
    this.emit({ type: 'recover' });
  }

  /** Remaining forward distance to the finish. */
  get progress(): number {
    return clamp((this.pos.z - this.terrain.startZ) / (this.terrain.finishZ - this.terrain.startZ), 0, 1);
  }
}
