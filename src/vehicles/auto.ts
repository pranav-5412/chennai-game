import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GeoBuilder } from '../world/geo';
import { plateTexture } from './plates';
import { importedModel, paintableYellow } from './imported';
import { PAINTS } from './garage';

// ---- Driving feel ---------------------------------------------------------------------------
const MAX_SPEED = 17.6; // m/s (settles just under 60 km/h, like a real auto)
const MAX_REVERSE = 3;
const ENGINE_FORCE = 500; // N per rear wheel (the body's linear damping makes it pull less with speed)
const BRAKE = 16;
const REVERSE_AFTER = 0.4; // s stopped with S still held before it reverses (so braking just stops)
const PUSH_SPEED = 1.6; // m/s when pushed by hand (walking pace)
const PUSH_FORCE = 450; // N per rear wheel, a person leaning into it
const HANDBRAKE = 30;
const PUSH_BRAKE = 1.8; // let go while pushing by hand
const ROLLING_BRAKE = 2; // engine braking when off the throttle
const STEER_LOCK = 0.6; // rad, full lock at walking pace
/** Faster than walking pace, full steering asks for this sideways pull (m/s2): tight turns slow, gentle ones fast. */
const TURN_GRIP = 8;
const STEER_IN = 3; // per second: how fast a held key turns the handlebar (taps = small corrections)
const STEER_BACK = 6; // ...and how fast it straightens when let go
/** Turn assist: past half steering the auto eases down towards this speed, so it makes the corner with W held. */
const TURN_SPEED = 6; // m/s
const TURN_BRAKE = 12;
/** Tipped past this (local up's y) and nearly stopped for FLIP_RESET s = put back on its wheels. */
const FLIP_UP = 0.5; // ~60 degrees
const FLIP_RESET = 1.5;
const FLIP_LIFT = 0.4; // m dropped back onto the wheels from
const FALL_Y = -5; // fell out of the world: put it back on the surface

// ---- Geometry / physics layout (model space: ground at y = 0, front = +z) -------------------
const MASS = 380;
const BODY_Y = 0.6; // physics body origin height above the model origin
const WHEEL_RADIUS = 0.21;
const SUSPENSION_REST = 0.3;
const STIFFNESS = 40;
/** Expected static compression, so wheels sit where the model draws them. */
const SAG = 9.81 / (3 * STIFFNESS);
const WHEELS = [
  { x: 0, z: 0.98, steer: true, drive: false },
  { x: 0.6, z: -0.8, steer: false, drive: true },
  { x: -0.6, z: -0.8, steer: false, drive: true },
];
const WHEELBASE = WHEELS[0].z - WHEELS[1].z;
const PLATE = 'TN 09 AK 4521';
/**
 * Driver's hip position (model space) while seated. Measured against the Mixamo "Driving" pose:
 * hands land 0.23 m above / 0.27 m ahead of the hips (on the handlebar), feet 0.5 m below (on the floor).
 */
export const SEAT = new THREE.Vector3(0, 0.97, 0.33);
/** Where you stand to climb in, per side (+1 = model +x side), level with the seat. */
export const ENTRY_OFFSET = { x: 1.0, z: SEAT.z };
/** Passenger's hip position on the rear bench (model space). */
export const BENCH = new THREE.Vector3(0, 1.1, -0.84);
/** Where things sit on each model: passenger hips, wedding garland (under the roof's front edge), back sticker. */
interface Fittings { bench: THREE.Vector3; garland: { halfWidth: number; top: number; z: number }; sticker: { y: number; z: number; scale: number } }
const PROCEDURAL_FIT: Fittings = { bench: BENCH, garland: { halfWidth: 0.62, top: 1.62, z: 1.3 }, sticker: { y: 0.74, z: -1.287, scale: 1 } };
/** The imported auto, measured by raycasts: bench cushion 0.64 m high (z -0.4..-0.7, backrest at -0.85),
 *  windscreen z 0.70-0.86 under a roof edge at y 1.6, back face z -1.24 below the rear window (y 1.0). */
