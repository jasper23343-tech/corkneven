import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';
import { Noise2D } from './noise';
import type { ParkPalette } from './parks';
import { SPECIES_SCALE, speciesPicker, treeGeometry } from './Trees';
import type { Terrain } from './Terrain';

const DEG = Math.PI / 180;

export type SceneryQuality = 'low' | 'high';

/** Gradient sky dome with sun disc and soft horizon haze. */
export function createSky(palette: ParkPalette, sunDir: THREE.Vector3): THREE.Mesh {
  const geo = new THREE.SphereGeometry(2400, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(palette.skyTop) },
      uHorizon: { value: new THREE.Color(palette.skyHorizon) },
      uSun: { value: new THREE.Color(palette.sunColor) },
      uSunDir: { value: sunDir.clone().normalize() },
      uNight: { value: palette.floodLights ? 1 : 0 },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
    fragmentShader: `
      uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSun; uniform vec3 uSunDir; uniform float uNight;
      varying vec3 vDir;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir);
        float t = smoothstep(-0.05, 0.55, d.y);
        vec3 col = mix(uHorizon, uTop, pow(t, 0.8));
        float s = max(dot(d, uSunDir), 0.0);
        col += uSun * (pow(s, 900.0) * 6.0 + pow(s, 12.0) * 0.35 + pow(s, 3.0) * 0.12) * (1.0 - uNight * 0.6);
        // stars at night
        vec3 sp = floor(d * 420.0);
        col += uNight * step(0.9985, h(sp)) * smoothstep(0.1, 0.5, d.y) * 0.9;
        // Soft drifting cloud bank above the horizon, lit from the sun side.
        if (d.y > 0.0) {
          vec2 cp = d.xz / (d.y + 0.15) * 1.4;
          float cl = smoothstep(0.52, 0.86, fbm(cp + vec2(3.0, 11.0)));
          cl *= smoothstep(0.0, 0.1, d.y) * (1.0 - smoothstep(0.35, 0.8, d.y));
          vec3 cc = mix(uHorizon, vec3(1.0), 0.65) * (0.82 + 0.18 * fbm(cp * 2.0)) + uSun * pow(s, 4.0) * 0.35;
          col = mix(col, cc * (1.0 - uNight * 0.8), cl * 0.8);
        }
        col = mix(col, uHorizon * 0.9, smoothstep(0.08, -0.1, d.y));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky';
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

export function sunDirection(palette: ParkPalette): THREE.Vector3 {
  const el = palette.sunElevationDeg * DEG;
  const az = palette.sunAzimuthDeg * DEG;
  // Azimuth 0 = sun downhill (+z), positive toward +x.
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
}

export function createForest(terrain: Terrain, quality: SceneryQuality, pine: THREE.BufferGeometry | null = null): THREE.Group {
  const group = new THREE.Group();
  group.name = 'forest';
  const rng = createSeededRandom(terrain.park.seed * 7 + 1);
  const noise = new Noise2D(terrain.park.seed + 99);
  // The park's species mix (the pine is the downloaded model, see CREDITS.md).
  const mix = terrain.park.trees;
  const variants = mix.map(([kind], i) => treeGeometry(kind, pine, terrain.park.seed * 31 + i));
  const farVariants = mix.map(([kind], i) => treeGeometry(kind, pine, terrain.park.seed * 31 + i, true));
  const pick = speciesPicker(mix);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const target = quality === 'high' ? 1500 : 760;
  // Bucket by species, band and near/far: near trees (full detail, cast shadows) in 200 m bands,
  // far trees (cheap LOD) in 400 m bands so frustum + shadow culling still work per chunk.
  const buckets = new Map<string, { variant: number; near: boolean; list: THREE.Matrix4[] }>();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  let tries = 0;
  let placed = 0;
  const zMin = terrain.startZ - 260;
  const zMax = terrain.finishZ + 380;
  while (placed < target && tries < target * 12) {
    tries += 1;
    const z = zMin + rng() * (zMax - zMin);
    const side = rng() < 0.5 ? -1 : 1;
    const off = 27 + Math.pow(rng(), 1.6) * 330;
    const x = terrain.centerX(z) + side * off;
    // Clustered stands with glades.
    if (noise.fbm(x / 60, z / 60, 2) < -0.12) continue;
    const y = terrain.baseHeight(x, z);
    terrain.baseNormal(x, z, n);
    if (n.y < 0.8) continue;
    if (Math.abs(z - terrain.startZ) < 30 && off < 45) continue;
    const variant = pick(rng());
    const scale = (1.2 + rng() * 1.7 + (off > 80 ? 0.9 : 0)) * SPECIES_SCALE[mix[variant][0]];
    p.set(x, y - 0.2, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
    s.set(scale * (0.85 + rng() * 0.3), scale * (0.9 + rng() * 0.4), scale * (0.85 + rng() * 0.3));
    m.compose(p, q, s);
    const near = off < 60;
    const key = `${variant}:${Math.floor((z - zMin) / (near ? 200 : 400))}:${near ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) {
      b = { variant, near, list: [] };
      buckets.set(key, b);
    }
    b.list.push(m.clone());
    placed += 1;
  }
  for (const b of buckets.values()) {
    const inst = new THREE.InstancedMesh((b.near ? variants : farVariants)[b.variant], mat, b.list.length);
    b.list.forEach((mat4, j) => inst.setMatrixAt(j, mat4));
    inst.castShadow = b.near;
    inst.receiveShadow = false;
    inst.computeBoundingSphere();
    group.add(inst);
  }
  return group;
}

