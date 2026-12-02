import * as THREE from 'three';
import { clamp, smoothstep } from '../world/noise';
import type { Outfit } from './SkierRig';

/**
 * Drives a rigged humanoid (Quaternius base character, see CREDITS.md) from the
 * rider's procedural pose: every frame the bones are reset to rest and then aimed
 * at IK targets (hips → chest → head, hips → knees → ankles, shoulders → elbows →
 * hands). Clothing is painted per vertex from the skin weights, so outfits are
 * just colours and no textures are needed.
 */

type Bones = Record<string, THREE.Bone>;

export type ModelPose = {
  hip: THREE.Vector3; // body-local hip centre target
  chest: THREE.Vector3;
  fwdLean: number;
  crouch: number;
  skiL: THREE.Object3D;
  skiR: THREE.Object3D;
  stance: number;
  skiLift: number;
};

const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _x = new THREE.Vector3();
const _h = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const FINGER = /^deff(index|middle|pinky|ring)/;

/** Clothing region for a joint name. */
function region(n: string): 'face' | 'jacket' | 'glove' | 'pants' | 'boot' {
  if (n.includes('head') || n.includes('neck')) return 'face';
  if (n.includes('foot') || n.includes('toe')) return 'boot';
  if (n.includes('hand') || FINGER.test(n) || n.includes('thumb')) return 'glove';
  if (n.includes('thigh') || n.includes('shin') || n === 'defhips') return 'pants';
  return 'jacket';
}

export class ModelBody {
  readonly wrapper = new THREE.Group();
  readonly handTargets = [new THREE.Vector3(), new THREE.Vector3()];
  readonly handPos = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly bones: Bones = {};
  private readonly rest = new Map<THREE.Bone, THREE.Quaternion>();
  private readonly meshes: THREE.SkinnedMesh[] = [];
  private readonly hipsRest = new THREE.Vector3();
  private readonly L = { thigh: 0, shin: 0, upper: 0, fore: 0, ankle: 0 };
  /** Bind-pose vertex positions, so the fit can be re-applied from scratch. */
  private readonly basePos: Float32Array[] = [];
  /** Per vertex: height within the jacket (0 hem .. 1 collar) and |x| across it (0..1). */
  private readonly jacketUV: Array<{ t: Float32Array; x: Float32Array }> = [];
  private lensMat: THREE.MeshStandardMaterial | null = null;

