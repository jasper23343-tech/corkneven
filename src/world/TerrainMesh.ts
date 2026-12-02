import * as THREE from 'three';
import { smoothstep } from './noise';
import type { Terrain } from './Terrain';

export type TerrainQuality = 'low' | 'high';

type TerrainChunk = { hi: THREE.Mesh; lo: THREE.Mesh; center: THREE.Vector3; radius: number };

/** Swap chunk LODs by distance from the camera along the fall line. */
export function updateTerrainLod(group: THREE.Group, camera: THREE.Vector3, hiDistance: number): void {
  const chunks = group.userData.chunks as TerrainChunk[] | undefined;
  if (!chunks) return;
  for (const c of chunks) {
    // Chunks are long in x; use z-distance to the chunk's span.
    const dz = Math.max(0, Math.abs(camera.z - c.center.z) - 22);
    const near = dz < hiDistance;
    c.hi.visible = near;
    c.lo.visible = !near;
  }
}

/**
 * Builds chunked terrain meshes from the analytic Terrain oracle. Columns are
 * dense inside the park corridor and widen geometrically off-piste; rows are
 * dense along the park and coarse above/below it.
 */
export function buildTerrainMeshes(terrain: Terrain, material: THREE.Material, quality: TerrainQuality): THREE.Group {
  const group = new THREE.Group();
  group.name = 'terrain';

  const fine = quality === 'high' ? 0.6 : 0.9;
  // Lateral offsets relative to the corridor centre.
  const cols: number[] = [];
  const inner = 46;
  // Fine columns where features live, medium across the rest of the corridor.
  const lane = 18;
  const medium = fine * 1.7;
  for (let x = -inner; x < -lane; x += medium) cols.push(x);
  for (let x = -lane; x <= lane + 1e-6; x += fine) cols.push(x);
  for (let x = inner; x > lane + 1e-6; x -= medium) cols.push(x);
  cols.sort((a, b) => a - b);
  let step = fine;
  let x = inner;
  const outerCols: number[] = [];
  while (x < 900) {
    step = Math.min(step * 1.16, 40);
    x += step;
    outerCols.push(x);
  }
  const allCols = [...outerCols.map((v) => -v).reverse(), ...cols, ...outerCols];

  // Rows along z.
  const rows: number[] = [];
  const zTop = terrain.startZ - 380;
  const zParkStart = terrain.startZ - 40;
  const zParkEnd = terrain.finishZ + 60;
  const zBottom = terrain.finishZ + 520;
  for (let z = zTop; z < zParkStart; z += 6) rows.push(z);
  for (let z = zParkStart; z < zParkEnd; z += fine) rows.push(z);
  for (let z = zParkEnd; z <= zBottom; z += 6) rows.push(z);

  const chunkRows = quality === 'high' ? 60 : 45;
  const chunks: TerrainChunk[] = [];
  group.userData.chunks = chunks;
  const n = new THREE.Vector3();
  const snow = new THREE.Color();
  const rock = new THREE.Color('#5f6674');
  const rockDark = new THREE.Color('#3e4452');
  const tmp = new THREE.Color();
  const tint = new THREE.Color(terrain.park.palette.snowTint);

  for (let r0 = 0; r0 < rows.length - 1; r0 += chunkRows) {
    const r1 = Math.min(rows.length - 1, r0 + chunkRows);
    const nr = r1 - r0 + 1;
    const nc = allCols.length;
    const positions = new Float32Array(nr * nc * 3);
    const normals = new Float32Array(nr * nc * 3);
    const colors = new Float32Array(nr * nc * 3);
    const groom = new Float32Array(nr * nc);
    let p = 0;
    for (let ri = 0; ri < nr; ri += 1) {
      const z = rows[r0 + ri];
      const cx = terrain.centerX(z);
      for (let ci = 0; ci < nc; ci += 1) {
        const off = allCols[ci];
        const wx = cx + off;
        const near = Math.abs(off) < 60 && z > zParkStart - 10 && z < zParkEnd + 10;
        const y = near ? terrain.height(wx, z) : terrain.baseHeight(wx, z);
        if (near) terrain.normal(wx, z, n);
        else terrain.baseNormal(wx, z, n);
        positions[p * 3] = wx;
        positions[p * 3 + 1] = y;
        positions[p * 3 + 2] = z;
        normals[p * 3] = n.x;
        normals[p * 3 + 1] = n.y;
        normals[p * 3 + 2] = n.z;
        // Steep faces expose rock; wind-scoured ridges are slightly grey.
        const steep = smoothstep(0.66, 0.5, n.y);
        const scour = 0.08 * terrain.noise.fbm(wx / 30, z / 30, 2);
        snow.copy(tint).multiplyScalar(1 - Math.max(0, scour));
        tmp.copy(rock).lerp(rockDark, 0.5 + 0.5 * terrain.noise.noise(wx / 9, z / 9));
        snow.lerp(tmp, steep);
        colors[p * 3] = snow.r;
        colors[p * 3 + 1] = snow.g;
        colors[p * 3 + 2] = snow.b;
        groom[p] = 1 - smoothstep(18, 26, Math.abs(off));
        p += 1;
      }
    }
    const gridIndex = (rowSel: number[], colSel: number[]): THREE.BufferAttribute => {
      const idx: number[] = [];
      for (let i = 0; i < rowSel.length - 1; i += 1) {
        for (let j = 0; j < colSel.length - 1; j += 1) {
          const a = rowSel[i] * nc + colSel[j];
          const b = rowSel[i] * nc + colSel[j + 1];
          const c = rowSel[i + 1] * nc + colSel[j];
          const d = rowSel[i + 1] * nc + colSel[j + 1];
          idx.push(a, c, b, b, c, d);
        }
      }
      return nr * nc > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1);
    };
    const allRows = Array.from({ length: nr }, (_, i) => i);
    const allColIdx = Array.from({ length: nc }, (_, i) => i);
    // Low LOD: every 4th row, every 4th corridor column and every 2nd off-piste column.
    const loRows = allRows.filter((i) => i % 4 === 0 || i === nr - 1);
    const loCols = allColIdx.filter((i) => (Math.abs(allCols[i]) > inner + 0.01 ? i % 2 === 0 : i % 4 === 0) || i === 0 || i === nc - 1);
    const attrs = {
      position: new THREE.BufferAttribute(positions, 3),
      normal: new THREE.BufferAttribute(normals, 3),
      color: new THREE.BufferAttribute(colors, 3),
      aGroom: new THREE.BufferAttribute(groom, 1),
    };
    const makeGeo = (index: THREE.BufferAttribute) => {
      const geo = new THREE.BufferGeometry();
      for (const [k, v] of Object.entries(attrs)) geo.setAttribute(k, v);
      geo.setIndex(index);
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      return geo;
    };
    const hi = new THREE.Mesh(makeGeo(gridIndex(allRows, allColIdx)), material);
    const lo = new THREE.Mesh(makeGeo(gridIndex(loRows, loCols)), material);
    hi.receiveShadow = lo.receiveShadow = true;
    hi.name = `terrain-chunk-${r0}`;
    lo.name = `terrain-chunk-${r0}-lo`;
    lo.visible = false;
    group.add(hi, lo);
    chunks.push({ hi, lo, center: hi.geometry.boundingSphere!.center.clone(), radius: hi.geometry.boundingSphere!.radius });
  }
  return group;
}

