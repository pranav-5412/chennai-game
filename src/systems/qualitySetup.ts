import * as THREE from 'three';
import { PostFx } from '../core/post';
import { QualityManager, SHADOW_MAP_SIZES, textureSizeFor } from '../core/quality';
import { setRenderScale, setViewDistance } from '../core/renderer';
import { DebugPanel } from '../ui/debug';
import { Profiler } from '../ui/profiler';
import type { Cascades } from '../world/cascades';
import type { DayNight } from '../world/sky';
import { scanned } from '../world/scanned';

/**
 * Adaptive quality: the manager, the post-processing chain it steps up and down, and the F3 panel.
 * Each quality change sets render scale, post level, shadow map size, effects, view distance and the
 * scanned texture size together. Returns the pieces main.ts wires into the frame loop.
 */
/** Shadow level from which the sun's single box becomes cascades: ultra only (+160 draw calls on high,
 *  over the laptop budget). Each cascade gets CASCADE_MAP, less memory than one 4096 map. */
const CASCADE_LEVEL = 3;
const CASCADE_MAP = 2048;

export function setupQuality(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, dayNight: DayNight, cascades: Cascades) {
  const quality = new QualityManager();
  const post = new PostFx(renderer, scene, camera);
  renderer.info.autoReset = false; // post-processing renders in several calls: count the whole frame
  addEventListener('resize', () => post.resize());
  document.addEventListener('fullscreenchange', () => requestAnimationFrame(() => post.resize()));
  quality.onChange = (s) => {
    setRenderScale(renderer, s.resScale);
    post.setLevel(s.post);
    post.resize();
    const size = SHADOW_MAP_SIZES[s.shadows];
    dayNight.setShadowMapSize(size);
    cascades.setSize(s.shadows >= CASCADE_LEVEL ? CASCADE_MAP : 0, dayNight.sun.shadow.radius);
    dayNight.setEffects(s.effects);
    dayNight.setFarView(s.far); // ultra: fog ends further out...
    setViewDistance(camera, s.far); // ...and the far plane follows it
    scanned.setSize(textureSizeFor(quality.mode)); // photo-scanned ground and walls, by mode
    dayNight.setSkyDetail(textureSizeFor(quality.mode)); // HDRI sky photo size, by mode
  };
  quality.onChange(quality.settings);
  const debug = new DebugPanel(quality);
  return { quality, post, debug };
}

/** F4 (dev only): triangles / draw calls by category (player, NPCs, vehicles), main + shadow pass. */
export function devProfiler(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, dayNight: DayNight,
  playerModel: THREE.Object3D, vehicleGroups: () => THREE.Object3D[],
) {
  if (!import.meta.env.DEV) return null; // the production build drops the profiler code with this branch
  return new Profiler(renderer, scene, camera, () => dayNight.sun.shadow.camera, (o) => {
    for (let a: THREE.Object3D | null = o; a; a = a.parent) if (a === playerModel) return 'player';
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) return 'npcs';
    const groups = new Set<THREE.Object3D>(vehicleGroups());
    for (let a: THREE.Object3D | null = o; a; a = a.parent) if (groups.has(a)) return 'vehicles';
    return null;
  });
}
