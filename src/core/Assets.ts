import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SnowmanModelInfo } from '../player/SnowmanBody';

/**
 * Third-party models (see CREDITS.md). Everything has a procedural fallback, so
 * the game still runs if a file fails to load.
 */
export type GameAssets = {
  /** Rigged rider (Quaternius, CC). */
  skier: THREE.Group | null;
  /** Snowy conifer merged into one vertex-coloured geometry, base at y=0, ~4.5 m tall (Chris Lee, CC BY). */
  pine: THREE.BufferGeometry | null;
  /** Optional imported snowman (scripts/import-snowman.mjs); the built-in one is used otherwise. */
  snowman: SnowmanModelInfo | null;
};

const base = import.meta.env.BASE_URL;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
}

/** Bake each mesh's material colour into vertex colours and merge into one geometry. */
function mergeColored(root: THREE.Object3D, height: number): THREE.BufferGeometry | null {
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const src = o.geometry as THREE.BufferGeometry;
    const groups = src.groups.length ? src.groups : [{ start: 0, count: src.index ? src.index.count : src.attributes.position.count, materialIndex: 0 }];
    for (const g of groups) {
      const mat = mats[g.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      let geo = src.index ? src.toNonIndexed() : src.clone();
      if (src.groups.length) {
        const start = g.start;
        const count = g.count;
        const sub = new THREE.BufferGeometry();
        for (const name of ['position', 'normal'] as const) {
          const a = geo.attributes[name] as THREE.BufferAttribute | undefined;
          if (a) sub.setAttribute(name, new THREE.BufferAttribute(a.array.slice(start * 3, (start + count) * 3), 3));
        }
        geo = sub;
      }
      for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
      geo.applyMatrix4(o.matrixWorld);
      const n = geo.attributes.position.count;
      const col = new Float32Array(n * 3);
      const c = mat?.color ?? new THREE.Color(1, 1, 1);
      for (let i = 0; i < n; i += 1) col.set([c.r, c.g, c.b], i * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      if (!geo.attributes.normal) geo.computeVertexNormals();
      parts.push(geo);
    }
  });
  if (!parts.length) return null;
  const merged = mergeGeometries(parts);
  if (!merged) return null;
  merged.computeBoundingBox();
  const bb = merged.boundingBox!;
  const cx = (bb.min.x + bb.max.x) / 2;
  const cz = (bb.min.z + bb.max.z) / 2;
  merged.translate(-cx, -bb.min.y, -cz);
  const s = height / Math.max(1e-3, bb.max.y - bb.min.y);
  merged.scale(s, s, s);
  merged.computeBoundingSphere();
  return merged;
}

export async function loadAssets(onProgress?: (fraction: number) => void): Promise<GameAssets> {
  const loader = new GLTFLoader();
  const files = ['skier.glb', 'pine.glb'];
  const loaded: Record<string, number> = {};
  const total: Record<string, number> = { 'skier.glb': 1_800_000, 'pine.glb': 20_000 };
  const report = () => {
    const sum = (o: Record<string, number>) => files.reduce((a, f) => a + (o[f] ?? 0), 0);
    onProgress?.(Math.min(1, sum(loaded) / Math.max(1, sum(total))));
  };
  const load = (file: string) =>
    withTimeout(
      loader.loadAsync(`${base}models/${file}`, (e) => {
        if (e.lengthComputable) total[file] = e.total;
        loaded[file] = e.loaded;
        report();
      }),
      20_000,
    ).finally(() => {
      loaded[file] = total[file];
      report();
    });
  const [skier, pine] = await Promise.allSettled([load('skier.glb'), load('pine.glb')]);
  const out: GameAssets = { skier: null, pine: null, snowman: null };
  if (skier.status === 'fulfilled') out.skier = skier.value.scene;
  else console.warn('Rider model unavailable, using the procedural rider.', skier.reason);
  if (pine.status === 'fulfilled') out.pine = mergeColored(pine.value.scene, 4.5);
  else console.warn('Tree model unavailable, using procedural trees.', pine.reason);
  // Optional extras are listed in models/extra.json so missing files never 404.
  try {
    const res = await fetch(`${base}models/extra.json`);
    if (res.ok) {
      const extra = (await res.json()) as { snowman?: { file: string; rotateY?: number; hideSkis?: boolean; hidePoles?: boolean } };
      if (extra.snowman?.file) {
        const g = await withTimeout(loader.loadAsync(`${base}models/${extra.snowman.file}`), 20_000);
        out.snowman = { scene: g.scene, rotateY: extra.snowman.rotateY ?? 0, hideSkis: !!extra.snowman.hideSkis, hidePoles: !!extra.snowman.hidePoles };
      }
    }
  } catch (err) {
    console.warn('Imported snowman unavailable, using the built-in one.', err);
  }
  return out;
}
