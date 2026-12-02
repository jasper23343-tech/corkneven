import * as THREE from 'three';
import { clamp, damp } from '../world/noise';

export type Outfit = {
  jacket: string;
  /** Lower half of the jacket; same as `jacket` for a plain one. */
  jacketLow: string;
  pants: string;
  gloves: string;
  helmet: string;
  lens: string;
  skis: string;
  accent: string;
  /** 0 slim … 1 baggy. */
  fit: number;
};
export type BodyKind = 'rider' | 'snowman';

export const OUTFITS: Record<string, Outfit> = {
  freeride: { jacket: '#f4f5f7', jacketLow: '#2b2d33', pants: '#eceef1', gloves: '#f4f5f7', helmet: '#1d2f6b', lens: '#3b4150', skis: '#bcd3e2', accent: '#e23b3b', fit: 1 },
  ember: { jacket: '#ff5a3c', jacketLow: '#ff5a3c', pants: '#22304d', gloves: '#202329', helmet: '#f2f4f7', lens: '#ff9b3d', skis: '#eef1f5', accent: '#ffc845', fit: 0.2 },
  glacier: { jacket: '#2fb7c9', jacketLow: '#1c2230', pants: '#f0efe9', gloves: '#1c2230', helmet: '#1c2230', lens: '#8fd3ff', skis: '#f25d8e', accent: '#1c2230', fit: 0.55 },
  forest: { jacket: '#3f6f4a', jacketLow: '#3f6f4a', pants: '#d9b26a', gloves: '#3a2a1c', helmet: '#e86b2a', lens: '#ffc845', skis: '#f2ecd8', accent: '#e86b2a', fit: 0.4 },
  midnight: { jacket: '#1b1f2b', jacketLow: '#6b4cff', pants: '#1b1f2b', gloves: '#6b4cff', helmet: '#f4f5f7', lens: '#c45cff', skis: '#1b1f2b', accent: '#6b4cff', fit: 0.8 },
};

/** Colour slots the player can edit, with labels. */
export const OUTFIT_SLOTS: Array<[Exclude<keyof Outfit, 'fit'>, string]> = [
  ['jacket', 'Jacket'],
  ['jacketLow', 'Jacket lower'],
  ['pants', 'Pants'],
  ['gloves', 'Gloves'],
  ['helmet', 'Helmet / hat'],
  ['lens', 'Goggles'],
  ['skis', 'Skis'],
  ['accent', 'Accent'],
];

export type RigPose = {
  crouch: number;
  edge: number;
  squash: number;
  grab: 'none' | 'Mute' | 'Tail' | 'Japan';
  air: boolean;
  crash: boolean;
  tuck: number;
  brake: number;
  time: number;
  railSlide: boolean;
};

import { ModelBody } from './ModelBody';
import { SnowmanBody, type SnowmanModelInfo } from './SnowmanBody';

const Y = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();

/** Places a unit (height 1, Y-aligned) mesh between two points. */
function placeBone(mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, thickness: number): void {
  _d.subVectors(to, from);
  const len = _d.length();
  mesh.position.copy(from).addScaledVector(_d, 0.5);
  if (len > 1e-5) mesh.quaternion.setFromUnitVectors(Y, _d.divideScalar(len));
  mesh.scale.set(thickness, len, thickness);
}

