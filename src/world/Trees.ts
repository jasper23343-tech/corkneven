import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom } from '../utils/random';
import { smoothstep } from './noise';
import type { TreeKind } from './parks';

/**
 * Low-poly procedural tree species, all about 4.5 m tall at scale 1 with flat-shaded
 * vertex colours. The snowy pine is the downloaded model when it loaded (see CREDITS.md).
 */

const SNOW = new THREE.Color('#eef4fb');
const _c = new THREE.Color();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _n = new THREE.Vector3();

type FacePaint = (cy: number, ny: number, face: number) => THREE.Color;

/** Colour each triangle by its centroid height and normal (geometry must be non-indexed). */
function paintFaces(geo: THREE.BufferGeometry, fn: FacePaint): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let f = 0; f < pos.count / 3; f += 1) {
    const i = f * 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    _a.fromBufferAttribute(pos, i + 1).sub(_b.fromBufferAttribute(pos, i));
    _n.fromBufferAttribute(pos, i + 2).sub(_b);
    _n.crossVectors(_a, _n).normalize();
    const c = fn(cy, _n.y, f);
    for (let k = 0; k < 3; k += 1) colors.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function finish(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (g.attributes.uv) g.deleteAttribute('uv');
    return g;
  }));
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

function trunk(r0: number, r1: number, h: number, segs: number, color: string): THREE.BufferGeometry {
  const t = new THREE.CylinderGeometry(r1, r0, h, segs, 1, true);
  t.translate(0, h / 2, 0);
  const col = new THREE.Color(color);
  return paintFaces(t, () => col);
}

type ConiferStyle = {
  tiers: number;
  r: number;
  h: number;
  shrink: number;
  step: number;
  segs: number;
  base: number;
  greens: [string, string];
  snowFrom: number;
  snowAmt: number;
  trunk: string;
};

function conifer(st: ConiferStyle, rng: () => number): THREE.BufferGeometry {
  const parts = [trunk(0.16, 0.1, st.base + 0.4, 5, st.trunk)];
  let y = st.base;
  let r = st.r * (0.92 + rng() * 0.16);
  for (let i = 0; i < st.tiers; i += 1) {
    const hgt = st.h * (1 - i * 0.06);
    const cone = new THREE.ConeGeometry(r, hgt, st.segs, 1);
    cone.rotateY(rng() * Math.PI);
    cone.translate(0, y + hgt / 2, 0);
    const y0 = y;
    const green = new THREE.Color(st.greens[i % 2]);
    parts.push(paintFaces(cone, (cy, _ny, f) => {
      const ly = (cy - y0) / hgt;
      const k = smoothstep(st.snowFrom, st.snowFrom + 0.35, ly) * st.snowAmt + (hash(f + i * 17) < 0.18 ? 0.25 : 0);
      return _c.copy(green).lerp(SNOW, Math.min(1, k));
    }));
    y += hgt * st.step;
    r *= st.shrink;
  }
  return finish(parts);
}

/** Tall, narrow, dark and heavily loaded with snow. */
function fir(rng: () => number): THREE.BufferGeometry {
  return conifer({ tiers: 6, r: 1.25, h: 1.25, shrink: 0.8, step: 0.5, segs: 6, base: 0.7, greens: ['#163a35', '#1b453e'], snowFrom: 0.2, snowAmt: 0.95, trunk: '#3f2d24' }, rng);
}

/** Golden larch: warm amber needles with a light dusting. */
function larch(rng: () => number): THREE.BufferGeometry {
  return conifer({ tiers: 5, r: 1.55, h: 1.35, shrink: 0.74, step: 0.55, segs: 7, base: 0.9, greens: ['#c9852a', '#dba23c'], snowFrom: 0.55, snowAmt: 0.6, trunk: '#5a3a26' }, rng);
}

/** Fallback for the downloaded pine. */
function pineFallback(rng: () => number): THREE.BufferGeometry {
  return conifer({ tiers: 4, r: 1.6, h: 1.7, shrink: 0.74, step: 0.55, segs: 7, base: 0.9, greens: ['#1f4a3a', '#24533f'], snowFrom: 0.35, snowAmt: 0.85, trunk: '#4b3428' }, rng);
}

