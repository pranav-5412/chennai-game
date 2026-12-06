import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';

/** Shadow cascades: near (sharp, round the player) to far (soft, buildings down the street). */
export const CASCADES = 3;
/** Shadows end this far from the camera (m); the fog closes at 170. Fixed, so the splits never change. */
const MAX_FAR = 120;
/** How far behind each cascade's box its light sits (m): tall buildings just outside still cast in. */
const LIGHT_MARGIN = 120;
const LIGHT_FAR = 400; // shadow camera depth (m): margin + the far cascade box + the tallest tower
const BIAS = -0.0005; // same as the sun's single box (sky.ts), so acne / peter-panning match
const NORMAL_BIAS = 0.03;
/** Render layer of the big casters, the only things the far cascades draw (layer 0 is everything). */
export const CASTER_LAYER = 1;
/** A plain mesh this big (bounding radius, m) casts in the far cascades: buildings and other merged chunks. */
const CASTER_RADIUS = 6; // merged building chunks are 20-90 m across; a parked car is ~2.5

/**
 * Cascaded shadow maps (three's CSM) without touching any material. CSM normally needs
 * setupMaterial() on each material, which replaces its onBeforeCompile and would drop the game's own
 * shader patches (lamp light, weathering, windows, puddles). Instead its shader chunks are installed
 * globally with the split points baked in as constants, and switched on by the light count:
 * a program built with exactly CASCADES shadow-casting directional lights is a cascade program.
 * Only the cascades ever make that many (the sun is one light), and the light count is part of
 * three's program key, so turning cascades on or off recompiles every lit material once, correctly.
 */
export class Cascades {
  private readonly scene: THREE.Scene;
  private readonly rig = new THREE.Group();
  private readonly csm: CSM;
  private on = false;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.rig.name = 'shadow cascades';
    this.csm = new CSM({
      camera, parent: this.rig, cascades: CASCADES, maxFar: MAX_FAR, mode: 'practical',
      shadowMapSize: 2048, shadowBias: BIAS, lightMargin: LIGHT_MARGIN, lightFar: LIGHT_FAR,
    });
    for (const l of this.csm.lights) l.shadow.normalBias = NORMAL_BIAS;
    // Far cascades draw only big casters: small props and people that far off cast shadows a few
    // texels wide, and drawing them there cost as much as the whole near cascade.
    for (let i = 1; i < CASCADES; i++) this.csm.lights[i].shadow.camera.layers.set(CASTER_LAYER);
    installChunks(camera.near, this.csm.breaks);
    // The cascade boxes are sized from the view frustum: a new window shape needs them again.
    addEventListener('resize', () => requestAnimationFrame(() => this.csm.updateFrustums()));
  }

  get enabled() {
    return this.on;
  }

  /** size: shadow map size per cascade; 0 = off (the sun's own single shadow box takes over).
   *  On / off changes the light count, so every lit material recompiles once (a short hitch). */
  setSize(size: number, radius: number) {
    this.on = size > 0;
    if (this.on) {
      for (const l of this.csm.lights) {
        l.shadow.radius = radius;
        if (l.shadow.mapSize.x !== size) {
          l.shadow.mapSize.set(size, size);
          l.shadow.map?.dispose();
          l.shadow.map = null; // three re-creates it at the new size
        }
      }
      (this.csm as unknown as { shadowMapSize: number }).shadowMapSize = size; // texel snapping in update()
      this.csm.updateFrustums();
      this.scene.add(this.rig);
    } else {
      this.scene.remove(this.rig);
    }
  }

  /** Each frame after the sky: the cascades take the sun's (or moon's) direction, colour and strength. */
  update(sun: THREE.DirectionalLight) {
    sun.visible = !this.on; // with cascades on, they are the sun (a hidden light drops out of the light count)
    if (!this.on) return;
    this.csm.lightDirection.subVectors(sun.target.position, sun.position).normalize();
    for (const l of this.csm.lights) {
      l.color.copy(sun.color);
      l.intensity = sun.intensity;
    }
    this.csm.update();
  }
}

/** Every object once (the lamp-light walk): plain static meshes with a big bounding sphere join CASTER_LAYER. */
export function markCaster(o: THREE.Object3D) {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh || (o as THREE.SkinnedMesh).isSkinnedMesh || (o as THREE.InstancedMesh).isInstancedMesh || (o as THREE.BatchedMesh).isBatchedMesh) return;
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (g.boundingSphere!.radius * Math.max(o.scale.x, o.scale.y, o.scale.z) >= CASTER_RADIUS) o.layers.enable(CASTER_LAYER);
}

/** Replace CSM's per-material switches and uniforms with the light-count test and baked constants. */
function installChunks(cameraNear: number, breaks: number[]) {
  const splits = breaks.map((b, i) => `vec2(${(i ? breaks[i - 1] : 0).toFixed(6)}, ${b.toFixed(6)})`).join(', ');
  const on = `NUM_DIR_LIGHT_SHADOWS == ${CASCADES}`;
  // new CSM() has just put its own versions into ShaderChunk (its types declare no CSMShader value to import).
  THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin
    .replace('defined( USE_CSM ) && defined( CSM_CASCADES )', on)
    .replace('!defined( USE_CSM ) && !defined( CSM_CASCADES )', `!( ${on} )`);
  THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(
    /#if defined\( USE_CSM \) && defined\( CSM_CASCADES \)\s*uniform vec2 CSM_cascades\[CSM_CASCADES\];\s*uniform float cameraNear;\s*uniform float shadowFar;/,
    `#if ${on}
#define CSM_CASCADES ${CASCADES}
const vec2 CSM_cascades[ ${CASCADES} ] = vec2[ ${CASCADES} ]( ${splits} );
const float cameraNear = ${cameraNear.toFixed(4)};
const float shadowFar = ${MAX_FAR.toFixed(1)};`,
  );
  if (!THREE.ShaderChunk.lights_pars_begin.includes('const vec2 CSM_cascades')) console.warn('[shadows] CSM chunk layout changed: cascades will not light correctly');
}