/** Two-bone IK: returns joint position given root, target, lengths and bend hint. */
function solveIK(root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, hint: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _a.subVectors(target, root);
  let dist = _a.length();
  dist = clamp(dist, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  _a.normalize();
  const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  _b.copy(hint).addScaledVector(_a, -hint.dot(_a)).normalize();
  return out.copy(root).addScaledVector(_a, x).addScaledVector(_b, h);
}

/**
 * Procedural articulated skier (original design): capsule limbs driven by IK so
 * crouch, edging, grabs and crashes all read from the gameplay state.
 */
export class SkierRig {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly skiL: THREE.Group;
  private readonly skiR: THREE.Group;
  private readonly torso: THREE.Mesh;
  private readonly pelvis: THREE.Mesh;
  private readonly head: THREE.Group;
  private readonly limbs: Record<string, THREE.Mesh> = {};
  private readonly hands: THREE.Mesh[] = [];
  private readonly poles: THREE.Group[] = [];
  private readonly boots: THREE.Mesh[] = [];
  private readonly mats: Record<'jacket' | 'pants' | 'helmet' | 'skis' | 'accent', THREE.MeshStandardMaterial>;
  private grabBlend = 0;
  private lastGrab: RigPose['grab'] = 'Mute';
  private crouchS = 0;
  private readonly handOut = [new THREE.Vector3(), new THREE.Vector3()];
  private edgeS = 0;
  private model: ModelBody | null = null;
  private snowman: SnowmanBody | null = null;
  private snowmanModel: SnowmanModelInfo | null = null;
  private bodyKind: BodyKind = 'rider';
  private firstPerson = false;
  private outfit: Outfit;

  constructor(outfit: Outfit) {
    this.outfit = outfit;
    this.mats = {
      jacket: new THREE.MeshStandardMaterial({ color: outfit.jacket, roughness: 0.62 }),
      pants: new THREE.MeshStandardMaterial({ color: outfit.pants, roughness: 0.8 }),
      helmet: new THREE.MeshStandardMaterial({ color: outfit.helmet, roughness: 0.35, metalness: 0.05 }),
      skis: new THREE.MeshStandardMaterial({ color: outfit.skis, roughness: 0.4, metalness: 0.1 }),
      accent: new THREE.MeshStandardMaterial({ color: outfit.accent, roughness: 0.5 }),
    };
    const dark = new THREE.MeshStandardMaterial({ color: '#1a1d24', roughness: 0.55 });
    const lens = new THREE.MeshStandardMaterial({ color: '#ff9b3d', roughness: 0.15, metalness: 0.6, emissive: '#5a2400', emissiveIntensity: 0.4 });
    const metal = new THREE.MeshStandardMaterial({ color: '#c9ced8', roughness: 0.3, metalness: 0.8 });

    const capsule = new THREE.CapsuleGeometry(0.5, 1, 4, 10);
    capsule.scale(1, 1 / 2, 1); // unit height including caps ≈ 1
    const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);

    this.root.add(this.body);

    // Skis with upturned tips and bindings.
    const makeSki = (): THREE.Group => {
      const g = new THREE.Group();
      const shape = new THREE.Shape();
      shape.moveTo(-0.05, -0.8);
      shape.lineTo(0.05, -0.8);
      shape.lineTo(0.055, 0.82);
      shape.quadraticCurveTo(0, 0.9, -0.055, 0.82);
      shape.lineTo(-0.05, -0.8);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelEnabled: false, curveSegments: 6 });
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0.022, 0);
      // Bend the tip and tail up.
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        const z = pos.getZ(i);
        const lift = z > 0.62 ? (z - 0.62) ** 2 * 1.8 : z < -0.68 ? (z + 0.68) ** 2 * 1.2 : 0;
        pos.setY(i, pos.getY(i) + lift);
      }
      geo.computeVertexNormals();
      const ski = new THREE.Mesh(geo, this.mats.skis);
      ski.castShadow = true;
      g.add(ski);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.004, 1.1), this.mats.accent);
      stripe.position.set(0, 0.024, 0.1);
      g.add(stripe);
      const binding = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.05, 0.3), metal);
      binding.position.set(0, 0.045, -0.03);
      g.add(binding);
      return g;
    };
    this.skiL = makeSki();
    this.skiR = makeSki();
    this.root.add(this.skiL, this.skiR);

    const mk = (name: string, mat: THREE.Material, geo: THREE.BufferGeometry = capsule) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      this.body.add(m);
      this.limbs[name] = m;
      return m;
    };
    for (const side of ['L', 'R']) {
      mk(`thigh${side}`, this.mats.pants);
      mk(`shin${side}`, this.mats.pants);
      mk(`upper${side}`, this.mats.jacket);
      mk(`fore${side}`, this.mats.jacket);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.3), dark);
      boot.castShadow = true;
      this.body.add(boot);
      this.boots.push(boot);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), dark);
      hand.castShadow = true;
      this.body.add(hand);
      this.hands.push(hand);
      const pole = new THREE.Group();
      const shaft = new THREE.Mesh(cyl, metal);
      shaft.scale.set(0.018, 1.15, 0.018);
      shaft.position.y = -0.55;
      const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 10), dark);
      basket.position.y = -1.0;
      const grip = new THREE.Mesh(cyl, dark);
      grip.scale.set(0.03, 0.14, 0.03);
      pole.add(shaft, basket, grip);
      this.body.add(pole);
      this.poles.push(pole);
    }
    this.pelvis = mk('pelvis', this.mats.pants);
    this.torso = mk('torso', this.mats.jacket);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.04, 8, 16), this.mats.accent);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.3;
    this.torso.add(collar);

    this.head = new THREE.Group();
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), this.mats.helmet);
    helmet.castShadow = true;
    helmet.position.y = 0.03;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.128, 14, 10), dark);
    const goggle = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.142, 0.07, 18, 1, true, -1.1, 2.2), lens);
    goggle.rotation.y = Math.PI;
    goggle.position.set(0, 0.0, 0.0);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.143, 0.012, 6, 20), this.mats.accent);
    strap.rotation.x = Math.PI / 2;
    this.head.add(face, helmet, goggle, strap);
    this.body.add(this.head);
  }

  setOutfit(outfit: Outfit): void {
    const fitChanged = outfit.fit !== this.outfit.fit;
    this.outfit = outfit;
    for (const key of Object.keys(this.mats) as Array<keyof typeof this.mats>) this.mats[key].color.set(outfit[key]);
    if (this.model && fitChanged) this.model.setFit(outfit.fit);
    this.model?.paint(outfit);
    this.snowman?.setOutfit(outfit);
  }

  /** Imported snowman model to use instead of the built-in one (optional). */
  setSnowmanModel(info: SnowmanModelInfo | null): void {
    this.snowmanModel = info;
  }

  /** Swap between the human rider and the snowman. The physics body is identical. */
  setBody(kind: BodyKind): void {
    this.bodyKind = kind;
    const snow = kind === 'snowman';
    if (snow && !this.snowman) {
      this.snowman = new SnowmanBody(this.body, this.snowmanModel);
      this.snowman.setOutfit(this.outfit);
    }
    const fp = this.firstPerson; // first person: only skis and poles stay visible
    this.snowman?.setVisible(snow && !fp);
    this.model?.setVisible(!snow && !fp);
    const capsule = !snow && !this.model && !fp;
    for (const m of Object.values(this.limbs)) m.visible = capsule;
    for (const m of [...this.hands, ...this.boots]) m.visible = capsule;
    this.head.visible = capsule;
    const skis = !(snow && this.snowman?.hideSkis);
    this.skiL.visible = skis;
    this.skiR.visible = skis;
    for (const p of this.poles) p.visible = !(snow && this.snowman?.hidePoles);
  }

  setFirstPerson(on: boolean): void {
    if (on === this.firstPerson) return;
    this.firstPerson = on;
    this.setBody(this.bodyKind);
  }

  get body3d(): BodyKind {
    return this.bodyKind;
  }

  /** Swap the capsule body for a rigged character (skis and poles stay procedural). */
  attachModel(scene: THREE.Object3D): void {
    try {
      this.model = new ModelBody(scene, this.body, this.outfit, this.mats.helmet, this.mats.accent);
    } catch (err) {
      console.warn('Rider model could not be rigged; keeping the procedural rider.', err);
      this.model = null;
      return;
    }
    this.setBody(this.bodyKind);
  }

  get hasModel(): boolean {
    return this.model !== null;
  }

  /** Pose the rig in root-local space (root sits at the feet, +z = ski tips). */
  update(pose: RigPose, dt: number): void {
    const wantGrab = pose.grab !== 'none' && pose.air;
    if (pose.grab !== 'none') this.lastGrab = pose.grab;
    this.grabBlend += ((wantGrab ? 1 : 0) - this.grabBlend) * damp(wantGrab ? 14 : 9, dt);
    const g = this.grabBlend;
    this.crouchS += (pose.crouch + pose.squash * 0.6 - this.crouchS) * damp(14, dt);
    this.edgeS += (pose.edge - this.edgeS) * damp(10, dt);
    const mk = this.model ? 1 : 0; // the rigged body has a longer torso: tuck harder to reach grabs
    const crouch = clamp(0.24 + this.crouchS * 0.8 + g * (0.35 + 0.2 * mk), 0, 1.1 + 0.15 * mk);
    const t = pose.time;

    // Skis: edge tilt and grab-driven tilts.
    const stance = 0.13;
    const skiLift = g * (0.18 + 0.32 * mk);
    const japan = this.lastGrab === 'Japan' ? g : 0;
    const tail = this.lastGrab === 'Tail' ? g : 0;
    for (const [i, ski] of [this.skiL, this.skiR].entries()) {
      const s = i === 0 ? 1 : -1;
      ski.position.set(s * stance, skiLift, 0);
      ski.rotation.set(-tail * 0.45 + japan * 0.25, s * japan * 0.35, this.edgeS * 0.45);
      if (pose.brake > 0.05 && !pose.air) ski.rotation.y += s * -0.12 * pose.brake;
    }

    // Body leans into the turn around the ski axis.
    this.body.rotation.set(0, 0, this.edgeS * 0.38);

    const legLen = 0.47;
    const hipY = 0.18 + skiLift + (0.84 - crouch * 0.42) * (1 - pose.tuck * 0.12);
    const hipZ = -0.06 - crouch * 0.12;
    const fwdLean = 0.18 + crouch * 0.55 + pose.tuck * 0.5 + (0.12 + g * 0.45) * mk;

    const hip = _c.set(0, hipY, hipZ);
    placeBone(this.pelvis, _a.set(-0.11, hipY, hipZ), _b.set(0.11, hipY, hipZ), 0.26);

    // Torso.
    const chest = new THREE.Vector3(0, hipY + Math.cos(fwdLean) * 0.48, hipZ + Math.sin(fwdLean) * 0.48);
    placeBone(this.torso, hip, chest, 0.34);
    this.torso.scale.x = 0.42;
    this.head.position.set(0, chest.y + Math.cos(fwdLean * 0.6) * 0.22, chest.z + Math.sin(fwdLean * 0.6) * 0.22 + 0.02);
    this.head.rotation.set(-fwdLean * 0.4 + 0.15, 0, 0);

    // Legs with IK.
    const knee = new THREE.Vector3();
    const ankle = new THREE.Vector3();
    const hipJ = new THREE.Vector3();
    for (let i = 0; i < 2; i += 1) {
      const s = i === 0 ? 1 : -1;
      const side = i === 0 ? 'L' : 'R';
      hipJ.set(s * 0.1, hipY, hipZ);
      ankle.set(s * stance, 0.12 + skiLift, -0.03);
      solveIK(hipJ, ankle, legLen, legLen, _d.set(0, 0.2, 1), knee);
      placeBone(this.limbs[`thigh${side}`], hipJ, knee, 0.2);
      placeBone(this.limbs[`shin${side}`], knee, ankle, 0.17);
      this.boots[i].position.set(s * stance, 0.1 + skiLift, -0.02);
      this.boots[i].rotation.copy(i === 0 ? this.skiL.rotation : this.skiR.rotation);
    }

    // Arms: balance pose, tuck, grab reach, crash flail.
    const shoulderY = chest.y - 0.04;
    const elbow = new THREE.Vector3();
    const hand = new THREE.Vector3();
    const shoulder = new THREE.Vector3();
    for (let i = 0; i < 2; i += 1) {
      const s = i === 0 ? 1 : -1;
      const side = i === 0 ? 'L' : 'R';
      shoulder.set(s * 0.2, shoulderY, chest.z);
      // Default balance hands forward and out.
      hand.set(s * (0.34 + (pose.air ? 0.12 : 0)), hipY + 0.05 + (pose.air ? 0.12 : 0), hipZ + 0.42);
      if (pose.tuck > 0.05 && !pose.air) hand.lerp(_a.set(s * 0.12, hipY + 0.12, hipZ + 0.55), pose.tuck);
      if (pose.crash) hand.set(s * 0.6, shoulderY + 0.3 * Math.sin(t * 13 + i * 2), chest.z + 0.25 * Math.cos(t * 11 + i));
      // Grab reach target (one hand, opposite ski for mute/japan).
      const grabHand = this.lastGrab === 'Mute' || this.lastGrab === 'Japan' ? 0 : 1;
      if (g > 0.01 && i === grabHand) {
        const skiSide = this.lastGrab === 'Tail' ? -s : s;
        const zTarget = this.lastGrab === 'Tail' ? -0.42 : 0.32;
        hand.lerp(_a.set(skiSide * stance * -1 + s * 0.02, skiLift + 0.1, zTarget), g);
      }
      solveIK(shoulder, hand, 0.28, 0.28, _d.set(s * 0.6, -0.3, -0.6), elbow);
      placeBone(this.limbs[`upper${side}`], shoulder, elbow, 0.15);
      placeBone(this.limbs[`fore${side}`], elbow, hand, 0.13);
      this.hands[i].position.copy(hand);
      if (this.model) this.model.handTargets[i].copy(hand);
      this.handOut[i].copy(hand);
      const pole = this.poles[i];
      pole.position.copy(hand);
      const swing = pose.air ? -0.9 - g * 0.6 : -0.45 - pose.tuck * 0.9;
      pole.rotation.set(swing, 0, s * (pose.air ? 0.35 : 0.12));
    }

    if (this.bodyKind === 'snowman' && this.snowman) {
      this.snowman.pose({ crouch, fwdLean, skiLift, hands: this.handOut });
    } else if (this.model) {
      this.model.pose({
        hip: hip,
        chest,
        fwdLean,
        crouch,
        skiL: this.skiL,
        skiR: this.skiR,
        stance,
        skiLift,
      });
      // Poles follow the model's real hands.
      for (let i = 0; i < 2; i += 1) this.poles[i].position.copy(this.model.handPos[i]);
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    for (const m of Object.values(this.mats)) m.dispose();
  }
}
