import * as THREE from 'three';

/**
 * Transparent + DoubleSide materials make three.js draw each object twice (back faces, then front),
 * flipping material.side and setting needsUpdate before each pass: two shader-parameter rebuilds
 * per object per frame. forceSinglePass draws both faces in one pass. Everything we draw that way
 * is a flat card, letter or marker, where back-before-front ordering shows no difference.
 */
export function singlePassIfDoubleSided(m: THREE.Material) {
  if (m.transparent && m.side === THREE.DoubleSide) m.forceSinglePass = true;
}
