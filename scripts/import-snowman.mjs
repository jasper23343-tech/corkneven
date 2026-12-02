// Imports a downloaded snowman model as the game's Snowman body.
//
//   node scripts/import-snowman.mjs <path to scene.gltf or model.glb> [rotateY radians] [--keep-skis] [--hide-poles]
//
// Made for "Snowman on Skis" by marsmicro (Sketchfab, CC BY 4.0, see CREDITS.md):
// download it from Sketchfab (glTF or GLB), unzip, and point this script at the file.
// The original goes to assets-src/, a cleaned GLB to public/models/snowman.glb, and
// public/models/extra.json tells the game to use it. Re-run to replace it; delete
// the "snowman" entry in extra.json to go back to the built-in snowman.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld } from '@gltf-transform/functions';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, extname } from 'node:path';

const args = process.argv.slice(2);
const src = args.find((a) => !a.startsWith('--') && !/^-?[\d.]+$/.test(a));
const rotateY = Number(args.find((a) => /^-?[\d.]+$/.test(a)) ?? 0);
if (!src || !existsSync(src)) {
  console.error('Usage: node scripts/import-snowman.mjs <scene.gltf | model.glb> [rotateY] [--keep-skis] [--hide-poles]');
  process.exit(1);
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
for (const a of doc.getRoot().listAnimations()) a.dispose();
await doc.transform(dedup(), weld(), prune());

mkdirSync('assets-src', { recursive: true });
if (extname(src).toLowerCase() === '.glb') copyFileSync(src, `assets-src/marsmicro-snowman-on-skis.glb`);
else await io.write('assets-src/marsmicro-snowman-on-skis.glb', await io.read(src));
await io.write('public/models/snowman.glb', doc);

let faces = 0;
for (const m of doc.getRoot().listMeshes())
  for (const p of m.listPrimitives()) faces += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;

writeFileSync(
  'public/models/extra.json',
  JSON.stringify({ snowman: { file: 'snowman.glb', rotateY, hideSkis: !args.includes('--keep-skis'), hidePoles: args.includes('--hide-poles') } }, null, 2) + '\n',
);
console.log(`Imported ${basename(src)} → public/models/snowman.glb (${Math.round(faces).toLocaleString()} triangles).`);
console.log('If it faces the wrong way, re-run with a rotation, e.g. 3.1416. Credit is already in CREDITS.md.');
