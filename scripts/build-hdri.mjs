// HDRI sky: download CC0 "pure sky" HDRIs from Poly Haven and pack them for world/hdriSky.ts.
// Usage: npm run hdri        (downloads what is missing into assets-source/hdri/, then packs)
// Output: public/sky/<name>-<width>.webp for every width in WIDTHS, plus public/sky/sky.json.
// Each sky is cut to its upper hemisphere (plus BELOW degrees under the horizon), its sun painted
// out (the game draws its own sun where the clock puts it), exposure-matched (median sky brightness
// = 1), and stored as 8-bit sRGB of value / RANGE: the shader multiplies RANGE back.
// The sun's azimuth (u) and height in each image go into sky.json: the game turns each sky so that its
// sun glow lines up with the real sun, and blends the two skies whose sun height brackets the real one.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

/** kind: 'sun' skies are blended by sun height; 'overcast' is mixed in by cloud cover / rain. */
const SKIES = [
  { name: 'dusk', id: 'kloppenheim_06_puresky', kind: 'sun' },
  { name: 'low', id: 'evening_road_01_puresky', kind: 'sun' },
  { name: 'noon', id: 'kloofendal_48d_partly_cloudy_puresky', kind: 'sun' },
  { name: 'overcast', id: 'kloofendal_overcast_puresky', kind: 'overcast' },
];
const SOURCE_RES = '4k';
const WIDTHS = [4096, 2048];
const BELOW = 6; // degrees kept under the horizon (the shader fades to the fog colour there)
const RANGE = 8; // brightest stored value, x the median sky; brighter (the sun) is clamped to it. At 3 the
// sunlit cloud tops clipped flat too (6% of the noon sky); at 8 only the sun and its rim do.
const QUALITY = 92; // WebP: skies are smooth gradients, lower settings band
const SRC_DIR = 'assets-source/hdri';
const OUT_DIR = 'public/sky';
const UA = 'auto-anna-hdri-script';

async function download(id) {
  mkdirSync(SRC_DIR, { recursive: true });
  const dest = join(SRC_DIR, `${id}_${SOURCE_RES}.hdr`);
  if (existsSync(dest)) return dest;
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: { 'User-Agent': UA } })).json();
  const entry = files.hdri?.[SOURCE_RES]?.hdr;
  if (!entry) throw new Error(`[hdri] ${id}: no hdr at ${SOURCE_RES}`);
  const res = await fetch(entry.url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`[hdri] ${id}: ${res.status} for ${entry.url}`);
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  console.log(`[hdri] got ${id} (${(entry.size / 1e6).toFixed(1)} MB)`);
  return dest;
}

const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const toSrgb = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

/** Radiance .hdr -> float RGB rows (three's own parser runs in Node). */
function readHdr(path) {
  const buf = readFileSync(path);
  const loader = new HDRLoader().setDataType(THREE.FloatType);
  const { width, height, data } = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const stride = data.length / (width * height);
  return { width, height, data, stride };
}

const manifest = { range: RANGE, below: BELOW, widths: WIDTHS, skies: [] };
let total = 0;
for (const sky of SKIES) {
  const src = readHdr(await download(sky.id));
  const { width: W, height: H, data, stride } = src;
  const rows = Math.round((H / 2) * (90 + BELOW) / 90);
  // Sun: the brightest pixel of the upper hemisphere.
  let best = -1;
  let sunX = 0;
  let sunY = 0;
  const lums = new Float32Array(W * (H / 2));
  for (let y = 0; y < H / 2; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * stride;
      const l = lum(data[i], data[i + 1], data[i + 2]);
      lums[y * W + x] = l;
      if (l > best) { best = l; sunX = x; sunY = y; }
    }
  }
  const sorted = Float32Array.from(lums).sort();
  const median = sorted[sorted.length >> 1];
  const gain = 1 / median;
  // Upper hemisphere (+ BELOW) at full width, scaled to median 1, clamped (sun out), as value / RANGE in sRGB.
  const rgb = Buffer.alloc(W * rows * 3);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * stride;
      let r = data[i] * gain;
      let g = data[i + 1] * gain;
      let b = data[i + 2] * gain;
      const m = Math.max(r, g, b);
      if (m > RANGE) { r *= RANGE / m; g *= RANGE / m; b *= RANGE / m; } // keep the hue, lose the sun
      const o = (y * W + x) * 3;
      rgb[o] = Math.round(toSrgb(r / RANGE) * 255);
      rgb[o + 1] = Math.round(toSrgb(g / RANGE) * 255);
      rgb[o + 2] = Math.round(toSrgb(b / RANGE) * 255);
    }
  }
  mkdirSync(OUT_DIR, { recursive: true });
  for (const w of WIDTHS) {
    const h = Math.round(rows * w / W);
    const info = await sharp(rgb, { raw: { width: W, height: rows, channels: 3 } }).resize(w, h).webp({ quality: QUALITY }).toFile(join(OUT_DIR, `${sky.name}-${w}.webp`));
    total += info.size;
  }
  const sunU = (sunX + 0.5) / W;
  const sunElev = 90 - ((sunY + 0.5) / H) * 180;
  manifest.skies.push({ name: sky.name, id: sky.id, kind: sky.kind, sunU: +sunU.toFixed(4), sunElev: +sunElev.toFixed(1) });
  console.log(`[hdri] packed ${sky.name} (${sky.id}): sun at u ${sunU.toFixed(3)}, ${sunElev.toFixed(1)} deg; median ${median.toPrecision(3)}, sun ${(best / median).toFixed(0)}x`);
}
writeFileSync(join(OUT_DIR, 'sky.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`[hdri] wrote ${(total / 1e6).toFixed(1)} MB to ${OUT_DIR}`);