/** Trees and rocks standing in the run (see Terrain.obstacles); they cast shadows. */
export function createObstacles(terrain: Terrain, pine: THREE.BufferGeometry | null): THREE.Group {
  const group = new THREE.Group();
  group.name = 'obstacles';
  const rng = createSeededRandom(terrain.park.seed * 3 + 11);
  const mix = terrain.park.trees;
  const treeGeos = mix.map(([kind], i) => treeGeometry(kind, pine, terrain.park.seed * 31 + i));
  const pick = speciesPicker(mix);
  // Snow-capped rock: jittered icosahedron, white where the face points up.
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i += 1) {
    const k = 0.78 + rng() * 0.4;
    rp.setXYZ(i, rp.getX(i) * k * 1.15, Math.max(-0.3, rp.getY(i) * k * 0.75), rp.getZ(i) * k);
  }
  rockGeo.computeVertexNormals();
  const rc = new Float32Array(rp.count * 3);
  const nrm = rockGeo.attributes.normal;
  const stone = new THREE.Color('#5d6470');
  const snow = new THREE.Color('#eef3fa');
  for (let i = 0; i < rp.count; i += 1) {
    const c = nrm.getY(i) > 0.55 ? snow : stone;
    rc.set([c.r, c.g, c.b], i * 3);
  }
  rockGeo.setAttribute('color', new THREE.BufferAttribute(rc, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const trees = terrain.obstacles.filter((o) => o.kind === 'tree');
  const rocks = terrain.obstacles.filter((o) => o.kind === 'rock');
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const build = (geo: THREE.BufferGeometry, list: typeof trees, sizeOf: (o: (typeof trees)[number]) => THREE.Vector3, sink: number) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((o, j) => {
      q.setFromAxisAngle(up, o.rot);
      m.compose(new THREE.Vector3(o.x, o.y - sink, o.z), q, sizeOf(o));
      inst.setMatrixAt(j, m);
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  };
  const bySpecies = treeGeos.map(() => [] as typeof trees);
  for (const o of trees) bySpecies[pick(rng())].push(o);
  bySpecies.forEach((list, i) => build(treeGeos[i], list, (o) => new THREE.Vector3(o.scale, o.scale, o.scale), 0.15));
  build(rockGeo, rocks, (o) => new THREE.Vector3(o.r * 0.95, o.h * 0.9, o.r * 0.95), 0.25);
  return group;
}

/** Rails, boxes, lip lines, gates, fences, lights. */
export function createParkProps(terrain: Terrain, nightLights: boolean): { group: THREE.Group; lights: THREE.Object3D[] } {
  const group = new THREE.Group();
  group.name = 'park-props';
  const lights: THREE.Object3D[] = [];
  const railMat = new THREE.MeshStandardMaterial({ color: '#d7dde6', metalness: 0.85, roughness: 0.25 });
  const postMat = new THREE.MeshStandardMaterial({ color: '#30343d', metalness: 0.5, roughness: 0.5 });
  const boxTop = new THREE.MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.35 });
  const boxSide = new THREE.MeshStandardMaterial({ color: '#1f7bd8', roughness: 0.6 });
  const dye = new THREE.MeshBasicMaterial({ color: '#2a6cff', transparent: true, opacity: 0.75, depthWrite: false });
  const flagMat = new THREE.MeshStandardMaterial({ color: '#ff5a3c', roughness: 0.7, side: THREE.DoubleSide });
  const flagMat2 = new THREE.MeshStandardMaterial({ color: '#ffc845', roughness: 0.7, side: THREE.DoubleSide });

  // Rails & boxes.
  for (const rail of terrain.rails) {
    const pts = rail.points;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = a.distanceTo(b);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const dir = b.clone().sub(a).normalize();
      if (rail.def.kind === 'box') {
        const top = new THREE.Mesh(new THREE.BoxGeometry(rail.halfWidth * 2, 0.05, len), boxTop);
        top.position.copy(mid).add(new THREE.Vector3(0, -0.025, 0));
        top.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
        top.castShadow = true;
        top.receiveShadow = true;
        const side = new THREE.Mesh(new THREE.BoxGeometry(rail.halfWidth * 2 - 0.04, 1.2, len), boxSide);
        side.position.copy(mid).add(new THREE.Vector3(0, -0.65, 0));
        side.quaternion.copy(top.quaternion);
        side.castShadow = true;
        group.add(top, side);
      } else {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 12), railMat);
        tube.position.copy(mid);
        tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        tube.castShadow = true;
        group.add(tube);
      }
    }
    if (rail.def.kind !== 'box') {
      const first = pts[0];
      const last = pts[pts.length - 1];
      const total = first.distanceTo(last);
      const posts = Math.max(2, Math.round(total / 3.5));
      for (let i = 0; i <= posts; i += 1) {
        const t = i / posts;
        const z = first.z + (last.z - first.z) * t;
        // Find rail y at z by walking the polyline.
        let y = first.y;
        for (let s = 0; s < pts.length - 1; s += 1) {
          if (z >= pts[s].z && z <= pts[s + 1].z) {
            const u = (z - pts[s].z) / (pts[s + 1].z - pts[s].z);
            y = pts[s].y + (pts[s + 1].y - pts[s].y) * u;
          }
        }
        const ground = terrain.height(rail.baseCx, z) - 0.3;
        const h = y - ground;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, h, 8), postMat);
        post.position.set(rail.baseCx, ground + h / 2, z);
        post.castShadow = true;
        group.add(post);
      }
    }
  }

  // Lip dye lines and side markers on kickers.
  for (const k of terrain.kickers) {
    const lipZ = k.z0 + k.rampLen - 0.15;
    const w = k.halfWidth * 2 - 0.6;
    const segs = 24;
    const geo = new THREE.PlaneGeometry(w, 0.25, segs, 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const x = k.cx + pos.getX(i);
      const z = lipZ + pos.getZ(i);
      pos.setXYZ(i, x, terrain.height(x, z) + 0.03, z);
    }
    const line = new THREE.Mesh(geo, dye);
    line.renderOrder = 1;
    group.add(line);
    // Knuckle line for the landing.
    const kg = new THREE.PlaneGeometry(w, 0.2, segs, 1);
    kg.rotateX(-Math.PI / 2);
    const kp = kg.attributes.position;
    for (let i = 0; i < kp.count; i += 1) {
      const x = k.cx + kp.getX(i);
      const z = k.deckEnd + 1.2 + kp.getZ(i);
      kp.setXYZ(i, x, terrain.height(x, z) + 0.03, z);
    }
    const knuckle = new THREE.Mesh(kg, dye);
    knuckle.renderOrder = 1;
    group.add(knuckle);
    // Marker flags on each side of the lip.
    for (const s of [-1, 1]) {
      const x = k.cx + s * (k.halfWidth + 0.8);
      const z = k.z0 + k.rampLen;
      group.add(makeFlagPole(x, terrain.height(x, z), z, s > 0 ? flagMat : flagMat2));
    }
  }

  // Start gate and finish arch.
  group.add(makeArch(terrain, terrain.startZ + 4, '#1c2230', '#ffc845'));
  group.add(makeArch(terrain, terrain.finishZ, '#ff5a3c', '#ffffff'));

  // Fence lines along the corridor edges (sparse posts + netting).
  const fenceMat = new THREE.MeshStandardMaterial({ color: '#ff7a2f', roughness: 0.8, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  for (const s of [-1, 1]) {
    const pts: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    let n = 0;
    for (let z = terrain.startZ - 10; z < terrain.finishZ + 30; z += 4) {
      const x = terrain.centerX(z) + s * 25.5;
      const y = terrain.height(x, z);
      pts.push(x, y + 0.15, z, x, y + 1.05, z);
      uvs.push(z / 4, 0, z / 4, 1);
      if (n > 0) {
        const a = (n - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      n += 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const fence = new THREE.Mesh(geo, fenceMat);
    group.add(fence);
  }

  // Flood light towers (night park).
  if (nightLights) {
    const lampMat = new THREE.MeshStandardMaterial({ color: '#fffbe8', emissive: '#fff3c4', emissiveIntensity: 3 });
    for (let z = terrain.startZ + 40; z < terrain.finishZ; z += 105) {
      for (const s of [-1, 1]) {
        const x = terrain.centerX(z) + s * 30;
        const y = terrain.height(x, z);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 14, 8), postMat);
        pole.position.set(x, y + 7, z);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 0.4), lampMat);
        lamp.position.set(x - s * 0.4, y + 14, z);
        group.add(pole, lamp);
        const spot = new THREE.SpotLight('#fff1d0', 900, 120, 0.85, 0.6, 1.5);
        spot.position.set(x, y + 14, z);
        spot.target.position.set(terrain.centerX(z + 30), terrain.height(terrain.centerX(z + 30), z + 30), z + 30);
        group.add(spot, spot.target);
        lights.push(spot);
      }
    }
  }
  return { group, lights };
}