  constructor(
    scene: THREE.Object3D,
    private readonly body: THREE.Object3D,
    outfit: Outfit,
    helmetMat: THREE.Material,
    accentMat: THREE.Material,
  ) {
    const model = scene;
    scene.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[norm(o.name)] = o as THREE.Bone;
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) this.meshes.push(o as THREE.SkinnedMesh);
    });
    const need = ['defhips', 'defspine001', 'defspine002', 'defspine003', 'defneck', 'defhead', 'defthighl', 'defshinl', 'deffootl', 'defthighr', 'defshinr', 'deffootr', 'defupperarml', 'defforearml', 'defhandl', 'defupperarmr', 'defforearmr', 'defhandr'];
    for (const k of need) if (!this.bones[k]) throw new Error(`missing bone ${k}`);
    if (!this.meshes.length) throw new Error('no skinned mesh');

    this.wrapper.add(model);
    body.add(this.wrapper);
    for (const b of Object.values(this.bones)) this.rest.set(b, b.quaternion.clone());

    // Fists: curl the fingers so the hands read as gripping poles.
    for (const [name, b] of Object.entries(this.bones)) {
      if (!FINGER.test(name)) continue;
      const curl = name.endsWith('01l') || name.endsWith('01r') ? 0.9 : 1.2;
      b.quaternion.multiply(_q.setFromAxisAngle(_x.set(1, 0, 0), curl));
      this.rest.set(b, b.quaternion.clone());
    }

    // Measure in body space at rest.
    body.updateMatrixWorld(true);
    const posOf = (k: string, out: THREE.Vector3) => body.worldToLocal(this.bones[k].getWorldPosition(out));
    const box = new THREE.Box3();
    for (const m of this.meshes) {
      m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld));
    }
    // Face +z (ski tips): toes should be in front of the ankles.
    const toe = posOf('deftoel', new THREE.Vector3());
    const foot = posOf('deffootl', new THREE.Vector3());
    if (toe.z < foot.z) this.wrapper.rotation.y = Math.PI;
    // Scale so the hips sit ~1 m above the soles (matches the ski stance).
    body.updateMatrixWorld(true);
    const hips = posOf('defhips', new THREE.Vector3());
    const minY = box.min.y;
    const s = 1.0 / Math.max(0.2, hips.y - minY);
    this.wrapper.scale.setScalar(s);
    this.wrapper.position.y = -minY * s;
    body.updateMatrixWorld(true);
    posOf('defhips', this.hipsRest).sub(this.wrapper.position);

    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const len = (k1: string, k2: string) => posOf(k1, a).distanceTo(posOf(k2, b));
    this.L.thigh = len('defthighl', 'defshinl');
    this.L.shin = len('defshinl', 'deffootl');
    this.L.upper = len('defupperarml', 'defforearml');
    this.L.fore = len('defforearml', 'defhandl');
    this.L.ankle = posOf('deffootl', a).y; // ankle height above the sole

    for (const m of this.meshes) {
      m.castShadow = true;
      m.receiveShadow = false;
      m.frustumCulled = false;
      m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0 });
    }
    for (const m of this.meshes) this.basePos.push((m.geometry.attributes.position.array as Float32Array).slice());
    this.measureJacket();
    this.setFit(outfit.fit);
    this.addHelmet(helmetMat, accentMat);
    this.paint(outfit);
  }

  setVisible(v: boolean): void {
    this.wrapper.visible = v;
  }

  /** Dominant clothing region of each vertex. */
  private regions(m: THREE.SkinnedMesh): Array<ReturnType<typeof region>> {
    const geo = m.geometry;
    const si = geo.attributes.skinIndex;
    const sw = geo.attributes.skinWeight;
    const names = m.skeleton.bones.map((bn) => region(norm(bn.name)));
    const out: Array<ReturnType<typeof region>> = [];
    for (let i = 0; i < geo.attributes.position.count; i += 1) {
      let best = 0;
      let bestW = -1;
      for (let k = 0; k < 4; k += 1) {
        const w = sw.getComponent(i, k);
        if (w > bestW) {
          bestW = w;
          best = si.getComponent(i, k);
        }
      }
      out.push(names[best] ?? 'jacket');
    }
    return out;
  }

  /**
   * Puff the base mesh into ski clothing: push vertices out along smoothed
   * normals (shared across the flat-shaded duplicates so no seams open).
   */
  setFit(fit: number): void {
    const f = clamp(fit, 0, 1);
    const amount = { jacket: 0.022 + 0.055 * f, pants: 0.014 + 0.05 * f, glove: 0.012, boot: 0.026, face: 0 };
    for (const [mi, m] of this.meshes.entries()) {
      const geo = m.geometry;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      (pos.array as Float32Array).set(this.basePos[mi]);
      const nrm = geo.attributes.normal as THREE.BufferAttribute;
      const reg = this.regions(m);
      m.updateWorldMatrix(true, false);
      const unit = 1 / m.getWorldScale(new THREE.Vector3()).x; // metres → mesh units
      const key = (i: number) => `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`;
      const acc = new Map<string, THREE.Vector3>();
      for (let i = 0; i < pos.count; i += 1) {
        const k = key(i);
        const v = acc.get(k) ?? new THREE.Vector3();
        v.x += nrm.getX(i);
        v.y += nrm.getY(i);
        v.z += nrm.getZ(i);
        acc.set(k, v);
      }
      const shift = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i += 1) {
        const n = acc.get(key(i))!.clone().normalize();
        const a = amount[reg[i]] * unit;
        shift.set([n.x * a, n.y * a, n.z * a], i * 3);
      }
      for (let i = 0; i < pos.count; i += 1) pos.setXYZ(i, pos.getX(i) + shift[i * 3], pos.getY(i) + shift[i * 3 + 1], pos.getZ(i) + shift[i * 3 + 2]);
      pos.needsUpdate = true;
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
    }
  }

  /** Jacket-space coordinates of every vertex (bind pose), used for two-tone jackets. */
  private measureJacket(): void {
    const p = new THREE.Vector3();
    let yMin = Infinity;
    let yMax = -Infinity;
    let xMax = 0;
    const world: Array<{ y: Float32Array; x: Float32Array; jacket: boolean[] }> = [];
    this.body.updateMatrixWorld(true);
    for (const m of this.meshes) {
      const reg = this.regions(m);
      const n = m.geometry.attributes.position.count;
      const y = new Float32Array(n);
      const x = new Float32Array(n);
      for (let i = 0; i < n; i += 1) {
        this.body.worldToLocal(m.localToWorld(p.fromBufferAttribute(m.geometry.attributes.position, i)));
        y[i] = p.y;
        x[i] = Math.abs(p.x);
        if (reg[i] === 'jacket' && x[i] < 0.25) {
          yMin = Math.min(yMin, p.y);
          yMax = Math.max(yMax, p.y);
          xMax = Math.max(xMax, x[i]);
        }
      }
      world.push({ y, x, jacket: reg.map((r) => r === 'jacket') });
    }
    for (const w of world) {
      const t = new Float32Array(w.y.length);
      const x = new Float32Array(w.y.length);
      for (let i = 0; i < t.length; i += 1) {
        t[i] = clamp((w.y[i] - yMin) / Math.max(1e-3, yMax - yMin), 0, 1);
        x[i] = clamp(w.x[i] / Math.max(1e-3, xMax), 0, 1.5);
      }
      this.jacketUV.push({ t, x });
    }
  }

  /** Vertex colours by skin weights: jacket (optionally two-tone), pants, gloves, boots, face mask. */
  paint(outfit: Outfit): void {
    if (this.lensMat) this.lensMat.color.set(outfit.lens);
    const top = new THREE.Color(outfit.jacket);
    const low = new THREE.Color(outfit.jacketLow);
    const twoTone = outfit.jacketLow.toLowerCase() !== outfit.jacket.toLowerCase();
    const cols = {
      jacket: top,
      pants: new THREE.Color(outfit.pants),
      glove: new THREE.Color(outfit.gloves),
      boot: new THREE.Color('#2a2e36'),
      face: new THREE.Color('#1b1e24'),
    };
    const c = new THREE.Color();
    for (const [mi, m] of this.meshes.entries()) {
      const geo = m.geometry;
      const si = geo.attributes.skinIndex;
      const sw = geo.attributes.skinWeight;
      const n = geo.attributes.position.count;
      const arr = new Float32Array(n * 3);
      const names = m.skeleton.bones.map((bn) => region(norm(bn.name)));
      // The second primitive is the joint trim: shade it a touch darker.
      const trim = mi > 0 || (m.material as THREE.Material).name === 'M_Joints' ? 0.72 : 1;
      for (let i = 0; i < n; i += 1) {
        let best = 0;
        let bestW = -1;
        for (let k = 0; k < 4; k += 1) {
          const w = sw.getComponent(i, k);
          if (w > bestW) {
            bestW = w;
            best = si.getComponent(i, k);
          }
        }
        const reg = names[best] ?? 'jacket';
        c.copy(cols[reg]);
        if (reg === 'jacket' && twoTone) {
          // Dark lower half rising into the top colour through V-shaped stripes.
          const uv = this.jacketUV[mi];
          const v = uv.t[i] - 0.22 * Math.min(1, uv.x[i]);
          c.copy(low).lerp(top, smoothstep(0.68, 0.76, v));
          if (v > 0.38 && v < 0.68 && (((v * 12) % 1) + 1) % 1 < 0.26) c.lerp(top, 0.7);
        }
        c.multiplyScalar(trim);
        arr.set([c.r, c.g, c.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
  }

  private addHelmet(helmetMat: THREE.Material, accentMat: THREE.Material): void {
    const head = this.bones.defhead;
    // Head size from the vertices it drives (bind pose, mesh space → world).
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (const m of this.meshes) {
      const geo = m.geometry;
      const si = geo.attributes.skinIndex;
      const sw = geo.attributes.skinWeight;
      const idx = m.skeleton.bones.indexOf(head);
      for (let i = 0; i < geo.attributes.position.count; i += 1) {
        for (let k = 0; k < 4; k += 1) {
          if (si.getComponent(i, k) === idx && sw.getComponent(i, k) > 0.6) {
            box.expandByPoint(m.localToWorld(p.fromBufferAttribute(geo.attributes.position, i)));
          }
        }
      }
    }
    if (box.isEmpty()) return;
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const scale = head.getWorldScale(new THREE.Vector3()).x;
    const r = (Math.max(size.x, size.z) * 0.6) / scale;
    const g = new THREE.Group();
    head.add(g);
    g.position.copy(head.worldToLocal(centre.clone()));
    // Counter the head bone's rest orientation so the helmet sits upright.
    head.getWorldQuaternion(_q).invert();
    this.body.getWorldQuaternion(_qp);
    g.quaternion.copy(_q.multiply(_qp));
    const shell = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), helmetMat);
    shell.position.y = (size.y * 0.16) / scale;
    shell.castShadow = true;
    const lens = new THREE.MeshStandardMaterial({ color: '#ff9b3d', roughness: 0.12, metalness: 0.65, emissive: '#1a1206', emissiveIntensity: 0.3 });
    this.lensMat = lens;
    const goggle = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.98, r * 0.98, r * 0.42, 22, 1, true, -1.05, 2.1), lens);
    goggle.position.y = (size.y * 0.06) / scale;
    const strap = new THREE.Mesh(new THREE.TorusGeometry(r * 0.99, r * 0.07, 6, 24), accentMat);
    strap.rotation.x = Math.PI / 2;
    strap.position.y = goggle.position.y;
    g.add(shell, goggle, strap);
  }

  /** Aim a bone's +Y axis at a world-space point (shortest arc from its rest frame). */
  private aim(bone: THREE.Bone, target: THREE.Vector3): void {
    bone.updateWorldMatrix(true, false);
    const head = bone.getWorldPosition(_h);
    const want = _v.subVectors(target, head);
    if (want.lengthSq() < 1e-10) return;
    want.normalize();
    bone.getWorldQuaternion(_qb);
    const cur = _w.copy(UP).applyQuaternion(_qb);
    _q.setFromUnitVectors(cur, want).multiply(_qb); // new world rotation
    bone.parent!.getWorldQuaternion(_qp).invert();
    bone.quaternion.copy(_qp.multiply(_q));
    bone.updateMatrixWorld(true);
  }

  private aimDir(bone: THREE.Bone, dirWorld: THREE.Vector3): void {
    const head = bone.getWorldPosition(new THREE.Vector3());
    this.aim(bone, head.add(dirWorld));
  }

  /** Two-bone IK in world space: knee/elbow position for root→target with a bend hint. */
  private ik(root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, hint: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const d = _x.subVectors(target, root);
    let dist = d.length();
    dist = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4);
    d.normalize();
    const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const side = hint.clone().addScaledVector(d, -hint.dot(d)).normalize();
    return out.copy(root).addScaledVector(d, a).addScaledVector(side, h);
  }

  pose(p: ModelPose): void {
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    const B = this.bones;
    const body = this.body;
    // Place the hips at the target (wrapper keeps the rest offset).
    this.wrapper.position.copy(p.hip).sub(this.hipsRest);
    body.updateMatrixWorld(true);
    const toW = (v: THREE.Vector3) => body.localToWorld(v);
    const dirW = (v: THREE.Vector3) => v.transformDirection(body.matrixWorld);

    // Spine: lean forward along hip → chest.
    const spineDir = dirW(new THREE.Vector3().subVectors(p.chest, p.hip).normalize());
    for (const k of ['defhips', 'defspine001', 'defspine002', 'defspine003']) this.aimDir(B[k], spineDir);
    const neckDir = dirW(new THREE.Vector3(0, Math.cos(p.fwdLean * 0.45), Math.sin(p.fwdLean * 0.45)));
    this.aimDir(B.defneck, neckDir);
    this.aimDir(B.defhead, dirW(new THREE.Vector3(0, Math.cos(p.fwdLean * 0.2 - 0.1), Math.sin(p.fwdLean * 0.2 - 0.1))));

    // Legs: ankles locked into the bindings on each ski.
    const knee = new THREE.Vector3();
    const root = new THREE.Vector3();
    for (let i = 0; i < 2; i += 1) {
      const side = i === 0 ? 'l' : 'r';
      const ski = i === 0 ? p.skiL : p.skiR;
      const ankle = toW(new THREE.Vector3(ski.position.x, ski.position.y + 0.05 + this.L.ankle * 0.9, -0.05));
      B[`defthigh${side}`].getWorldPosition(root);
      const hint = dirW(new THREE.Vector3(0, 0.15, 1));
      this.ik(root, ankle, this.L.thigh, this.L.shin, hint, knee);
      this.aim(B[`defthigh${side}`], knee);
      this.aim(B[`defshin${side}`], ankle);
      // Foot follows the ski (with its edge/grab tilt).
      const fwd = new THREE.Vector3(0, -0.35, 1).applyEuler(ski.rotation).normalize();
      this.aimDir(B[`deffoot${side}`], dirW(fwd));
    }

    // Arms: reach for the hand targets the rig computed (balance, tuck, grabs, flail).
    const elbow = new THREE.Vector3();
    for (let i = 0; i < 2; i += 1) {
      const side = i === 0 ? 'l' : 'r';
      const s = i === 0 ? 1 : -1;
      B[`defupperarm${side}`].getWorldPosition(root);
      const target = toW(this.handTargets[i].clone());
      const hint = dirW(new THREE.Vector3(s * 0.7, -0.4, -0.6));
      this.ik(root, target, this.L.upper, this.L.fore, hint, elbow);
      this.aim(B[`defupperarm${side}`], elbow);
      this.aim(B[`defforearm${side}`], target);
      // Wrist roughly continues the forearm, slightly cocked.
      const fd = new THREE.Vector3().subVectors(target, elbow).normalize();
      this.aimDir(B[`defhand${side}`], fd.lerp(dirW(new THREE.Vector3(0, -1, 0.3).normalize()), 0.35).normalize());
      body.worldToLocal(B[`defhand${side}`].getWorldPosition(this.handPos[i]));
    }
  }
}
