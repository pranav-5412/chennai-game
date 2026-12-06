import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** Every asset load goes through this manager, so the loading screen sees all of it. */
export const loadingManager = new THREE.LoadingManager();

// Models are Meshopt-compressed; their textures are KTX2 / Basis (scripts/build-ktx2.mjs), except the
// police body (WebP: its texture is repainted on the CPU at load). The Basis transcoder (public/basis/,
// copied from three/examples/jsm/libs/basis) runs in a worker and turns each texture into the GPU's
// own compressed format, so model textures take 4-8x less video memory than decoded WebP.
const ktx2Loader = new KTX2Loader(loadingManager).setTranscoderPath(`${import.meta.env.BASE_URL}basis/`);
const gltfLoader = new GLTFLoader(loadingManager).setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2Loader);

/** Before the first loadModel: the transcoder picks its output format from what this GPU supports. */
export function useTextureSupport(renderer: THREE.WebGLRenderer) {
  ktx2Loader.detectSupport(renderer);
}

/** Load a GLB from public/models/. */
export function loadModel(file: string): Promise<GLTF> {
  return gltfLoader.loadAsync(`${import.meta.env.BASE_URL}models/${file}`);
}
