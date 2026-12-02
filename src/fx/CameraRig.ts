import * as THREE from 'three';
import { clamp, damp } from '../world/noise';
import type { Terrain } from '../world/Terrain';

export type CameraMode = 'chase' | 'pov' | 'free' | 'orbit' | 'trackside';

const _t = new THREE.Vector3();
const _d = new THREE.Vector3();
const _look = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();

/** Third-person chase camera with trauma shake, plus free/orbit/trackside cams for replays. */
export class CameraRig {
  mode: CameraMode = 'chase';
  private yaw = 0;
  private pitch = 0.18;
  private dist = 5;
  private readonly smoothPos = new THREE.Vector3();
  private readonly smoothLook = new THREE.Vector3();
  private readonly travel = new THREE.Vector3(0, 0, 1);
  private trauma = 0;
  private time = 0;
  private fovKick = 0;
  // Free camera state.
  private freeYaw = 0;
  private freePitch = -0.2;
  private readonly freePos = new THREE.Vector3();
  private readonly keys = new Set<string>();
  private dragging = false;
  private orbitAngle = 0;
  private readonly tracksidePos = new THREE.Vector3();
  private tracksideZ = -Infinity;
  // First-person state: body orientation and crouch fed in each frame.
  private readonly povQuat = new THREE.Quaternion();
  private povCrouch = 0;
  private povReady = false;

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly terrain: Terrain,
    private readonly dom: HTMLElement,
  ) {
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
    dom.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointermove', this.onMove);
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  punchFov(amount: number): void {
    this.fovKick = Math.max(this.fovKick, amount);
  }

  snap(target: THREE.Vector3, vel: THREE.Vector3): void {
    this.travel.set(vel.x, 0, vel.z);
    if (this.travel.lengthSq() < 0.01) this.travel.set(0, 0, 1);
    this.travel.normalize();
    this.yaw = Math.atan2(this.travel.x, this.travel.z);
    this.computeChase(target, vel, 0, true);
    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.smoothLook);
  }

  setMode(mode: CameraMode): void {
    if (mode === 'free' && this.mode !== 'free') {
      this.freePos.copy(this.camera.position);
      const dir = this.camera.getWorldDirection(_d);
      this.freeYaw = Math.atan2(dir.x, dir.z);
      // Start nearly level so W flies forward rather than into the snow.
      this.freePitch = clamp(Math.asin(clamp(dir.y, -1, 1)), -0.15, 0.3);
    }
    this.tracksideZ = -Infinity;
    this.mode = mode;
  }

  /** Test/photo helper: put the free camera at `pos` looking at `target`. */
  placeFree(pos: THREE.Vector3, target: THREE.Vector3): void {
    this.mode = 'free';
    this.freePos.copy(pos);
    const d = _d.subVectors(target, pos).normalize();
    this.freeYaw = Math.atan2(d.x, d.z);
    this.freePitch = Math.asin(clamp(d.y, -1, 1));
  }

  /** First-person view input: the rider's body orientation and crouch this frame. */
  setPovBody(quat: THREE.Quaternion, crouch: number): void {
    this.povQuat.copy(quat);
    this.povCrouch = crouch;
  }

  update(dt: number, target: THREE.Vector3, vel: THREE.Vector3, airborne: boolean): void {
    this.time += dt;
    if (this.mode !== 'pov') this.povReady = false;
    switch (this.mode) {
      case 'pov': {
        // Eyes inside the helmet; the view turns with the body (spins and flips included).
        _t.set(0, 1.58 - this.povCrouch * 0.42, 0.12).applyQuaternion(this.povQuat).add(target);
        // Camera looks down -z: face the ski tips, tipped down a little to see them.
        _q.copy(this.povQuat).multiply(_q2.setFromEuler(_e.set(-0.3, Math.PI, 0)));
        if (!this.povReady) {
          this.camera.quaternion.copy(_q);
          this.povReady = true;
        } else this.camera.quaternion.slerp(_q, damp(airborne ? 22 : 14, dt));
        this.camera.position.copy(_t);
        break;
      }
      case 'chase':
        this.computeChase(target, vel, dt, false, airborne);
        this.camera.position.copy(this.smoothPos);
        this.camera.lookAt(this.smoothLook);
        break;
      case 'free':
        this.updateFree(dt);
        break;
      case 'orbit': {
        this.orbitAngle += dt * 0.45;
        _t.set(Math.sin(this.orbitAngle) * 6.5, 2.2, Math.cos(this.orbitAngle) * 6.5).add(target);
        const g = this.terrain.height(_t.x, _t.z) + 0.8;
        if (_t.y < g) _t.y = g;
        this.camera.position.lerp(_t, damp(6, dt));
        this.camera.lookAt(_look.copy(target).setY(target.y + 0.9));
        break;
      }
      case 'trackside': {
        if (target.z > this.tracksideZ + 28 || target.z < this.tracksideZ - 40) {
          // Leapfrog to a new spot ahead of the rider, off to the side.
          const z = target.z + 22 + vel.z * 0.4;
          const side = Math.floor(z / 40) % 2 === 0 ? 1 : -1;
          const x = this.terrain.centerX(z) + side * 13;
          this.tracksidePos.set(x, this.terrain.height(x, z) + 1.7, z);
          this.tracksideZ = target.z;
        }
        this.camera.position.copy(this.tracksidePos);
        this.camera.lookAt(_look.copy(target).setY(target.y + 0.8));
        break;
      }
    }

    // Trauma shake (squared falloff), on top of any mode except free.
    if (this.trauma > 0 && this.mode !== 'free') {
      const s = this.trauma * this.trauma * (this.mode === 'pov' ? 0.35 : 1);
      const t = this.time * 32;
      this.camera.position.x += Math.sin(t * 1.3) * 0.18 * s;
      this.camera.position.y += Math.sin(t * 1.7 + 1) * 0.14 * s;
      this.camera.rotation.z += Math.sin(t * 1.1 + 2) * 0.04 * s;
      this.trauma = Math.max(0, this.trauma - dt * 1.6);
    }

    const speed = vel.length();
    this.fovKick = Math.max(0, this.fovKick - dt * 12);
    const fov = this.mode === 'chase' ? 58 + clamp(speed * 0.55, 0, 16) + this.fovKick : this.mode === 'pov' ? 74 + clamp(speed * 0.35, 0, 12) + this.fovKick : 55;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * damp(4, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  private computeChase(target: THREE.Vector3, vel: THREE.Vector3, dt: number, instant: boolean, airborne = false): void {
    // Follow the direction of travel (never the rider's spin).
    _d.set(vel.x, 0, vel.z);
    const hs = _d.length();
    if (hs > 1.2) {
      _d.divideScalar(hs);
      const k = instant ? 1 : damp(airborne ? 1.4 : 3.2, dt);
      this.travel.lerp(_d, k).normalize();
    }
    const targetYaw = Math.atan2(this.travel.x, this.travel.z);
    let dy = targetYaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += instant ? dy : dy * damp(4, dt);

    const speed = vel.length();
    const wantDist = 4.6 + clamp(speed * 0.07, 0, 2.2) + (airborne ? 0.8 : 0);
    this.dist += (wantDist - this.dist) * (instant ? 1 : damp(2.5, dt));
    const wantPitch = 0.2 + (airborne ? 0.08 : 0);
    this.pitch += (wantPitch - this.pitch) * (instant ? 1 : damp(2, dt));

    _t.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    const desired = _t.multiplyScalar(this.dist).add(target);
    desired.y += 1.3;
    // Keep above snow.
    const ground = this.terrain.height(desired.x, desired.z) + 0.9;
    if (desired.y < ground) desired.y = ground;
    // Smooth vertical more than horizontal so pops and landings feel weighty.
    if (instant) this.smoothPos.copy(desired);
    else {
      const kh = damp(9, dt);
      const kv = damp(airborne ? 3.5 : 6, dt);
      this.smoothPos.x += (desired.x - this.smoothPos.x) * kh;
      this.smoothPos.z += (desired.z - this.smoothPos.z) * kh;
      this.smoothPos.y += (desired.y - this.smoothPos.y) * kv;
      const g2 = this.terrain.height(this.smoothPos.x, this.smoothPos.z) + 0.6;
      if (this.smoothPos.y < g2) this.smoothPos.y = g2;
    }
    _look.copy(target).addScaledVector(this.travel, 2.5 + speed * 0.12);
    _look.y = target.y + 0.9 - (airborne ? 0.4 : 0) + Math.min(0, vel.y) * 0.05;
    if (instant) this.smoothLook.copy(_look);
    else this.smoothLook.lerp(_look, damp(10, dt));
  }

  private updateFree(dt: number): void {
    const k = this.keys;
    const speed = (k.has('ShiftLeft') ? 24 : 8) * dt;
    const fwd = _d.set(Math.sin(this.freeYaw) * Math.cos(this.freePitch), Math.sin(this.freePitch), Math.cos(this.freeYaw) * Math.cos(this.freePitch));
    const right = _t.set(-Math.cos(this.freeYaw), 0, Math.sin(this.freeYaw));
    if (k.has('KeyW')) this.freePos.addScaledVector(fwd, speed);
    if (k.has('KeyS')) this.freePos.addScaledVector(fwd, -speed);
    if (k.has('KeyD')) this.freePos.addScaledVector(right, speed);
    if (k.has('KeyA')) this.freePos.addScaledVector(right, -speed);
    if (k.has('KeyE')) this.freePos.y += speed;
    if (k.has('KeyQ')) this.freePos.y -= speed;
    if (k.has('ArrowLeft')) this.freeYaw += dt * 1.5;
    if (k.has('ArrowRight')) this.freeYaw -= dt * 1.5;
    if (k.has('ArrowUp')) this.freePitch += dt * 1.2;
    if (k.has('ArrowDown')) this.freePitch -= dt * 1.2;
    this.freePitch = clamp(this.freePitch, -1.45, 1.45);
    const g = this.terrain.height(this.freePos.x, this.freePos.z) + 0.3;
    if (this.freePos.y < g) this.freePos.y = g;
    this.camera.position.copy(this.freePos);
    const dir = _d.set(Math.sin(this.freeYaw) * Math.cos(this.freePitch), Math.sin(this.freePitch), Math.cos(this.freeYaw) * Math.cos(this.freePitch));
    this.camera.lookAt(_look.copy(this.freePos).add(dir));
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.type === 'keydown') this.keys.add(e.code);
    else this.keys.delete(e.code);
  };
  private readonly onDown = () => {
    if (this.mode === 'free') this.dragging = true;
  };
  private readonly onUp = () => {
    this.dragging = false;
  };
  private readonly onMove = (e: PointerEvent) => {
    if (!this.dragging || this.mode !== 'free') return;
    this.freeYaw -= e.movementX * 0.004;
    this.freePitch -= e.movementY * 0.004;
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
    this.dom.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointermove', this.onMove);
  }
}
