// Re-encode the model textures in public/models (+ vehicles/) as KTX2 / Basis Universal, in place.
// Usage: npm run ktx2      (after npm run models / npm run vehicles, which write WebP)
// Why: WebP decodes to RGBA8 on the GPU (4 bytes a texel + mips); Basis transcodes to the GPU's own
// compressed format (BC7 / ASTC / ETC2 / BC1-3: 0.5-1 byte a texel), so model textures take 4-8x less
// video memory. core/assets.ts loads them with KTX2Loader.
// Everything is ETC1S, normal maps too (with the encoder's normal-map tuning). UASTC looks closer to the
// source but made the hero's textures 0.7 MB -> 10 MB (UASTC colour + normals) or 4.3 MB (normals only);
// ETC1S is 1.8 MB, and on the GPU both are one byte a texel (BC7 where the GPU has it).
// Skipped: files with no textures (the clips), and SKIP: the police body, whose texture is read back
// on the CPU and repainted khaki at load (chennaiLook.applyPoliceLook): a GPU format cannot be read back.
// Already-KTX2 textures are left alone, so running it twice changes nothing.
import { readdirSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { ktx2 } from 'ktx2-encoder/gltf-transform';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const DIRS = ['public/models', 'public/models/vehicles'];
const SKIP = /^npc-mx08\.glb$/;
const COLOUR_SLOTS = /baseColorTexture|emissiveTexture/;
const NORMAL_SLOTS = /normalTexture/;
const DATA_SLOTS = /metallicRoughnessTexture|occlusionTexture/;
const ETC1S_QUALITY = 230; // 1-255: higher = closer to the source, bigger file (same GPU size)

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// Node has no image decoder of its own: sharp hands the encoder raw RGBA.
const imageDecoder = async (buf) => {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
};
const base = { imageDecoder, generateMipmap: true, isKTX2File: true };
const etc1s = (srgb) => ({ ...base, isUASTC: false, qualityLevel: ETC1S_QUALITY, isPerceptual: srgb, isSetKTX2SRGBTransferFunc: srgb });

const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
let before = 0;
let after = 0;
for (const dir of DIRS) {
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.glb'))) {
    if (SKIP.test(file) || (only && !only.test(file))) continue;
    const path = `${dir}/${file}`;
    const doc = await io.read(path);
    const textures = doc.getRoot().listTextures();
    if (!textures.some((t) => t.getMimeType() !== 'image/ktx2')) continue;
    const bytes = (d) => d.getRoot().listTextures().reduce((n, t) => n + (t.getImage()?.byteLength ?? 0), 0);
    const was = bytes(doc);
    // One pass per slot kind: colour maps are sRGB, normal / data maps linear.
    await doc.transform(
      ktx2({ ...etc1s(true), slots: COLOUR_SLOTS }),
      ktx2({ ...etc1s(false), isNormalMap: true, slots: NORMAL_SLOTS }),
      ktx2({ ...etc1s(false), slots: DATA_SLOTS }),
    );
    // Every texture is KTX2 now: the WebP extension would still be listed as required and refuse old loaders.
    if (!doc.getRoot().listTextures().some((t) => t.getMimeType() === 'image/webp')) {
      doc.getRoot().listExtensionsUsed().find((e) => e.extensionName === EXTTextureWebP.EXTENSION_NAME)?.dispose();
    }
    const now = bytes(doc);
    before += was;
    after += now;
    await io.write(path, doc);
    console.log(`[ktx2] ${path}: ${textures.length} textures, ${(was / 1024).toFixed(0)} KB -> ${(now / 1024).toFixed(0)} KB`);
  }
}
console.log(`[ktx2] total texture bytes ${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB`);