/** Birch: white bark with dark marks, bare frosted crown. */
function birch(rng: () => number): THREE.BufferGeometry {
  const bark = new THREE.Color('#ece8e0');
  const mark = new THREE.Color('#2c2a28');
  const t = new THREE.CylinderGeometry(0.08, 0.14, 4.2, 6, 6, true);
  t.translate(0, 2.1, 0);
  const parts = [paintFaces(t, (cy, _ny, f) => (hash(Math.floor(cy * 3.2) * 7.3 + (f % 6)) < 0.22 ? mark : bark))];
  // Crown: slim clusters of late golden leaves with snow settled on top.
  const leafA = new THREE.Color('#e9b847');
  const leafB = new THREE.Color('#d99a2b');
  const frost = new THREE.Color('#f7f9fc');
  const blobs = 6;
  for (let i = 0; i < blobs; i += 1) {
    const a = (i / blobs) * Math.PI * 2 + rng() * 0.6;
    const rad = 0.42 + rng() * 0.22;
    const g = new THREE.IcosahedronGeometry(rad, 0);
    g.scale(0.85, 1.7, 0.85);
    const off = i === 0 ? 0 : 0.42 + rng() * 0.15;
    g.translate(Math.cos(a) * off, 2.6 + (i / blobs) * 1.5 + rng() * 0.3 + (i === 0 ? 1.3 : 0), Math.sin(a) * off);
    const leaf = i % 2 ? leafA : leafB;
    parts.push(paintFaces(g, (_cy, ny, f) => (ny > 0.55 || (ny > 0.2 && hash(f + i * 31) < 0.5) ? frost : leaf)));
  }
  return finish(parts);
}

/** Dead snag: bare grey trunk and a few angled limbs with snow on top. */
function snag(rng: () => number): THREE.BufferGeometry {
  const wood = new THREE.Color('#6d645b');
  const paintWood = (_cy: number, ny: number) => (ny > 0.55 ? SNOW : wood);
  const t = new THREE.CylinderGeometry(0.05, 0.2, 4.6, 6, 3, true);
  t.translate(0, 2.3, 0);
  const parts = [paintFaces(t, paintWood)];
  const limbs = 5 + Math.floor(rng() * 3);
  for (let i = 0; i < limbs; i += 1) {
    const len = 0.7 + rng() * 1.0;
    const b = new THREE.CylinderGeometry(0.02, 0.06, len, 4);
    b.translate(0, len / 2, 0);
    b.rotateZ(-(0.7 + rng() * 0.5));
    b.rotateY(rng() * Math.PI * 2);
    b.translate(0, 1.4 + (i / limbs) * 2.8, 0);
    parts.push(paintFaces(b, paintWood));
  }
  return finish(parts);
}

/** Rime-covered "snow ghost": a lumpy white column with a few needles peeking through. */
function ghost(rng: () => number): THREE.BufferGeometry {
  const shade = new THREE.Color('#c6d4e6');
  const needle = new THREE.Color('#2b4a3f');
  const parts: THREE.BufferGeometry[] = [];
  const blobs: Array<[number, number]> = [[1.1, 1.0], [0.95, 2.0], [0.8, 2.9], [0.6, 3.7], [0.38, 4.35]];
  blobs.forEach(([r, y], i) => {
    const g = new THREE.IcosahedronGeometry(r, i < 2 ? 1 : 0);
    const p = g.attributes.position;
    for (let v = 0; v < p.count; v += 1) {
      const k = 0.85 + hash(p.getX(v) * 13.1 + p.getY(v) * 7.7 + p.getZ(v) * 3.3 + i) * 0.3;
      p.setXYZ(v, p.getX(v) * k, p.getY(v) * k * 0.9, p.getZ(v) * k);
    }
    g.translate((rng() - 0.5) * 0.25, y, (rng() - 0.5) * 0.25);
    parts.push(paintFaces(g, (_cy, ny, f) => {
      if (hash(f * 3.7 + i * 11) < 0.07 && ny < 0.3) return needle;
      return ny < -0.15 ? shade : SNOW;
    }));
  });
  return finish(parts);
}

const BUILDERS: Record<Exclude<TreeKind, 'pine'>, (rng: () => number) => THREE.BufferGeometry> = { fir, larch, birch, snag, ghost };

