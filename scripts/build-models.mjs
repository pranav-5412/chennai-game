// Character asset pipeline: assets-source/ -> public/models/.   Run: npm run models
//
// 1. Mixamo FBX -> GLB with Blender (scripts/blender/mixamo_to_glb.py): bone prefix strip, root motion removal.
// 2. gltf-transform: simplify heavy meshes, fix materials, merge draw calls, 1K WebP textures, Meshopt compression.
// 3. Prints a size/triangle report. Edit HERO / NPCS below to add characters.
// 4. Then run npm run ktx2: WebP textures -> KTX2 (the police body npc-mx08 stays WebP).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsSpecular } from '@gltf-transform/extensions';
import { dedup, joinPrimitives, meshopt, palette, prune, resample, simplify, simplifyPrimitive, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const SRC = 'assets-source';
const TMP = 'assets-source/build';
const OUT = 'public/models';
const HERO_MAX_TRIS = 22000; // the head is kept at full detail (make_hero_mpfb.py reduces the rest)
const HERO_SKIN_ROUGHNESS = 0.55;
const HERO_FACE_ROUGHNESS = 0.72; // the stubble face: a 0.55 sheen put a bright streak down the moustache
const NPC_MAX_TRIS = 8000;
const TEXTURE_SIZE = 2048; // hero: the one character always close to the camera
/** ONLY=regex: build just the outputs whose name matches (e.g. ONLY=^npc-mx to redo the Mixamo NPCs). */
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const want = (name) => !ONLY || ONLY.test(name);

const WIN_BLENDER = 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe';
const BLENDER = process.env.BLENDER ?? (existsSync(WIN_BLENDER) ? WIN_BLENDER : 'blender');

/**
 * Mixamo hero: skinned mesh + one GLB per clip (assets-source/mixamo/<name>.fbx).
 * inPlace strips horizontal root motion; capLift stops the hips rising (for jumps).
 */
const HERO = {
  /**
   * The hero's body: Dharmendran, built by scripts/blender/make_hero_mpfb.py with MPFB2 (MakeHuman,
   * CC0 assets; see CREDITS.md) on its Mixamo rig, then fitted onto this Mixamo skeleton (src) by
   * fit_to_hero_rig.py, so it plays the clips below. Rebuild the FBX first:
   *   blender -b --python scripts/blender/make_hero_mpfb.py -- assets-source/mpfb/dharmendran
   */
  body: { fbx: 'mpfb/dharmendran/hero.fbx', textures: 'mpfb/dharmendran/textures', drop: 'teeth|cornea', noAim: '(Left|Right)Foot', halfAim: '(Spine[12]?|Neck)' },
  src: 'mixamo/hero.fbx',
  clips: [
    // in place: its root motion made the hero drift. upright: Mixamo's idle holds the hands in front of
    // the hips; scripts/blender/upright_clip.py pulls the arms back under the shoulders.
    { name: 'idle', inPlace: true, upright: true },
    { name: 'idle_stick', inPlace: true }, // Standing Idle: ready stance while holding the lathi
    { name: 'walk', inPlace: true },
    { name: 'run', inPlace: true },
    { name: 'jump', inPlace: true, capLift: true },
    { name: 'talk', inPlace: true },
    { name: 'yell', inPlace: true },
    // Keep root motion: these move the body onto / off the auto seat.
    { name: 'sit_down', inPlace: false },
    { name: 'stand_up', inPlace: false },
    { name: 'drive', inPlace: false },
    // Melee (Mixamo): all played in place; the kick's forward lunge is done by the capsule.
    { name: 'swing', inPlace: true },
    { name: 'punch', inPlace: true },
    { name: 'combo', inPlace: true },
    { name: 'kick', inPlace: true },
    { name: 'block', inPlace: true },
    { name: 'death', inPlace: true }, // Falling Back Death: shot / fainted
    { name: 'kneel', inPlace: true }, // Kneel: arrested
    { name: 'kneel_idle', inPlace: true }, // Kneeling Idle: hands-on-knees while arrested
    { name: 'hit_react', inPlace: true }, // Hit Reaction: punched / shot
    { name: 'sit_idle', inPlace: true }, // Sitting: seated idle (hotel stool)
    { name: 'pistol_run', inPlace: true }, // Pistol Run: police chasing with the gun out
    { name: 'hit_react2', inPlace: true }, // Hit Reaction (second take): police staggering from a blow
    { name: 'push', inPlace: true }, // Pushing: pushing uncle's auto when the tank is empty
    { name: 'hook', inPlace: true }, // Hook Punch: second punch in a chain
    { name: 'sit_talk', inPlace: true }, // Sitting Talking: seated people chatting (NPCs too)
    { name: 'fall', inPlace: true, capLift: true }, // Jumping Down: only its landing (from FALL_LAND_AT) is used, after a long fall
    // Opening cutscene (src/cutscene/opening.ts).
    { name: 'sit_cough', inPlace: true }, // Sitting Disapproval: tired old chithappa on the auto's bench
    { name: 'sad', inPlace: true }, // Sad Idle: the hero alone with the auto
    { name: 'point', inPlace: true }, // Pointing: Kandasamy setting his terms (NPCs share hero clips)
    // exit_car.fbx (Mixamo "Exiting Car") is in assets-source but unused: it's a 5.8 s car-door
    // swing; getting out of the auto mirrors getting in with stand_up instead.
  ],
};

/**
 * Background NPCs (Quaternius, CC0). `rig` groups models that share a skeleton:
 * only the first model of each rig keeps the animation clips; the game shares them.
 */
const NPCS = [
];
/** Mixamo characters used as NPCs (assets-source/mixamo-npcs/<name>.fbx -> npc-<name>.glb). */
const MIXAMO_NPCS = ['mx08', 'mx09', 'mx10']; // police body + tracksuit joggers (the rest of the crowd is SKETCHFAB_NPCS)
const NPC_TEXTURE_SIZE = 1024;
/**
 * Sketchfab people (Nodeaxis Interactive's Indian series, CC-BY; CREDITS.md): assets-source/sketchfab/<dir>/source/*.fbx
 * + textures/. Fitted onto the hero's Mixamo skeleton (fit_to_hero_rig.py), textures packed into one atlas
 * (atlasMaterials), merged: 1 draw call each. Output npc-sf-<dir>.glb.
 */
const SKETCHFAB_NPCS = [
  'indian-man-in-tshirt', 'indian-man-in-casuals', 'indian-man-in-pattern-shirt', 'indian-overweight-man-striped-shirt', 'indian-man-in-suit',
  'modern-indian-woman', 'modern-indian-woman-2', 'indian-office-woman', 'indian-teenager-woman-in-hoodie',
];
// source name -> game name
const NPC_CLIPS = { Idle: 'idle', Idle_Neutral: 'idle2', Walk: 'walk', Run: 'run', Wave: 'wave', HitRecieve: 'hit', Idle_Gun_Pointing: 'aim', Idle_Gun_Shoot: 'shoot', Death: 'fall' };

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
mkdirSync(TMP, { recursive: true });
mkdirSync(OUT, { recursive: true });

const report = [];
const kb = (bytes) => `${(bytes / 1024).toFixed(0)} KB`;

function stats(doc) {
  let tris = 0;
  let prims = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      prims++;
      tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
    }
  }
  return { tris, prims };
}

