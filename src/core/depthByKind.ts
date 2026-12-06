import * as THREE from 'three';

/**
 * three.js casts shadows of every plain-material object with ONE shared MeshDepthMaterial. Instanced,
 * batched and skinned meshes need different shader programs, so each switch between those kinds in the
 * shadow pass rebuilt the program parameters (~15k calls a second measured). One depth material per
 * object kind keeps each program steady. Objects three gives a cloned depth material (alpha-tested
 * cutouts, displacement, clipping) keep that path: they need their own map / alphaTest copied.
 */
const DEPTH = {
  plain: new THREE.MeshDepthMaterial(),
  instanced: new THREE.MeshDepthMaterial(),
  batched: new THREE.MeshDepthMaterial(),
  skinned: new THREE.MeshDepthMaterial(),
};

export function depthMaterialByKind(o: THREE.Object3D) {
  const mesh = o as THREE.Mesh;
  // Set even when not casting yet: NPCs and traffic switch castShadow on and off as they come near.
  if (!(mesh as THREE.Mesh).isMesh || mesh.customDepthMaterial || !mesh.material) return;
  const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
  if ((m.alphaTest > 0 && (m.map || m.alphaMap)) || (m.displacementMap && m.displacementScale !== 0) || m.alphaToCoverage || m.clippingPlanes?.length) return;
  if (mesh.morphTargetInfluences) return; // morph targets need their own variant too
  mesh.customDepthMaterial = (o as THREE.SkinnedMesh).isSkinnedMesh ? DEPTH.skinned
    : (o as THREE.BatchedMesh).isBatchedMesh ? DEPTH.batched
      : (o as THREE.InstancedMesh).isInstancedMesh ? DEPTH.instanced
        : DEPTH.plain;
}
