import * as THREE from 'three';

const HEADLIGHT = { intensity: 40, distance: 38, angle: 0.48, penumbra: 0.55 }; // the vehicle you drive
const LAMP_HEIGHT = 1.0; // m above the vehicle's origin (headlamp height of an auto; close enough for cars)
const AIM_AHEAD = 14; // m in front of the nose the beam points at

/**
 * One headlight for whatever you're driving. Always in the scene (switching it off is just
 * intensity 0), so turning it on never recompiles shaders; no shadows (CLAUDE.md light rule).
 * Comes on by itself at dusk and goes off at dawn; L toggles it in between.
 */
export class Headlight {
  private readonly light = new THREE.SpotLight(0xfff1d0, 0, HEADLIGHT.distance, HEADLIGHT.angle, HEADLIGHT.penumbra, 1.2);
  private on = false;
  private wasNight = false;

  constructor(scene: THREE.Scene) {
    this.light.castShadow = false;
    scene.add(this.light, this.light.target);
  }

  /** vehicle: the group you drive, front: its nose distance from the origin (m); null when on foot. */
  update(night: number, toggle: boolean, vehicle: THREE.Object3D | null, front: number) {
    const isNight = night > 0.5;
    if (isNight !== this.wasNight) this.on = isNight;
    this.wasNight = isNight;
    if (vehicle && toggle) this.on = !this.on;
    const lit = vehicle !== null && this.on;
    this.light.intensity = lit ? HEADLIGHT.intensity : 0;
    if (!lit) return;
    vehicle.localToWorld(this.light.position.set(0, LAMP_HEIGHT, front));
    vehicle.localToWorld(this.light.target.position.set(0, 0, front + AIM_AHEAD));
  }
}