/**
 * One draw call per material for a skinned character. gltf-transform's join() skips skinned
 * nodes, so: move every skinned primitive into ONE mesh (safe: glTF ignores a skinned node's own
 * transform, and there is a single shared skin), then join primitives that share a material.
 */
function mergeSkinnedMeshes(doc) {
  const nodes = doc.getRoot().listNodes().filter((n) => n.getMesh() && n.getSkin());
  if (new Set(nodes.map((n) => n.getSkin())).size !== 1) throw new Error('expected exactly one skin');
  const [first, ...rest] = nodes;
  const mesh = first.getMesh();
  for (const node of rest) {
    for (const prim of node.getMesh().listPrimitives()) mesh.addPrimitive(prim);
    node.getMesh().dispose();
    node.dispose();
  }
  const byMaterial = Map.groupBy(mesh.listPrimitives(), (p) => p.getMaterial());
  for (const prims of byMaterial.values()) {
    if (prims.length < 2) continue;
    mesh.addPrimitive(joinPrimitives(prims));
    for (const p of prims) p.dispose();
  }
}

/**
 * Every material's colour texture packed into ONE atlas (SIZE px) and every primitive pointed at a single
 * material, so mergeSkinnedMeshes leaves one primitive: a person = 1 draw call. Slot size per material
 * by how much it shows (face biggest); UVs are squeezed into the slot (2 px inset against bleeding).
 * Materials with transparency make the atlas material alpha-tested and double-sided (hair cards).
 */