const IMPORTED_FIT: Fittings = { bench: new THREE.Vector3(0, 0.65, -0.58), garland: { halfWidth: 0.5, top: 1.55, z: 0.9 }, sticker: { y: 0.88, z: -1.25, scale: 0.7 } };

/**
 * Chennai auto rickshaw: detailed procedural model + Rapier raycast-vehicle physics
 * (1 steered front wheel, 2 driven rear wheels). Drive with `control()`, then `update()`
 * before each physics step and `sync()` once per frame.
 */
export class AutoRickshaw {
  readonly group = new THREE.Group();
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private readonly vehicle: RAPIER.DynamicRayCastVehicleController;
  private readonly wheelMeshes: THREE.Object3D[] = [];
  private readonly headlight: THREE.MeshStandardMaterial;
  private readonly applyPaint: (colour: number) => void;
  /** Each drawn wheel's resting position (model space): the imported model's wheels sit where its body has them. */
  private readonly wheelRest: THREE.Vector3[] = [];
  private sticker: THREE.Mesh | null = null;
  /** Seat, garland and sticker spots for the model in use. */
  readonly fit: Fittings;

  /** Body colour (paint job at the mechanic). */
  paint(colour: number) {
    this.applyPaint(colour);
  }

  /** The classic back-panel sticker: அம்மா அப்பா ஆசீர்வாதம் (Amma Appa Aasirvadham). */
  setSticker(on: boolean) {
    if (on && !this.sticker) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 128;
      const g = c.getContext('2d')!;
      g.fillStyle = '#111111';
      g.fillRect(0, 0, 512, 128);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#ffd54f';
      g.font = '700 46px "Nirmala UI", "Latha", "Noto Sans Tamil", sans-serif';
      g.fillText('அம்மா அப்பா ஆசீர்வாதம்', 256, 46, 490);
      g.fillStyle = '#ffffff';
      g.font = '700 28px system-ui, sans-serif';
      g.fillText('AMMA APPA AASIRVADHAM', 256, 100, 490);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      this.sticker = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.25), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }));
      this.sticker.position.set(0, this.fit.sticker.y, this.fit.sticker.z);
      this.sticker.scale.setScalar(this.fit.sticker.scale);
      this.sticker.rotation.y = Math.PI;
      this.group.add(this.sticker);
    }
    if (this.sticker) this.sticker.visible = on;
  }
  private readonly tail: THREE.MeshStandardMaterial;
  /** Handlebar: smoothed input (-1..1) and the wheel angle it gives at this speed (rad). */
  private steerAmount = 0;
  private steer = 0;
  private reverseWait = 0;
  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();
  private readonly prevRot = new THREE.Quaternion();
  private readonly currRot = new THREE.Quaternion();
  private readonly bodyOffset = new THREE.Vector3();
  private captured = false;
  private throttle = 0;
  private handbrake = true;
  private flippedFor = 0;
  private readonly fwd = new THREE.Vector3();

  constructor(scene: THREE.Scene, world: RAPIER.World, position: THREE.Vector3, heading = 0) {
    // The imported Chennai auto when it loaded (wheels split out, yellow panels repaintable), else the procedural one.
    const imp = importedModel('auto', this.group, null, 'commercial', PLATE);
    const tint = imp && paintableYellow(this.group);
    if (imp && tint) {
      // Match WHEELS: front (on the centre line) first, then the rear pair +x before -x.
      const [front, ...rear] = [...imp.wheels].sort((a, b) => Math.abs(a.position.x) - Math.abs(b.position.x));
      this.wheelMeshes.push(front, ...rear.sort((a, b) => b.position.x - a.position.x));
      this.wheelRest.push(...this.wheelMeshes.map((m) => m.position.clone()));
      [this.headlight, this.tail] = imp.lights;
      // Classic yellow = the model's own colours; any other paint recolours its yellow panels.
      this.applyPaint = (c) => tint(c === PAINTS[0].colour ? null : c);
      this.fit = IMPORTED_FIT;
    } else {
      this.group.clear(); // an imported model with no textured body: drop it, build ours
      const { headlight, tail, wheels, paint } = buildAutoModel(this.group, PLATE);
      this.wheelMeshes.push(...wheels);
      this.wheelRest.push(...WHEELS.map((w) => new THREE.Vector3(w.x, WHEEL_RADIUS, w.z)));
      this.headlight = headlight;
      this.tail = tail;
      this.applyPaint = (c) => paint.color.setHex(c);
      this.fit = PROCEDURAL_FIT;
    }
    this.group.position.copy(position);
    this.group.rotation.y = heading;
    scene.add(this.group);

    const q = this.group.quaternion;
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y + BODY_Y, position.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        // Mass set by hand with a low centre of mass so the three-wheeler doesn't tip.
        .setAdditionalMassProperties(MASS, { x: 0, y: -0.25, z: -0.1 }, { x: 230, y: 250, z: 80 }, { x: 0, y: 0, z: 0, w: 1 })
        .setLinearDamping(0.1)
        .setAngularDamping(0.8)
        .setCanSleep(false),
    );
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.64, 0.72, 1.3).setTranslation(0, 1.17 - BODY_Y, -0.05).setDensity(0).setFriction(0.3),
      this.body,
    );

    this.vehicle = world.createVehicleController(this.body);
    this.vehicle.indexUpAxis = 1;
    this.vehicle.setIndexForwardAxis = 2;
    WHEELS.forEach((w, i) => {
      const hardpointY = WHEEL_RADIUS + SUSPENSION_REST - SAG - BODY_Y;
      this.vehicle.addWheel({ x: w.x, y: hardpointY, z: w.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SUSPENSION_REST, WHEEL_RADIUS);
      this.vehicle.setWheelSuspensionStiffness(i, STIFFNESS);
      this.vehicle.setWheelSuspensionCompression(i, 4);
      this.vehicle.setWheelSuspensionRelaxation(i, 5);
      this.vehicle.setWheelMaxSuspensionTravel(i, 0.2);
      this.vehicle.setWheelMaxSuspensionForce(i, 20000);
      this.vehicle.setWheelFrictionSlip(i, 3);
      this.vehicle.setWheelSideFrictionStiffness(i, 1.2);
    });
  }

  /** Signed forward speed, m/s. */
  get speed() {
    return this.vehicle.currentVehicleSpeed();
  }

  /** throttle: -1 (brake / reverse) .. 1; steer: -1 (right) .. 1 (left). */
  control(throttle: number, steer: number, handbrake: boolean) {
    this.throttle = throttle;
    this.handbrake = handbrake;
    this.steerInput = steer;
  }

  /** Engine off, handbrake on (parked / driver getting out). */
  /** Teleport (Kandasamy hands it back at the kerb). */
  placeAt(p: THREE.Vector3, heading: number) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    this.body.setTranslation({ x: p.x, y: p.y + BODY_Y, z: p.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.captured = false; // next capture() snaps instead of interpolating from the old spot
  }

  park() {
    this.control(0, 0, true);
  }

  private steerInput = 0;

  /** Top-speed multiplier (flood water); set by the game each frame. */
  speedLimit = 1;
  /** Pushed by hand (engine off): walking pace either way, any fuel. */
  push = false;

  /** Call before each physics step. */
  update(dt: number) {
    this.recover(dt);
    const v = this.speed;
    const top = MAX_SPEED * this.speedLimit;
    const rate = (!this.steerInput || this.steerInput * this.steerAmount < 0 ? STEER_BACK : STEER_IN) * dt;
    this.steerAmount += THREE.MathUtils.clamp(this.steerInput - this.steerAmount, -rate, rate);
    this.steer = this.steerAmount * Math.min(STEER_LOCK, Math.atan((WHEELBASE * TURN_GRIP) / Math.max(v * v, 1)));
    const hard = Math.max(0, Math.abs(this.steerAmount) * 2 - 1); // 0 up to half steering, 1 at full
    const turnTop = MAX_SPEED + (TURN_SPEED - MAX_SPEED) * hard;

    let engine = 0;
    let brake = 0;
    if (this.push) {
      engine = this.throttle * PUSH_FORCE * Math.max(0, 1 - Math.abs(v) / PUSH_SPEED);
      if (!this.throttle) brake = PUSH_BRAKE;
    } else if (this.throttle > 0) {
      if (top <= 0) brake = ROLLING_BRAKE; // no petrol: the engine won't pull
      else if (v < -0.5) brake = BRAKE;
      else if (v > top) brake = ROLLING_BRAKE; // hard cap (e.g. off a bridge slope): no faster than top
      // Full pull until near the cap, then it eases off so it settles there.
      else {
        const cap = Math.min(top, turnTop);
        engine = ENGINE_FORCE * this.throttle * THREE.MathUtils.clamp((cap - v) / (cap * 0.1), 0, 1);
      }
    } else if (this.throttle < 0) {
      if (v > 0.5) {
        brake = BRAKE;
        this.reverseWait = REVERSE_AFTER;
      } else if (this.reverseWait > 0) {
        brake = BRAKE;
        this.reverseWait -= dt;
      } else engine = v > -MAX_REVERSE && top > 0 ? -ENGINE_FORCE * 0.6 : 0;
    } else {
      brake = ROLLING_BRAKE;
    }
    if (this.throttle >= 0) this.reverseWait = 0;
    if (!this.push && v > turnTop) brake = Math.max(brake, TURN_BRAKE * Math.min(1, (v - turnTop) / 2));
    WHEELS.forEach((w, i) => {
      if (w.steer) this.vehicle.setWheelSteering(i, this.steer);
      this.vehicle.setWheelEngineForce(i, w.drive ? engine : 0);
      this.vehicle.setWheelBrake(i, this.handbrake ? HANDBRAKE : brake);
    });
    this.vehicle.updateVehicle(dt);
  }

  /**
   * A three-wheeler tips over in a hard turn or a crash, and nothing can push it back: right it
   * where it lies (like a passer-by would) instead of leaving the player stuck.
   */
  private recover(dt: number) {
    const r = this.body.rotation();
    const p = this.body.translation();
    const upY = 1 - 2 * (r.x * r.x + r.z * r.z); // y of the body's local up axis
    this.flippedFor = upY < FLIP_UP && Math.abs(this.speed) < 2 ? this.flippedFor + dt : 0;
    if (this.flippedFor > FLIP_RESET || p.y < FALL_Y) {
      this.flippedFor = 0;
      const heading = this.heading; // before fwd is reused for the spot below
      this.placeAt(this.fwd.set(p.x, p.y < FALL_Y ? FLIP_LIFT : p.y - BODY_Y + FLIP_LIFT, p.z), heading);
    }
  }

  /** Record the body pose after each physics step (for interpolation). */
  capture() {
    this.prevPos.copy(this.currPos);
    this.prevRot.copy(this.currRot);
    const p = this.body.translation();
    const r = this.body.rotation();
    this.currPos.set(p.x, p.y, p.z);
    this.currRot.set(r.x, r.y, r.z, r.w);
    if (!this.captured) {
      this.prevPos.copy(this.currPos);
      this.prevRot.copy(this.currRot);
      this.captured = true;
    }
  }

  /**
   * Copy physics to the model, spin/steer wheels. Call once per frame after stepping.
   * alpha (0..1): how far between the last two physics steps this frame is. Blending the two
   * poses removes the stutter of a 60 Hz simulation on a faster (or uneven) display.
   */
  sync(night: number, alpha = 1) {
    this.group.quaternion.slerpQuaternions(this.prevRot, this.currRot, alpha);
    this.group.position.lerpVectors(this.prevPos, this.currPos, alpha).sub(this.bodyOffset.set(0, BODY_Y, 0).applyQuaternion(this.group.quaternion));
    WHEELS.forEach((w, i) => {
      const mesh = this.wheelMeshes[i];
      const len = this.vehicle.wheelSuspensionLength(i) ?? SUSPENSION_REST;
      const rest = this.wheelRest[i];
      mesh.position.set(rest.x, rest.y + SUSPENSION_REST - SAG - len, rest.z);
      mesh.rotation.set(this.vehicle.wheelRotation(i) ?? 0, w.steer ? (this.vehicle.wheelSteering(i) ?? 0) : 0, 0, 'YXZ');
    });
    this.headlight.emissiveIntensity = this.handbrake ? night * 0.3 : 0.5 + night * 2.5;
    this.tail.emissiveIntensity = this.throttle < 0 ? 3 : 0.4 + night;
  }

  /** Horizontal distance check from a world point (e.g. the player). */
  isNear(p: THREE.Vector3, radius: number) {
    const a = this.group.position;
    return Math.hypot(p.x - a.x, p.z - a.z) < radius;
  }

  /** Heading (yaw) of the auto in world space. */
  get heading() {
    const f = this.fwd.set(0, 0, 1).applyQuaternion(this.group.quaternion);
    return Math.atan2(f.x, f.z);
  }

  // ---------------------------------------------------------------------------------------
}

