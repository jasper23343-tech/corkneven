// Prepares downloaded third-party models (assets-src/) for the web build (public/models/).
// Strips unused animations and data. See CREDITS.md for sources and licenses.
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup, weld } from '@gltf-transform/functions';
const io = new NodeIO();
async function run(src, dst, keepAnims = []) {
  const doc = await io.read(src);
  for (const a of doc.getRoot().listAnimations()) if (!keepAnims.some((k) => a.getName().includes(k))) a.dispose();
  await doc.transform(dedup(), weld(), prune());
  await io.write(dst, doc);
  console.log(dst);
}
await run('assets-src/quaternius-base-character.glb', 'public/models/skier.glb');
await run('assets-src/chrislee-pine-snow.glb', 'public/models/pine.glb');
