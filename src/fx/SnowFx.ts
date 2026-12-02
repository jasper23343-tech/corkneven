import * as THREE from 'three';

/** Pooled snow spray particles (one draw call, soft round sprites). */
export class SnowSpray {
  readonly points: THREE.Points;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private cursor = 0;
  private readonly geo: THREE.BufferGeometry;
  private readonly rng: () => number;

  constructor(max: number, tint: string, rng: () => number) {
    this.max = max;
    this.rng = rng;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(tint) },
        uScale: { value: 600 },
      },
      vertexShader: `
        attribute float aSize; attribute float aAlpha; varying float vAlpha; uniform float uScale;
        void main(){
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uColor; varying float vAlpha;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float d = dot(c, c);
          float a = smoothstep(0.25, 0.0, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor * (0.86 + 0.2 * (0.5 - c.y)), a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  setPixelScale(heightPx: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = heightPx * 0.9;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, spread: number, size: number, life: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const r = this.rng;
    this.pos[i * 3] = x + (r() - 0.5) * 0.2;
    this.pos[i * 3 + 1] = y + r() * 0.1;
    this.pos[i * 3 + 2] = z + (r() - 0.5) * 0.2;
    this.vel[i * 3] = vx + (r() - 0.5) * spread;
    this.vel[i * 3 + 1] = vy + r() * spread * 0.6;
    this.vel[i * 3 + 2] = vz + (r() - 0.5) * spread;
    this.maxLife[i] = life * (0.6 + r() * 0.6);
    this.life[i] = this.maxLife[i];
    this.size[i] = size * (0.6 + r() * 0.8);
  }

  burst(at: THREE.Vector3, vel: THREE.Vector3, count: number, power: number): void {
    for (let k = 0; k < count; k += 1) {
      const a = this.rng() * Math.PI * 2;
      this.emit(at.x, at.y + 0.05, at.z, vel.x * 0.35 + Math.cos(a) * power, power * 0.8, vel.z * 0.35 + Math.sin(a) * power, power * 0.8, 0.2, 1.1);
    }
  }

  update(dt: number): void {
    const drag = Math.exp(-2.2 * dt);
    for (let i = 0; i < this.max; i += 1) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const j = i * 3;
      this.vel[j] *= drag;
      this.vel[j + 1] = this.vel[j + 1] * drag - 6.5 * dt;
      this.vel[j + 2] *= drag;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, t * 2.2) * 0.85;
      this.size[i] *= 1 + dt * 0.9; // puffs expand
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.alpha.fill(0);
  }
}

/** Two ring-buffer ribbons carved into the snow behind the skis. */
export class SkiTrails {
  readonly mesh: THREE.Mesh;
  private readonly n: number;
  private readonly positions: Float32Array;
  private readonly fade: Float32Array;
  private readonly heads = [0, 0];
  private readonly last: THREE.Vector3[] = [new THREE.Vector3(1e9, 0, 0), new THREE.Vector3(1e9, 0, 0)];
  private readonly broken = [true, true];
  private readonly geo: THREE.BufferGeometry;

  constructor(pointsPerSki: number, color: string) {
    this.n = pointsPerSki;
    const total = pointsPerSki * 2; // two skis
    this.positions = new Float32Array(total * 2 * 3);
    this.fade = new Float32Array(total * 2);
    const index: number[] = [];
    for (let s = 0; s < 2; s += 1) {
      for (let i = 0; i < pointsPerSki; i += 1) {
        const a = (s * pointsPerSki + i) * 2;
        const b = (s * pointsPerSki + ((i + 1) % pointsPerSki)) * 2;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aFade', new THREE.BufferAttribute(this.fade, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(index);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: { uColor: { value: new THREE.Color(color) } },
      vertexShader: `attribute float aFade; varying float vFade; void main(){ vFade = aFade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor; varying float vFade; void main(){ if (vFade < 0.01) discard; gl_FragColor = vec4(uColor, vFade * 0.3);
        #include <colorspace_fragment>
      }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Lay a trail point for ski `s` (0/1) at the contact, `side` = lateral unit vector. */
  add(s: 0 | 1, contact: THREE.Vector3, side: THREE.Vector3, width: number, onSnow: boolean): void {
    if (!onSnow) {
      this.broken[s] = true;
      return;
    }
    if (!this.broken[s] && this.last[s].distanceToSquared(contact) < 0.25) return;
    const i = this.heads[s];
    this.heads[s] = (i + 1) % this.n;
    const v = (s * this.n + i) * 2;
    this.positions.set([contact.x - side.x * width, contact.y + 0.025, contact.z - side.z * width], v * 3);
    this.positions.set([contact.x + side.x * width, contact.y + 0.025, contact.z + side.z * width], (v + 1) * 3);
    // A new segment after a gap starts invisible so we don't bridge the air.
    const f = this.broken[s] ? 0 : 1;
    this.fade[v] = f;
    this.fade[v + 1] = f;
    // The oldest point is the ring seam: hide it.
    const o = (s * this.n + this.heads[s]) * 2;
    this.fade[o] = 0;
    this.fade[o + 1] = 0;
    this.broken[s] = false;
    this.last[s].copy(contact);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aFade as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.fade.fill(0);
    this.broken[0] = this.broken[1] = true;
    (this.geo.attributes.aFade as THREE.BufferAttribute).needsUpdate = true;
  }
}
