import * as THREE from 'three';
import type { Outfit } from './SkierRig';

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/** Imported snowman model settings (written by scripts/import-snowman.mjs). */
export type SnowmanModelInfo = { scene: THREE.Object3D; rotateY: number; hideSkis: boolean; hidePoles: boolean };

/**
 * A snowman on skis. Purely visual: the physics body and hitbox are the same as
 * the human rider's. Built from primitives, or wraps an imported model when one
 * has been added (see scripts/import-snowman.mjs and CREDITS.md).
 */
export class SnowmanBody {
  /** Child of the rig body; origin at the feet, +z = ski tips. */
  readonly group = new THREE.Group();
  readonly hideSkis: boolean;
  readonly hidePoles: boolean;
  private readonly lean = new THREE.Group();
  private readonly arms: THREE.Mesh[] = [];
  private readonly scarfMat = new THREE.MeshStandardMaterial({ color: '#ff5a3c', roughness: 0.8 });
  private readonly hatMat = new THREE.MeshStandardMaterial({ color: '#22304d', roughness: 0.75 });
  private readonly bandMat = new THREE.MeshStandardMaterial({ color: '#ffc845', roughness: 0.6 });
  private readonly lensMat = new THREE.MeshStandardMaterial({ color: '#ff9b3d', roughness: 0.15, metalness: 0.6 });

  constructor(parent: THREE.Object3D, imported: SnowmanModelInfo | null) {
    parent.add(this.group);
    this.group.add(this.lean);
    this.hideSkis = imported?.hideSkis ?? false;
    this.hidePoles = imported?.hidePoles ?? false;
    if (imported) this.useImported(imported);
    else this.build(parent);
  }

  private build(parent: THREE.Object3D): void {
    const snow = new THREE.MeshStandardMaterial({ color: '#f3f6fb', roughness: 0.88 });
    const coal = new THREE.MeshStandardMaterial({ color: '#16181d', roughness: 0.6 });
    const carrot = new THREE.MeshStandardMaterial({ color: '#f07a1e', roughness: 0.6 });
    const wood = new THREE.MeshStandardMaterial({ color: '#5a3a22', roughness: 0.9 });
    const add = (mesh: THREE.Mesh, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      this.lean.add(mesh);
      return mesh;
    };
    add(new THREE.Mesh(new THREE.SphereGeometry(0.34, 22, 16), snow), 0, 0.36, 0);
    add(new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 14), snow), 0, 0.84, 0.02);
    add(new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 14), snow), 0, 1.22, 0.03);
    // Face.
    for (const s of [-1, 1]) add(new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), coal), s * 0.065, 1.27, 0.2);
    const nose = add(new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.2, 10), carrot), 0, 1.22, 0.3);
    nose.rotation.x = Math.PI / 2;
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 4 - 0.5) * 1.3;
      add(new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 5), coal), Math.sin(a) * 0.1, 1.15 - Math.cos(a) * 0.03 + 0.03, 0.185);
    }
    for (let i = 0; i < 3; i += 1) add(new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), coal), 0, 0.96 - i * 0.11, 0.27 - i * 0.012);
    // Scarf with a hanging tail.
    const scarf = add(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.05, 8, 22), this.scarfMat), 0, 1.06, 0.02);
    scarf.rotation.x = Math.PI / 2;
    const tail = add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.26, 0.04), this.scarfMat), 0.1, 0.95, 0.2);
    tail.rotation.set(0.25, 0, 0.15);
    // Beanie, band and pompom; goggles pushed up on the hat.
    const hat = add(new THREE.Mesh(new THREE.SphereGeometry(0.195, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), this.hatMat), 0, 1.27, 0.03);
    hat.scale.y = 1.15;
    const band = add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 20, 1, true), this.bandMat), 0, 1.3, 0.03);
    band.castShadow = false;
    add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), this.bandMat), 0, 1.5, 0.03);
    const goggles = add(new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.07, 20, 1, true, -1.0, 2.0), this.lensMat), 0, 1.36, 0.03);
    goggles.castShadow = false;
    // Stick arms (placed every frame between shoulder and hand).
    const stick = new THREE.CylinderGeometry(0.5, 0.5, 1, 6);
    for (let i = 0; i < 2; i += 1) {
      const arm = new THREE.Mesh(stick, wood);
      arm.castShadow = true;
      parent.add(arm);
      this.arms.push(arm);
      const twig = new THREE.Mesh(stick, wood);
      twig.scale.set(0.5, 0.28, 0.5);
      twig.position.set(0, 0.25, 0);
      twig.rotation.z = (i === 0 ? 1 : -1) * 0.7;
      arm.add(twig);
    }
  }

  private useImported(info: SnowmanModelInfo): void {
    const model = info.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const s = 1.75 / Math.max(0.01, size.y);
    model.scale.setScalar(s);
    model.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s);
    const pivot = new THREE.Group();
    pivot.rotation.y = info.rotateY;
    pivot.add(model);
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.frustumCulled = false;
      }
    });
    this.lean.add(pivot);
  }

  setVisible(v: boolean): void {
    this.group.visible = v;
    for (const a of this.arms) a.visible = v;
  }

  setOutfit(o: Outfit): void {
    this.scarfMat.color.set(o.jacket);
    this.hatMat.color.set(o.helmet);
    this.bandMat.color.set(o.accent);
    this.lensMat.color.set(o.lens);
  }

  /** Lean, squash and lift with the rider; stick arms reach for the hands. */
  pose(p: { crouch: number; fwdLean: number; skiLift: number; hands: THREE.Vector3[] }): void {
    this.group.position.set(0, p.skiLift, -0.02);
    this.lean.rotation.x = p.fwdLean * 0.4;
    const squash = 1 - Math.min(0.9, p.crouch) * 0.2;
    this.lean.scale.set(1 + (1 - squash) * 0.35, squash, 1 + (1 - squash) * 0.35);
    if (!this.arms.length) return;
    this.group.updateMatrix();
    this.lean.updateMatrix();
    for (let i = 0; i < 2; i += 1) {
      const s = i === 0 ? 1 : -1;
      const shoulder = _v.set(s * 0.22, 0.88, 0.02).applyMatrix4(this.lean.matrix).applyMatrix4(this.group.matrix);
      const hand = p.hands[i];
      _d.subVectors(hand, shoulder);
      const len = _d.length();
      const arm = this.arms[i];
      arm.position.copy(shoulder).addScaledVector(_d, 0.5);
      if (len > 1e-5) arm.quaternion.setFromUnitVectors(Y, _d.divideScalar(len));
      arm.scale.set(0.03, len, 0.03);
    }
  }
}
