import * as THREE from 'three';

/**
 * Photo-scanned surface textures (CC0, Poly Haven; packed by scripts/build-textures.mjs into
 * public/textures/<set>/<size>/). They replace the code-drawn canvas textures once loaded, at a
 * size picked by the quality mode (quality.ts textureSizeFor): 0 keeps the drawn ones.
 *
 * Builders register with use(set, uvMetres, apply): apply gets the maps (or null = go back to the
 * drawn fallback) each time the size changes. Every user gets its own Texture clones, so repeat
 * can match its UV units, while the image itself is uploaded to the GPU once per size.
 * Same materials, same meshes: no extra draw calls.
 */

/** Real size of one tile in metres (from Poly Haven's info), so texels land at true scale. */
export const SET_METRES = {
  road: 4.04,
  paving: 1.92,
  plaster: 2.5, // the scan is 1 m; stretched so its blotches don't repeat every metre on big walls
  sand: 15,
  earth: 4,
} as const;
export type ScannedSet = keyof typeof SET_METRES;
/** Sets that also ship detail.webp (greyscale, mean 0.92: a multiplier over vertex colours). */
const HAS_DETAIL: ReadonlySet<ScannedSet> = new Set(['plaster', 'sand']);
const ANISOTROPY = 8;
const BASE = `${import.meta.env.BASE_URL}textures`;

export interface ScannedMaps {
  color: THREE.Texture;
  normal: THREE.Texture;
  /** AO / roughness / metalness in R / G / B (three reads aoMap.r, roughnessMap.g, metalnessMap.b). */
  arm: THREE.Texture;
  detail?: THREE.Texture;
}
type Apply = (maps: ScannedMaps | null) => void;
interface User { set: ScannedSet; repeat: number; apply: Apply; maps: ScannedMaps | null }

class ScannedTextures {
  private size = 0;
  private readonly users: User[] = [];
  /** `${set}/${size}` -> the loaded originals (users get clones). */
  private readonly cache = new Map<string, Promise<ScannedMaps>>();
  private readonly loader = new THREE.TextureLoader();

  /** uvMetres: how many metres one UV unit spans on the user's mesh. */
  use(set: ScannedSet, uvMetres: number, apply: Apply) {
    const user: User = { set, repeat: uvMetres / SET_METRES[set], apply, maps: null };
    this.users.push(user);
    if (this.size) void this.give(user, this.size);
  }

  /** 0 = drawn textures, else 512 / 1024 / 2048. */
  setSize(size: number) {
    if (size === this.size) return;
    const old = this.size;
    this.size = size;
    console.log(`[textures] scanned ${size ? `${size} px` : 'off'}`);
    for (const u of this.users) {
      if (size) void this.give(u, size);
      else this.swap(u, null);
    }
    if (old) this.drop(old);
  }

  private async give(u: User, size: number) {
    try {
      const src = await this.load(u.set, size);
      if (this.size !== size) return; // changed again while loading
      const c = (t: THREE.Texture) => {
        const k = t.clone();
        k.repeat.setScalar(u.repeat);
        k.needsUpdate = true;
        return k;
      };
      this.swap(u, { color: c(src.color), normal: c(src.normal), arm: c(src.arm), detail: src.detail && c(src.detail) });
    } catch (e) {
      console.warn(`[textures] ${u.set} ${size} px failed, keeping the drawn texture`, e);
    }
  }

  private swap(u: User, maps: ScannedMaps | null) {
    const prev = u.maps;
    u.maps = maps;
    u.apply(maps);
    if (prev) for (const t of Object.values(prev)) (t as THREE.Texture | undefined)?.dispose();
  }

  private load(set: ScannedSet, size: number) {
    const key = `${set}/${size}`;
    let p = this.cache.get(key);
    if (!p) {
      const one = (name: string, srgb: boolean) =>
        this.loader.loadAsync(`${BASE}/${key}/${name}.webp`).then((t) => {
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = ANISOTROPY;
          return t;
        });
      p = Promise.all([
        one('color', true), one('normal', false), one('arm', false),
        HAS_DETAIL.has(set) ? one('detail', false) : Promise.resolve(undefined),
      ]).then(([color, normal, arm, detail]) => ({ color, normal, arm, detail }));
      this.cache.set(key, p);
    }
    return p;
  }

  /** Forget a size nobody uses any more (the clones were disposed in swap; this frees the originals). */
  private drop(size: number) {
    for (const [key, p] of this.cache) {
      if (!key.endsWith(`/${size}`)) continue;
      this.cache.delete(key);
      void p.then((m) => { for (const t of Object.values(m)) (t as THREE.Texture | undefined)?.dispose(); }, () => {});
    }
  }
}

export const scanned = new ScannedTextures();