function makeFlagPole(x: number, y: number, z: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.8, 6), new THREE.MeshStandardMaterial({ color: '#222' }));
  pole.position.y = 0.9;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.4), mat);
  flag.position.set(0.3, 1.55, 0);
  g.add(pole, flag);
  g.position.set(x, y, z);
  return g;
}

function makeArch(terrain: Terrain, z: number, color: string, accent: string): THREE.Group {
  const g = new THREE.Group();
  const cx = terrain.centerX(z);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5 });
  const width = 14;
  for (const s of [-1, 1]) {
    const x = cx + s * width * 0.5;
    const y = terrain.height(x, z);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 5, 0.6), mat);
    leg.position.set(x, y + 2.5, z);
    leg.castShadow = true;
    g.add(leg);
  }
  const yTop = terrain.height(cx, z) + 5.2;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 1.1, 0.5), mat);
  beam.position.set(cx, yTop, z);
  beam.castShadow = true;
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(width + 0.62, 0.18, 0.52), accentMat);
  stripe.position.set(cx, yTop - 0.3, z);
  g.add(beam, stripe);
  return g;
}

/** Distant peaks ring for the horizon. */
export function createFarRange(terrain: Terrain, color: string): THREE.Mesh {
  const noise = new Noise2D(terrain.park.seed + 5);
  const seg = 160;
  const geo = new THREE.CylinderGeometry(1700, 1700, 1, seg, 6, true);
  const pos = geo.attributes.position;
  const center = new THREE.Vector3(0, terrain.height(0, terrain.finishZ * 0.5) - 140, terrain.finishZ * 0.5);
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const yN = pos.getY(i) + 0.5; // 0..1
    const ang = Math.atan2(z, x);
    const ridge = 160 + 260 * noise.ridged(Math.cos(ang) * 3 + 10, Math.sin(ang) * 3 + 10, 5);
    pos.setXYZ(i, x * (1 - yN * 0.12), yN * ridge, z * (1 - yN * 0.12));
  }
  geo.translate(center.x, center.y, center.z);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.BackSide, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'far-range';
  return mesh;
}
