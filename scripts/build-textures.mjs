// Scanned surface textures: download CC0 sets from Poly Haven, pack them for the game.
// Usage: npm run textures        (downloads what is missing into assets-source/textures/, then packs)
//        ONLY=road npm run textures
// Output: public/textures/<set>/<size>/{color,normal,arm}.webp for every size in SIZES.
// color = albedo (sRGB), normal = OpenGL normal map, arm = AO / roughness / metalness in R / G / B.
// Sets with `detail` also get detail.webp: greyscale albedo divided by its mean, so it multiplies
// a vertex colour without changing it on average (chunk.ts painted walls).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

/** One row per game surface. id = Poly Haven asset; metres = real size of one tile (from its info). */
export const SETS = {
  road: { id: 'asphalt_04', metres: 4.04 },
  paving: { id: 'concrete_pavers', metres: 1.92 },
  plaster: { id: 'grey_plaster_02', metres: 1.0, detail: true },
  sand: { id: 'coast_sand_01', metres: 15, detail: true },
  earth: { id: 'dry_ground_01', metres: 4 },
};
const SIZES = [2048, 1024, 512];
const SOURCE_RES = '2k';
const MAPS = { color: 'Diffuse', normal: 'nor_gl', arm: 'arm' };
const QUALITY = { color: 82, normal: 90, arm: 80, detail: 85 };
const SRC_DIR = 'assets-source/textures';
const OUT_DIR = 'public/textures';
const UA = 'auto-anna-texture-script';

async function download(id) {
  const dir = join(SRC_DIR, id);
  mkdirSync(dir, { recursive: true });
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: { 'User-Agent': UA } })).json();
  for (const [name, key] of Object.entries(MAPS)) {
    const dest = join(dir, `${name}.jpg`);
    if (existsSync(dest)) continue;
    const entry = files[key]?.[SOURCE_RES]?.jpg ?? files[key]?.[SOURCE_RES]?.png;
    if (!entry) throw new Error(`[textures] ${id}: no ${key} at ${SOURCE_RES}`);
    const res = await fetch(entry.url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`[textures] ${id}: ${res.status} for ${entry.url}`);
    writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    console.log(`[textures] got ${id}/${name} (${(entry.size / 1e6).toFixed(1)} MB)`);
  }
  return dir;
}

async function detailMap(src, size) {
  const { data, info } = await sharp(src).resize(size, size).greyscale().raw().toBuffer({ resolveWithObject: true });
  let sum = 0;
  for (const v of data) sum += v;
  const scale = 235 / (sum / data.length); // mean lands just under white: the shader adds 1/0.92 back
  for (let i = 0; i < data.length; i++) data[i] = Math.min(255, data[i] * scale);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 1 } });
}

const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
let total = 0;
for (const [set, spec] of Object.entries(SETS)) {
  if (only && !only.test(set)) continue;
  const dir = await download(spec.id);
  for (const size of SIZES) {
    const out = join(OUT_DIR, set, String(size));
    mkdirSync(out, { recursive: true });
    for (const name of Object.keys(MAPS)) {
      const info = await sharp(join(dir, `${name}.jpg`)).resize(size, size).webp({ quality: QUALITY[name] }).toFile(join(out, `${name}.webp`));
      total += info.size;
    }
    if (spec.detail) {
      const info = await (await detailMap(join(dir, 'color.jpg'), size)).webp({ quality: QUALITY.detail }).toFile(join(out, 'detail.webp'));
      total += info.size;
    }
  }
  console.log(`[textures] packed ${set} (${spec.id})`);
}
console.log(`[textures] wrote ${(total / 1e6).toFixed(1)} MB to ${OUT_DIR}`);