const ATLAS_SLOTS = [[/head/i, 512], [/hair/i, 512], [/top|shirt|dress|hoodie/i, 512], [/eye/i, 64], [/shoe/i, 128]];
/** Triangle budget per part (by material name) for an NPC: the face keeps its shape, the rest gives way. */
const PART_TRIS = [[/head/i, 2600], [/hair/i, 1400], [/top|shirt|dress|hoodie/i, 1000], [/bottom|pant|skirt/i, 800], [/body/i, 600], [/shoe/i, 300], [/eye/i, 60]];
function simplifyParts(doc) {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const name = prim.getMaterial()?.getName() ?? '';
      const target = (PART_TRIS.find(([re]) => re.test(name)) ?? [null, 500])[1];
      const tris = (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount()) / 3;
      if (tris > target) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: target / tris, error: 0.05 });
    }
  }
}
async function atlasMaterials(doc, SIZE = 1024) {
  const mats = doc.getRoot().listMaterials().filter((m) => m.getBaseColorTexture());
  const free = [{ x: 0, y: 0, s: SIZE }];
  const take = (want) => {
    free.sort((a, b) => a.s - b.s);
    let i = free.findIndex((f) => f.s >= want);
    if (i < 0) throw new Error('atlas full');
    let slot = free.splice(i, 1)[0];
    while (slot.s > want) {
      const h = slot.s / 2;
      free.push({ x: slot.x + h, y: slot.y, s: h }, { x: slot.x, y: slot.y + h, s: h }, { x: slot.x + h, y: slot.y + h, s: h });
      slot = { x: slot.x, y: slot.y, s: h };
    }
    return slot;
  };
  const want = (m) => (ATLAS_SLOTS.find(([re]) => re.test(m.getName())) ?? [null, 256])[1];
  const placed = new Map();
  for (const m of [...mats].sort((a, b) => want(b) - want(a))) placed.set(m, take(want(m)));
  const comps = [];
  let alpha = false;
  for (const [m, slot] of placed) {
    const img = m.getBaseColorTexture().getImage();
    comps.push({ input: await sharp(img).resize(slot.s, slot.s, { fit: 'fill' }).ensureAlpha().png().toBuffer(), left: slot.x, top: slot.y });
    if (m.getAlphaMode() !== 'OPAQUE') alpha = true;
  }
  const atlas = await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).composite(comps).png().toBuffer();
  const tex = doc.createTexture('atlas').setImage(new Uint8Array(atlas)).setMimeType('image/png');
  const mat = doc.createMaterial('atlas').setBaseColorTexture(tex).setMetallicFactor(0).setRoughnessFactor(0.8);
  if (alpha) mat.setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true);
  const done = new Set();
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const slot = placed.get(prim.getMaterial());
      const uv = prim.getAttribute('TEXCOORD_0');
      if (!slot || !uv) {
        prim.dispose(); // untextured bits (none expected after the drops)
        continue;
      }
      if (!done.has(uv)) {
        done.add(uv);
        const a = uv.getArray().slice();
        let out = 0;
        for (let i = 0; i < a.length; i++) {
          const v = a[i];
          if (v < -0.001 || v > 1.001) out++;
          const o = i % 2 ? slot.y : slot.x;
          a[i] = (o + 2 + Math.min(1, Math.max(0, v)) * (slot.s - 4)) / SIZE;
        }
        if (out) console.warn(`[models] ${prim.getMaterial().getName()}: ${out} UVs outside 0..1 clamped`);
        uv.setArray(a);
      }
      prim.setMaterial(mat);
    }
  }
  for (const m of mats) m.dispose();
}

/** Remove vertex colours that are pure white (no visual effect, but they block primitive joining). */
function dropWhiteVertexColors(doc) {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const color = prim.getAttribute('COLOR_0');
      if (!color) continue;
      const max = color.getNormalized() ? { 5121: 255, 5123: 65535 }[color.getComponentType()] : 1;
      if (color.getArray().every((v) => v === max)) prim.setAttribute('COLOR_0', null);
    }
  }
}

/**
 * Keep only bone rotations + Hips translation. Other translation/scale tracks bake in the
 * proportions of whichever body the clip was exported with; dropping them lets any Mixamo
 * clip drive any Mixamo character, and makes files smaller.
 */