/**
 * Far version of each species (trees well off the run): same silhouette and colours in
 * 30-60 triangles, so a full forest stays inside the triangle budget.
 */
function farTree(kind: TreeKind, rng: () => number): THREE.BufferGeometry {
  switch (kind) {
    case 'pine':
      return conifer({ tiers: 3, r: 1.6, h: 1.9, shrink: 0.7, step: 0.62, segs: 5, base: 0.9, greens: ['#1f4a3a', '#24533f'], snowFrom: 0.35, snowAmt: 0.85, trunk: '#4b3428' }, rng);
    case 'fir':
      return conifer({ tiers: 3, r: 1.2, h: 2.0, shrink: 0.72, step: 0.62, segs: 5, base: 0.7, greens: ['#163a35', '#1b453e'], snowFrom: 0.2, snowAmt: 0.95, trunk: '#3f2d24' }, rng);
    case 'larch':
      return conifer({ tiers: 3, r: 1.5, h: 1.9, shrink: 0.68, step: 0.62, segs: 5, base: 0.9, greens: ['#c9852a', '#dba23c'], snowFrom: 0.55, snowAmt: 0.6, trunk: '#5a3a26' }, rng);
    case 'birch': {
      const t = trunk(0.14, 0.08, 4.2, 4, '#ece8e0');
      const leaf = new THREE.Color('#e2ad3e');
      const parts = [t];
      for (let i = 0; i < 2; i += 1) {
        const g = new THREE.IcosahedronGeometry(0.75, 0);
        g.scale(0.9, 1.6, 0.9);
        g.translate(i ? 0.35 : -0.2, 3.1 + i * 0.9, 0);
        parts.push(paintFaces(g, (_cy, ny) => (ny > 0.45 ? SNOW : leaf)));
      }
      return finish(parts);
    }
    case 'snag': {
      const wood = new THREE.Color('#6d645b');
      const parts = [paintFaces(trunk(0.2, 0.05, 4.6, 4, '#6d645b'), () => wood)];
      for (let i = 0; i < 3; i += 1) {
        const b = new THREE.CylinderGeometry(0.03, 0.07, 1.2, 3, 1, true);
        b.translate(0, 0.6, 0);
        b.rotateZ(-0.9);
        b.rotateY(i * 2.1 + rng());
        b.translate(0, 2 + i * 0.9, 0);
        parts.push(paintFaces(b, (_cy, ny) => (ny > 0.55 ? SNOW : wood)));
      }
      return finish(parts);
    }
    case 'ghost': {
      const shade = new THREE.Color('#c6d4e6');
      const parts: THREE.BufferGeometry[] = [];
      ([[1.1, 1.0], [0.85, 2.3], [0.5, 3.6]] as Array<[number, number]>).forEach(([r, y]) => {
        const g = new THREE.IcosahedronGeometry(r, 0);
        g.scale(1, 0.95, 1);
        g.translate(0, y, 0);
        parts.push(paintFaces(g, (_cy, ny) => (ny < -0.15 ? shade : SNOW)));
      });
      return finish(parts);
    }
  }
}

/** Geometry for one species. `pine` is the downloaded model when available; `far` is the cheap LOD. */
export function treeGeometry(kind: TreeKind, pine: THREE.BufferGeometry | null, seed: number, far = false): THREE.BufferGeometry {
  const rng = createSeededRandom(seed);
  if (far) return farTree(kind, rng);
  if (kind === 'pine') return pine ?? pineFallback(rng);
  return BUILDERS[kind](rng);
}

/** Weighted species picker for a park's mix. */
export function speciesPicker(mix: Array<[TreeKind, number]>): (r: number) => number {
  const total = mix.reduce((s, [, w]) => s + w, 0);
  return (r: number) => {
    let acc = 0;
    for (let i = 0; i < mix.length; i += 1) {
      acc += mix[i][1] / total;
      if (r < acc) return i;
    }
    return mix.length - 1;
  };
}

/** Typical scale per species, so birches stay slender and ghosts squat. */
export const SPECIES_SCALE: Record<TreeKind, number> = { pine: 1, fir: 1.08, larch: 1, birch: 0.95, snag: 1, ghost: 0.95 };
