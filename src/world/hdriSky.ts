import * as THREE from 'three';
import { pickSkies, skyTurn, type SkyBlend, type SkyEntry } from './skyPick';

/**
 * Photographed sky (CC0 Poly Haven "pure sky" HDRIs, packed by scripts/build-hdri.mjs into public/sky/).
 * The two skies whose sun height brackets the real sun are blended, each turned so its sun glow sits on
 * the real sun's bearing; the overcast sky is mixed in by cloud cover and rain. The images have their sun
 * painted out: the shader draws the sun disc where the clock puts it. Near the horizon the sky fades into
 * the fog colour, so far buildings melt into it with no seam. Drawn at the far plane like the night dome.
 * Also the environment for reflections (skyDome.ts EnvBaker renders this same material into its cube).
 */
const DOME_RADIUS = 100; // any size: the vertex shader pins it to the far plane
/** Brightest the sky may get (linear), the sun disc included: same cap as sky.ts SKY_MAX. */
const SKY_MAX = 5;
/** Sky brightness (x the photo's median) by day and with the sun on the horizon. */
const GAIN_DAY = 1.0;
const GAIN_DUSK = 0.55;
/** Chennai's humid sky is paler than the photos (South African highveld, German countryside): 1 = as shot. */
const SATURATION = 0.55;
/** How fast the horizon haze thins going up (per unit of sin(elevation)): 6 = half by ~7 degrees, gone by ~30. */
const HAZE_FALLOFF = 6;
/** Overcast photo mixed in from this cloud cover (0..1) to full at CLOUD_FULL; rain adds on top. */
const CLOUD_START = 0.35;
const CLOUD_FULL = 0.9;
/** Textures unused this long (s) are freed on the GPU (the decoded image stays, so they come back). */
const FREE_AFTER = 10;

interface Manifest {
  range: number;
  below: number;
  widths: number[];
  skies: SkyEntry[];
}

interface Loaded {
  entry: SkyEntry;
  tex: THREE.Texture;
  idle: number;
}