/**
 * Build the auto rickshaw's meshes into `group` (model space: ground y = 0, front +z).
 * Shared by the player's auto and traffic autos. Returns the parts that animate.
 */
export function buildAutoModel(group: THREE.Group, plateText = 'TN 09 AK 4521') {
const wheels: THREE.Object3D[] = [];
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf5c400, roughness: 0.22, metalness: 0.3 });
  const black = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.85 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd0d4d8, roughness: 0.25, metalness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fc4d6, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false });
  const seat = new THREE.MeshStandardMaterial({ color: 0x4a1418, roughness: 0.7 });
  const headlight = new THREE.MeshStandardMaterial({ color: 0xfffbe8, emissive: 0xfff0c0, emissiveIntensity: 0 });
  const tail = new THREE.MeshStandardMaterial({ color: 0xa00000, emissive: 0xff2000, emissiveIntensity: 0.4 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xff9800, emissive: 0x803000, emissiveIntensity: 0.3 });
  const plate = new THREE.MeshStandardMaterial({ map: plateTexture(plateText, 'commercial'), roughness: 0.5 });

  const rb = (w: number, h: number, d: number, r: number, x: number, y: number, z: number, rx = 0) =>
    new RoundedBoxGeometry(w, h, d, 3, r).rotateX(rx).translate(x, y, z);
  const bx = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) =>
    new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);
  const rod = (from: THREE.Vector3, to: THREE.Vector3, r: number) => {
    const len = from.distanceTo(to);
    const g = new THREE.CylinderGeometry(r, r, len, 6);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    return g.applyQuaternion(q).translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const parts: [THREE.BufferGeometry[], THREE.Material][] = [
    [[
      rb(1.32, 0.52, 1.15, 0.1, 0, 0.72, -0.7), // rear passenger tub
      rb(0.8, 1.0, 0.32, 0.1, 0, 0.86, 1.08, -0.12), // front cowl
      rb(0.22, 0.12, 0.6, 0.05, 0, 0.5, 0.98), // front mudguard
      bx(0.04, 0.26, 0.85, 0.61, 0.56, 0.28), // side skirts
      bx(0.04, 0.26, 0.85, -0.61, 0.56, 0.28),
      rb(1.4, 0.05, 0.12, 0.02, 0, 1.79, 0.9), // yellow canopy lip at the front
    ], yellow],
    [[
      bx(1.2, 0.1, 2.3, 0, 0.42, -0.05), // floor pan
      rb(1.42, 0.09, 2.1, 0.04, 0, 1.84, -0.15), // canvas roof
      rb(1.36, 0.78, 0.06, 0.03, 0, 1.43, -1.24), // rear canvas wall
      bx(0.04, 0.5, 0.62, 0.69, 1.55, -0.92), // rear side flaps
      bx(0.04, 0.5, 0.62, -0.69, 1.55, -0.92),
      rb(0.74, 0.1, 0.26, 0.03, 0, 1.33, 0.98), // dashboard
      bx(1.1, 0.06, 0.06, 0, 1.79, 0.98), // windscreen top bar
      rod(V(0.55, 1.3, 1.05), V(0.62, 1.8, 0.95), 0.025), // front pillars
      rod(V(-0.55, 1.3, 1.05), V(-0.62, 1.8, 0.95), 0.025),
      rod(V(0.66, 0.95, -0.22), V(0.68, 1.82, -0.22), 0.025), // middle pillars
      rod(V(-0.66, 0.95, -0.22), V(-0.68, 1.82, -0.22), 0.025),
      rod(V(0, 0.95, 0.95), V(0, 1.23, 0.6), 0.03), // steering column
      rod(V(0.17, 1.25, 0.6), V(0.3, 1.26, 0.59), 0.032), // grips (where the Driving pose's hands are)
      rod(V(-0.17, 1.25, 0.6), V(-0.3, 1.26, 0.59), 0.032),
    ], black],
    [[
      rod(V(-0.31, 1.25, 0.6), V(0.31, 1.25, 0.6), 0.018), // handlebar
      rb(0.62, 0.05, 0.05, 0.02, 0, 0.62, 1.29), // front bumper
      rb(1.3, 0.05, 0.05, 0.02, 0, 0.5, -1.33), // rear bumper
    ], chrome],
    [[bx(1.08, 0.5, 0.015, 0, 1.55, 1.0, -0.2)], glass],
    [[
      rb(0.5, 0.12, 0.42, 0.05, 0, 0.82, 0.36), // driver seat
      rb(0.5, 0.3, 0.08, 0.04, 0, 1.02, 0.12, -0.15), // driver backrest
      rb(1.18, 0.14, 0.46, 0.06, 0, 1.04, -0.78), // passenger bench
      rb(1.18, 0.46, 0.1, 0.05, 0, 1.33, -1.13, -0.1), // bench backrest
    ], seat],
    [[new THREE.CylinderGeometry(0.09, 0.09, 0.08, 16).rotateX(Math.PI / 2).translate(0, 1.08, 1.26)], headlight],
    [[bx(0.12, 0.08, 0.03, 0.55, 0.75, -1.29), bx(0.12, 0.08, 0.03, -0.55, 0.75, -1.29)], tail],
    [[bx(0.07, 0.05, 0.03, 0.3, 1.22, 1.24), bx(0.07, 0.05, 0.03, -0.3, 1.22, 1.24)], amber],
    [[bx(0.34, 0.11, 0.01, 0, 0.66, 1.27, -0.12), bx(0.34, 0.11, 0.01, 0, 0.66, -1.3).rotateY(Math.PI).translate(0, 0, -2.6)], plate],
  ];
  for (const [geos, mat] of parts) {
    const mesh = new THREE.Mesh(mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g))), mat);
    mesh.castShadow = mat !== glass;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Wheels: tyre + hub in one vertex-coloured mesh each (spun/steered every frame).
  const wb = new GeoBuilder();
  const spin = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
  wb.add(new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.13, 16), spin, new THREE.Color(0x111111));
  wb.add(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 8), spin, new THREE.Color(0x9aa0a6));
  const wheelGeo = wb.build();
  const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  for (const w of WHEELS) {
    const mesh = new THREE.Mesh(wheelGeo, wheelMat);
    mesh.position.set(w.x, WHEEL_RADIUS, w.z);
    mesh.castShadow = true;
    wheels.push(mesh);
    group.add(mesh);
  }
  return { headlight, tail, wheels, paint: yellow };
}