/** Snow material: vertex-coloured standard material with sparkle glints and corduroy grooming. */
export function createSnowMaterial(shadowTint: string): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
  });
  const tint = new THREE.Color(shadowTint);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShadowTint = { value: tint };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGroom;\nvarying float vGroom;\nvarying vec3 vWorldPos;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvGroom = aGroom;\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vGroom;
varying vec3 vWorldPos;
uniform vec3 uShadowTint;
float cnHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float cnH2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cnNoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cnH2(i), cnH2(i + vec2(1.0, 0.0)), f.x), mix(cnH2(i + vec2(0.0, 1.0)), cnH2(i + vec2(1.0, 1.0)), f.x), f.y); }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec2 wp = vWorldPos.xz;
  float e = 0.35;
  float h0 = cnNoise(wp * 0.9) * 0.6 + cnNoise(wp * 3.1) * 0.25 + cnNoise(wp * 0.22) * 1.2;
  float hx = cnNoise((wp + vec2(e, 0.0)) * 0.9) * 0.6 + cnNoise((wp + vec2(e, 0.0)) * 3.1) * 0.25 + cnNoise((wp + vec2(e, 0.0)) * 0.22) * 1.2;
  float hz = cnNoise((wp + vec2(0.0, e)) * 0.9) * 0.6 + cnNoise((wp + vec2(0.0, e)) * 3.1) * 0.25 + cnNoise((wp + vec2(0.0, e)) * 0.22) * 1.2;
  float fade = 1.0 - smoothstep(25.0, 90.0, length(cameraPosition - vWorldPos));
  vec3 bumpW = vec3(-(hx - h0) / e, 0.0, -(hz - h0) / e) * 0.12 * fade;
  normal = normalize(normal + (viewMatrix * vec4(bumpW, 0.0)).xyz);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float cord = 0.5 + 0.5 * sin(vWorldPos.x * 7.0 + sin(vWorldPos.z * 0.05) * 2.0);
diffuseColor.rgb *= 1.0 - vGroom * 0.035 * cord;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 viewDir = normalize(cameraPosition - vWorldPos);
float lum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
// cool tint in shade, sparkle in light
outgoingLight = mix(outgoingLight * mix(vec3(1.0), uShadowTint * 1.25, 0.35), outgoingLight, smoothstep(0.25, 0.9, lum));
float dist = length(cameraPosition - vWorldPos);
// Sky sheen at grazing angles: snow reflects a cool sky tone, more so in the distance.
float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
outgoingLight += mix(vec3(1.0), uShadowTint * 1.3, 0.45) * fres * 0.14;
vec3 gp = vWorldPos * 70.0 + viewDir * 3.0;
vec3 cell = floor(gp);
float r = length(fract(gp) - 0.5);
float glint = step(0.9975, cnHash(cell)) * smoothstep(0.35, 0.1, r) * smoothstep(0.45, 0.95, lum);
outgoingLight += vec3(glint * 2.2 * smoothstep(1.5, 4.0, dist) * (1.0 - smoothstep(10.0, 40.0, dist)));
#include <opaque_fragment>`,
      );
  };
  return mat;
}