function rotationsOnly(doc) {
  for (const anim of doc.getRoot().listAnimations()) {
    for (const ch of anim.listChannels()) {
      const keep = ch.getTargetPath() === 'rotation' || (ch.getTargetPath() === 'translation' && ch.getTargetNode()?.getName() === 'Hips');
      if (!keep) {
        ch.getSampler()?.dispose();
        ch.dispose();
      }
    }
  }
}

/**
 * Jump: the physics capsule already rises, so the hips must not ALSO rise above standing
 * height (crouches below it stay). Vertical axis = the dominant component of the Hips rest offset.
 */
function capHipLift(doc) {
  for (const anim of doc.getRoot().listAnimations()) {
    for (const ch of anim.listChannels()) {
      const node = ch.getTargetNode();
      if (node?.getName() !== 'Hips' || ch.getTargetPath() !== 'translation') continue;
      const rest = node.getTranslation();
      const up = rest.reduce((best, x, i) => (Math.abs(x) > Math.abs(rest[best]) ? i : best), 0);
      const sign = Math.sign(rest[up]);
      const output = ch.getSampler().getOutput();
      const values = output.getArray().slice();
      const standing = values[up] * sign; // first frame = standing pose
      for (let i = up; i < values.length; i += 3) values[i] = Math.min(values[i] * sign, standing) * sign;
      output.setArray(values);
    }
  }
}

/** Dispose an animation AND its samplers; otherwise prune() keeps all their keyframe data. */
function dropAnimation(anim) {
  for (const s of anim.listSamplers()) s.dispose();
  for (const c of anim.listChannels()) c.dispose();
  anim.dispose();
}

function blender(src, out, args = []) {
  execFileSync(BLENDER, ['-b', '--factory-startup', '--python', 'scripts/blender/mixamo_to_glb.py', '--', src, out, ...args], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

/** Shared tail of every pipeline: clean up, compress, write, report. */
async function finish(doc, name, srcBytes, before, limit) {
  await doc.transform(dedup(), prune(), resample(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const path = `${OUT}/${name}.glb`;
  await io.write(path, doc);
  const after = stats(doc);
  const flag = limit && after.tris > limit ? ` <-- over ${limit}` : '';
  report.push(`${name.padEnd(18)} ${kb(srcBytes).padStart(9)} -> ${kb(statSync(path).size).padStart(8)}   tris ${String(before.tris).padStart(6)} -> ${String(after.tris).padStart(6)}   draw calls ${after.prims}${flag}`);
}

// ---- Hero -------------------------------------------------------------------------------
{
  if (want('hero')) {
  const src = `${SRC}/${HERO.body.fbx}`;
  const tmp = `${TMP}/hero.glb`;
  execFileSync(BLENDER, ['-b', '--factory-startup', '--python', 'scripts/blender/fit_to_hero_rig.py', '--', `${SRC}/${HERO.src}`, src, `${process.cwd()}/${SRC}/${HERO.body.textures}`, tmp, '--drop', HERO.body.drop, '--normals', ...(HERO.body.noAim ? ['--no-aim', HERO.body.noAim] : []), ...(HERO.body.halfAim ? ['--half-aim', HERO.body.halfAim] : [])], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const doc = await io.read(tmp);
  const before = stats(doc);
  doc.createExtension(KHRMaterialsSpecular).dispose();
  for (const m of doc.getRoot().listMaterials()) {
    // Skin keeps a soft sheen (it reads as skin, not clay); cotton, denim and leather stay matte.
    m.setMetallicFactor(0).setRoughnessFactor(/^head$/.test(m.getName()) ? HERO_FACE_ROUGHNESS : /Avatar(Head|Body)|^body$/.test(m.getName()) ? HERO_SKIN_ROUGHNESS : /Eye|low-poly/.test(m.getName()) ? 0.15 : 0.9);
    if (m.getAlphaMode() !== 'OPAQUE') m.setAlphaMode('MASK').setAlphaCutoff(0.5);
  }
  mergeSkinnedMeshes(doc);
  await doc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, (HERO_MAX_TRIS * 0.9) / before.tris), error: 0.01 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [TEXTURE_SIZE, TEXTURE_SIZE] }),
  );
  await finish(doc, 'hero', statSync(src).size, before, HERO_MAX_TRIS);
  }

  for (const clip of HERO.clips) {
    if (!want(clip.name)) continue;
    const csrc = `${SRC}/mixamo/${clip.name}.fbx`;
    const ctmp = `${TMP}/${clip.name}.glb`;
    blender(csrc, ctmp, ['--anim', clip.name, ...(clip.inPlace ? ['--in-place'] : [])]);
    if (clip.upright) {
      execFileSync(BLENDER, ['-b', '--factory-startup', '--python', 'scripts/blender/upright_clip.py', '--', ctmp, ctmp], { stdio: ['ignore', 'ignore', 'inherit'] });
    }
    const cdoc = await io.read(ctmp);
    for (const a of cdoc.getRoot().listAnimations()) a.setName(clip.name); // the game finds clips by name
    rotationsOnly(cdoc);
    if (clip.capLift) capHipLift(cdoc);
    await finish(cdoc, clip.name, statSync(csrc).size, stats(cdoc));
  }
}

// ---- Mixamo NPCs ------------------------------------------------------------------------
// Characters downloaded from Mixamo with skin (assets-source/mixamo-npcs/mxNN.fbx). Same
// skeleton as the hero, so the game gives them the hero's clips; no animation in the file.
for (const name of MIXAMO_NPCS) {
  const out = `npc-${name}`;
  if (!want(out)) continue;
  const src = `${SRC}/mixamo-npcs/${name}.fbx`;
  const tmp = `${TMP}/${out}.glb`;
  blender(src, tmp);
  const doc = await io.read(tmp);
  const before = stats(doc);
  doc.createExtension(KHRMaterialsSpecular).dispose();
  for (const m of doc.getRoot().listMaterials()) {
    m.setMetallicFactor(0);
    if (m.getAlphaMode() === 'BLEND') m.setAlphaMode('MASK').setAlphaCutoff(0.5).setRoughnessFactor(0.7);
  }
  for (const anim of doc.getRoot().listAnimations()) dropAnimation(anim);
  mergeSkinnedMeshes(doc);
  await doc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, (NPC_MAX_TRIS * 0.85) / before.tris), error: 0.05 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [NPC_TEXTURE_SIZE, NPC_TEXTURE_SIZE] }),
  );
  await finish(doc, out, statSync(src).size, before, NPC_MAX_TRIS);
}