function smooth(e0: number, e1: number, x: number) {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export class HdriSky {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  /** True once the manifest and every image of the chosen width have loaded. */
  ready = false;
  private readonly u: Record<string, THREE.IUniform>;
  private readonly loader = new THREE.TextureLoader(); // not the shared manager: the sky loads after the loading screen
  private manifest: Manifest | null = null;
  private width = 0;
  private sun: Loaded[] = []; // ascending sun height
  private elevs: number[] = [];
  private overcast: Loaded | null = null;
  private readonly blend: SkyBlend = { a: 0, b: 0, t: 0 };
  private loadId = 0;

  constructor(scene: THREE.Scene) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        skyA: { value: null },
        skyB: { value: null },
        skyO: { value: null },
        turnA: { value: 0 },
        turnB: { value: 0 },
        turnO: { value: 0 },
        mixAB: { value: 0 },
        mixO: { value: 0 },
        range: { value: 8 },
        below: { value: 6 },
        gain: { value: GAIN_DAY },
        horizon: { value: new THREE.Color() },
        haze: { value: 1 },
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
        sunColor: { value: new THREE.Color() },
        // Reflection bake (EnvBaker): no sun disc (the sun light already gives highlights), ground below the horizon.
        bake: { value: 0 },
        ground: { value: new THREE.Color() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
          gl_Position = p.xyww; // at the far plane: behind everything
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D skyA, skyB, skyO;
        uniform float turnA, turnB, turnO, mixAB, mixO, range, below, gain, haze, bake;
        uniform vec3 horizon, sunDir, sunColor, ground;
        varying vec3 vDir;
        vec3 sky( sampler2D t, float u, float v ) { return texture2D( t, vec2( u, v ) ).rgb; }
        void main() {
          vec3 d = normalize( vDir );
          // Same bearing formula as skyPick.ts bearingU, so the turn puts each photo's sun on the real one.
          float u = atan( d.x, d.z ) / 6.2831853 + 0.5;
          float elev = degrees( asin( clamp( d.y, -1.0, 1.0 ) ) );
          float v = 1.0 - clamp( ( 90.0 - elev ) / ( 90.0 + below ), 0.0, 1.0 ); // row 0 (zenith) is the top
          vec3 c = mix( sky( skyA, fract( u + turnA ), v ), sky( skyB, fract( u + turnB ), v ), mixAB );
          c = mix( c, sky( skyO, fract( u + turnO ), v ), mixO ) * range * gain;
          c = mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, ${SATURATION.toFixed(2)} );
          // Haze: the humid air near the horizon is the fog colour (the fog ends there too).
          c = mix( c, horizon, haze * exp( -max( d.y, 0.0 ) * ${HAZE_FALLOFF.toFixed(1)} ) );
          if ( d.y < 0.0 ) c = mix( horizon, mix( horizon, ground, min( 1.0, -d.y * 6.0 ) ), bake );
          // The sun: a disc and a tight glow, where the clock puts it.
          float m = max( dot( d, sunDir ), 0.0 );
          c += sunColor * ( 1.0 - bake ) * ( smoothstep( 0.99993, 0.99996, m ) * 60.0 + pow( m, 900.0 ) * 1.2 );
          gl_FragColor = vec4( min( c, vec3( ${SKY_MAX.toFixed(1)} ) ), 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthWrite: false,
      fog: false,
      side: THREE.BackSide,
    });
    this.u = this.material.uniforms;
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 32, 16), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -3; // before the night dome and the stars, which draw over it at twilight
    this.mesh.visible = false;
    this.mesh.name = 'hdri sky';
    scene.add(this.mesh);
  }

  /** Image width by quality (quality.ts textureSizeFor): 0 = keep what's loaded, 512 -> 2048, more -> 4096. */
  setDetail(textureSize: number) {
    if (textureSize === 0) return;
    void this.load(textureSize <= 512 ? 2048 : 4096);
  }

  private async load(width: number) {
    if (width === this.width) return;
    this.width = width;
    const id = ++this.loadId;
    try {
      const base = `${import.meta.env.BASE_URL}sky/`;
      this.manifest ??= (await (await fetch(`${base}sky.json`)).json()) as Manifest;
      const m = this.manifest;
      const w = m.widths.includes(width) ? width : m.widths[0];
      const entries = [...m.skies].sort((a, b) => a.sunElev - b.sunElev);
      const loaded = await Promise.all(entries.map(async (entry): Promise<Loaded> => {
        const tex = await this.loader.loadAsync(`${base}${entry.name}-${w}.webp`);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping; // the seam at u = 0 / 1 filters across
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.generateMipmaps = false; // a mip chain would show the seam (the u jump picks the smallest mip); the sky is magnified anyway
        tex.minFilter = THREE.LinearFilter;
        return { entry, tex, idle: 0 };
      }));
      if (id !== this.loadId) { // a newer width was asked for meanwhile
        for (const l of loaded) l.tex.dispose();
        return;
      }
      for (const l of this.sun) l.tex.dispose();
      this.overcast?.tex.dispose();
      this.sun = loaded.filter((l) => l.entry.kind === 'sun');
      this.elevs = this.sun.map((l) => l.entry.sunElev);
      this.overcast = loaded.find((l) => l.entry.kind === 'overcast') ?? null;
      this.u.range.value = m.range;
      this.u.below.value = m.below;
      this.ready = this.sun.length > 0;
      console.log(`[sky] HDRI sky: ${loaded.length} skies at ${w} px`);
    } catch (err) {
      console.warn('[sky] HDRI sky failed to load, keeping the procedural sky', err);
    }
  }

  /**
   * Each frame (sky.ts). show: effects on and the sun not far below the horizon. e = sin(sun elevation).
   * sunColor: the sun light's colour; horizon: the fog colour.
   */
  update(dt: number, show: boolean, sunDir: THREE.Vector3, e: number, sunColor: THREE.Color, horizon: THREE.Color, cloud: number, rain: number, focus: THREE.Vector3) {
    this.mesh.visible = show && this.ready;
    if (this.mesh.visible) {
      this.mesh.position.copy(focus);
      const elevDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(e, -1, 1)));
      const b = pickSkies(elevDeg, this.elevs, this.blend);
      const a = this.sun[b.a];
      const bb = this.sun[b.t > 0 ? b.b : b.a]; // an unused slot repeats A, so B's texture is never uploaded for nothing
      const mixO = this.overcast ? Math.min(1, smooth(CLOUD_START, CLOUD_FULL, cloud) + rain) : 0;
      const o = mixO > 0 && this.overcast ? this.overcast : a;
      const u = this.u;
      u.skyA.value = a.tex;
      u.skyB.value = bb.tex;
      u.skyO.value = o.tex;
      u.turnA.value = skyTurn(a.entry.sunU, sunDir.x, sunDir.z);
      u.turnB.value = skyTurn(bb.entry.sunU, sunDir.x, sunDir.z);
      u.turnO.value = skyTurn(o.entry.sunU, sunDir.x, sunDir.z);
      u.mixAB.value = b.t;
      u.mixO.value = mixO;
      // Bright by day, dimmer with the sun low, dark as it sets (the night dome fades in over it); cloud and rain darken.
      u.gain.value = (GAIN_DUSK + (GAIN_DAY - GAIN_DUSK) * smooth(0, 0.4, e)) * smooth(-0.1, 0.03, e) * (1 - 0.3 * mixO) * (1 - 0.3 * rain);
      (u.sunDir.value as THREE.Vector3).copy(sunDir);
      (u.sunColor.value as THREE.Color).copy(sunColor).multiplyScalar(smooth(-0.02, 0.02, e) * (1 - mixO));
      (u.horizon.value as THREE.Color).copy(horizon);
      a.idle = bb.idle = o.idle = 0;
    }
    this.freeIdle(dt);
  }

  /** Skies not drawn for FREE_AFTER seconds give their GPU memory back; three re-uploads them when used again. */
  private freeIdle(dt: number) {
    const u = this.u;
    for (let i = 0; i <= this.sun.length; i++) {
      const l = i < this.sun.length ? this.sun[i] : this.overcast;
      if (!l) continue;
      const bound = this.mesh.visible && (u.skyA.value === l.tex || u.skyB.value === l.tex || u.skyO.value === l.tex);
      if (bound) continue;
      l.idle += dt;
      if (l.idle > FREE_AFTER && l.idle - dt <= FREE_AFTER) l.tex.dispose();
    }
  }
}
