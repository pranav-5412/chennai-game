// Imported vehicles: Sketchfab glTF downloads (assets-source/vehicles/<dir>/scene.gltf) -> public/models/vehicles/<out>.glb.
// Usage: npm run vehicles      (ONLY=scooter npm run vehicles for one)
// Drops helper nodes (display stands), welds, simplifies past MAX_TRIS, textures to WebP at TEXTURE_SIZE,
// Meshopt compression. src/vehicles/imported.ts turns each file into a game vehicle at load.
// Then run npm run ktx2: it turns the WebP textures written here into KTX2 (less video memory).
// Adding one: unzip the Sketchfab glTF download into assets-source/vehicles/<dir>/, add a row below,
// run the script, then add a Source in imported.ts (body node name, size, front) and a row in CREDITS.md.
// Many materials: bake them to one atlas first with scripts/blender/bake_atlas.py. Wheels baked into the body:
// cut them out with scripts/blender/split_wheels.py (after the bake), and point src at the last output.
import { existsSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const VEHICLES = [
  // Chennai green-and-yellow auto (bhagathartworks): traffic autos. Its metalness map is 255 everywhere
  // (it renders as bare metal, near black): metal: 0 turns that off and keeps the roughness.
  // Blender's export turns its material to BLEND (the texture has an alpha channel): opaque: true puts back the original OPAQUE.
  // keepNamed: the join step leaves named meshes (the wheels) as their own meshes so they can spin.
  // split.glb = scene.gltf with the wheels cut into wheel_f / wheel_l / wheel_r by scripts/blender/split_wheels.py.
  { dir: 'sf-auto', src: 'split.glb', out: 'auto', maxTris: 9000, texture: 1024, metal: 0, opaque: true, keepNamed: true },
  // Indian coach (Parth): 50k tris / 78 materials baked to 14k tris + one 2048 atlas by scripts/blender/bake_atlas.py,
  // then wheels cut out by split_wheels.py (split.glb).
  { dir: 'sf-bus', src: 'split.glb', out: 'bus', maxTris: 15000, texture: 1024, keepNamed: true },
  // Old geared scooter (Nadia Ribitis): traffic scooters. 'Socle' is its display stand.
  { dir: 'sf-scooter', out: 'scooter', maxTris: 4000, texture: 1024, drop: /^Socle$/ },
];
const SRC = 'assets-source/vehicles';
const OUT = 'public/models/vehicles';

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;

const trisOf = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
  .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);

for (const v of VEHICLES) {
  if (only && !only.test(v.out)) continue;
  const src = `${SRC}/${v.dir}/${v.src ?? 'scene.gltf'}`;
  if (!existsSync(src)) { console.warn(`[vehicles] missing ${src}`); continue; }
  const doc = await io.read(src);
  if (v.drop) {
    for (const p of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
      if (v.drop.test(p.getMaterial()?.getName() ?? '')) p.dispose();
    }
  }
  if (v.metal !== undefined) for (const m of doc.getRoot().listMaterials()) m.setMetallicFactor(v.metal);
  if (v.opaque) for (const m of doc.getRoot().listMaterials()) m.setAlphaMode('OPAQUE');
  const before = trisOf(doc);
  await doc.transform(
    prune(),
    dedup(),
    flatten(),
    join({ keepNamed: !!v.keepNamed }),
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, v.maxTris / before), error: 0.002 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [v.texture, v.texture] }),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  const out = `${OUT}/${v.out}.glb`;
  await io.write(out, doc);
  console.log(`[vehicles] ${v.out}: ${Math.round(before)} -> ${Math.round(trisOf(doc))} tris -> ${out}`);
}