// ---- Sketchfab NPCs ---------------------------------------------------------------------
for (const dir of SKETCHFAB_NPCS) {
  const out = `npc-sf-${dir}`;
  if (!want(out)) continue;
  const base = `${SRC}/sketchfab/${dir}`;
  const fbx = readdirSync(`${base}/source`).find((f) => f.toLowerCase().endsWith('.fbx'));
  const src = `${base}/source/${fbx}`;
  const tmp = `${TMP}/${out}.glb`;
  execFileSync(BLENDER, ['-b', '--factory-startup', '--python', 'scripts/blender/fit_to_hero_rig.py', '--', `${SRC}/${HERO.src}`, src, `${process.cwd()}/${base}/textures`, tmp, '--drop', 'eyelash|teeth|cornea|glasses'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const doc = await io.read(tmp);
  const before = stats(doc);
  doc.createExtension(KHRMaterialsSpecular).dispose();
  await doc.transform(weld());
  simplifyParts(doc);
  await atlasMaterials(doc);
  mergeSkinnedMeshes(doc);
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [NPC_TEXTURE_SIZE, NPC_TEXTURE_SIZE] }),
  );
  await finish(doc, out, statSync(src).size, before, NPC_MAX_TRIS);
}

// ---- NPCs -------------------------------------------------------------------------------
const rigsWithClips = new Set();
for (const npc of NPCS) {
  if (!want(npc.out)) continue;
  const src = `${SRC}/${npc.src}`;
  const doc = await io.read(src);
  const before = stats(doc);
  const keepClips = !rigsWithClips.has(npc.rig);
  rigsWithClips.add(npc.rig);
  for (const anim of doc.getRoot().listAnimations()) {
    const name = NPC_CLIPS[anim.getName()];
    if (keepClips && name) anim.setName(name);
    else dropAnimation(anim);
  }
  // Flat-colour materials -> one palette texture -> one material -> one draw call.
  dropWhiteVertexColors(doc);
  await doc.transform(weld(), palette({ min: 2 }));
  mergeSkinnedMeshes(doc);
  await finish(doc, npc.out, statSync(src).size, before, NPC_MAX_TRIS);
}

console.log('\nfile                 source ->   output   triangles             draw calls');
console.log(report.join('\n'));
