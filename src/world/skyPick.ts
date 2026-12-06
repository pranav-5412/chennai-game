/**
 * HDRI sky choice (pure, checked): which two photographed skies to blend for the sun's height, and how
 * far to turn each so its sun glow sits at the real sun's compass bearing. hdriSky.ts feeds the shader.
 */

/** One packed sky (public/sky/sky.json, written by scripts/build-hdri.mjs). */
export interface SkyEntry {
  name: string;
  kind: 'sun' | 'overcast';
  /** The sun's horizontal position in the image, 0..1 across. */
  sunU: number;
  /** The sun's height in the image, degrees. */
  sunElev: number;
}

/** Blend of sun skies a (weight 1 - t) and b (weight t), as indices into the list passed in. */
export interface SkyBlend {
  a: number;
  b: number;
  t: number;
}

/**
 * elevs: sun height of each sun sky, ascending. Between two, blend them by the real sun's height;
 * below the lowest or above the highest, that one alone (t = 0).
 */
export function pickSkies(elevDeg: number, elevs: readonly number[], out: SkyBlend): SkyBlend {
  const last = elevs.length - 1;
  if (last < 0 || elevDeg <= elevs[0]) return set(out, 0, 0, 0);
  if (elevDeg >= elevs[last]) return set(out, last, last, 0);
  let i = 0;
  while (elevDeg > elevs[i + 1]) i++;
  return set(out, i, i + 1, (elevDeg - elevs[i]) / (elevs[i + 1] - elevs[i]));
}

function set(out: SkyBlend, a: number, b: number, t: number) {
  out.a = a;
  out.b = b;
  out.t = t;
  return out;
}

/** Compass bearing of a direction as 0..1 (the shader uses the same formula for every sky pixel). */
export function bearingU(x: number, z: number) {
  return Math.atan2(x, z) / (2 * Math.PI) + 0.5;
}

/** Texture u offset that puts a sky's sun (at sunU in its image) on the bearing of the real sun. */
export function skyTurn(sunU: number, sunX: number, sunZ: number) {
  const t = sunU - bearingU(sunX, sunZ);
  return t - Math.floor(t);
}
