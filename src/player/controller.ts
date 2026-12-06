import RAPIER from '@dimforge/rapier3d';
import * as THREE from 'three';
import { Animator } from '../characters/animator';
import type { CharacterAsset } from '../characters/catalog';
import type { Input } from '../core/input';

const RADIUS = 0.35;
const HALF_HEIGHT = 0.5; // half of the straight middle part; total height = 2 * (0.5 + 0.35) = 1.7 m
const SKIN = 0.05; // character-controller gap: the capsule hovers this far above the ground
/** Capsule centre height above the feet. */
export const CAPSULE_LIFT = HALF_HEIGHT + RADIUS + SKIN;
const WALK_SPEED = 2; // m/s
const RUN_SPEED = 6;
const JUMP_SPEED = 6;
const JUMP_BUFFER = 0.15; // s a Space press is remembered, so a press just before landing still jumps
const COYOTE_TIME = 0.1; // s after walking off an edge you can still jump (presses feel forgiving)
const GRAVITY = 20; // stronger than 9.81 so jumps feel snappy
const ACCEL = 10; // higher = reaches target speed faster
const DECEL = 12;
const TURN_RATE = 12;
const LEAN_MAX = 0.16; // rad of body lean into a turn at speed
const LEAN_PER = 0.035; // lean per (rad/s of turning x m/s of speed)
const LEAN_RATE = 8;
const HEAD_MAX = 0.9; // rad the head turns towards where the camera looks
const HEAD_RATE = 5;

// Animation tuning. Clip speeds = how fast the Mixamo clip travelled before root motion was
// stripped (walk: 1.68 m in 1.03 s, run: 3.42 m in 0.63 s); playback scales to match real speed.
const CLIP_SPEED = { walk: 1.63, run: 5.4 };
const RUN_ABOVE = (WALK_SPEED + RUN_SPEED) / 2;
const MOVE_ABOVE = 0.2;
const JUMP_START = 0.62; // s into the Mixamo Jump clip, just before the feet leave the ground
const FALL_AFTER = 0.15; // s airborne (without jumping) before the fall pose kicks in
const HARD_LANDING = 0.7; // s in the air before landing becomes a crouch (Jumping Down's landing)
const FALL_LAND_AT = 1.6; // s into the Jumping Down clip where the feet hit the ground
const LAND_TIME = 0.7; // s the landing crouch roots you to the spot
/** Scratch target for the per-step kinematic move (no object per physics step). */
const STEP_TO = new THREE.Vector3();

/**
 * Third-person walker: Rapier kinematic capsule (invisible collider) + KinematicCharacterController
 * (slides along walls, climbs steps/slopes). We own velocity and gravity; the animated model
 * follows the capsule.
 *
 * Modes: normal input; `walkTo()` (scripted approach, e.g. to the auto); `away` (the body is
 * somewhere else, e.g. driving: physics off, the Ride owns the model and its animation).
 */
export class PlayerController {
  /** Follows the capsule; turns to face movement. */
  readonly mesh = new THREE.Group();
  /** The hero, feet at its origin. Re-parented by Ride while in the auto. */
  readonly model = new THREE.Group();
  readonly animator: Animator;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  /** Capsule centre in world space (or the auto's position while driving). */
  readonly position = new THREE.Vector3();

  private readonly ctrl: RAPIER.KinematicCharacterController;
  private readonly vel = new THREE.Vector3();
  private readonly wish = new THREE.Vector3();
  private grounded = false;
  private moveSpeed = 0; // actual horizontal speed after collisions (drives animation)
  private jumpBuffer = 0; // s left on a remembered jump press
  private sinceGrounded = 0; // s since the feet last touched the ground
  private jumped = false;
  private airTime = 0;
  private walkTarget: THREE.Vector3 | null = null;
  private talkTime = 0;
  private talkYaw = 0;
  // Melee: a one-shot action clip (punch, swing, kick) that owns the body for `actionT` seconds.
  private actionT = 0;
  private actionElapsed = 0;
  private lunge: { speed: number; from: number; to: number } | null = null;
  /** Holding block (right mouse): guard pose, can't move, takes less damage. */
  blocking = false;
  /** False when too hungry to run. */
  canRun = true;
  private lean = 0;
  private headYaw = 0;
  private camYaw = 0;
  private readonly head: THREE.Object3D | null;
  private readonly neck: THREE.Object3D | null;
  private readonly lookQ = new THREE.Quaternion();
  private readonly parentQ = new THREE.Quaternion();
  private readonly parentInv = new THREE.Quaternion();
  private static readonly UP = new THREE.Vector3(0, 1, 0);
  /** Walking / running speed multiplier (wading through flood water). */
  speedScale = 1;
  private away = false;
  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();

  constructor(world: RAPIER.World, scene: THREE.Scene, spawn: THREE.Vector3, hero: CharacterAsset) {
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y, spawn.z),
    );
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(HALF_HEIGHT, RADIUS), this.body);

    this.ctrl = world.createCharacterController(SKIN);
    this.ctrl.enableAutostep(0.4, 0.2, true);
    this.ctrl.enableSnapToGround(0.3);
    this.ctrl.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(45));
    // Walking into a vehicle gives it a (person-sized) shove.
    this.ctrl.setApplyImpulsesToDynamicBodies(true);
    this.ctrl.setCharacterMass(80);

    this.model.add(hero.scene);
    this.attachModel();
    scene.add(this.mesh);
    this.animator = new Animator(hero.scene, hero.clips);
    this.animator.play('idle', { fade: 0 });
    this.head = hero.scene.getObjectByName('Head') ?? null;
    this.neck = hero.scene.getObjectByName('Neck') ?? null;
    this.position.copy(spawn);
    this.prevPos.copy(spawn);
    this.currPos.copy(spawn);
  }

  /** Horizontal speed the player is trying to move at (m/s). */
  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  /** True while the player can walk around (not in the auto or a cutscene). */
  /**
   * Hold a looping clip and face `yaw` (e.g. pushing the auto). The clip plays at a rate matched
   * to how fast you're actually moving, so standing still holds the pose.
   */
  pose: { clip: string; yaw: number; clipSpeed: number } | null = null;
  /** Standing still: the ready stance with the lathi out, the relaxed idle otherwise (set by Melee). */
  idleClip = 'idle';
  /** Standing still: turn to face this yaw (cutscenes: face whoever you're talking to). */
  faceYaw: number | null = null;

  get onFoot() {
    return !this.away;
  }

  /** Put the model back on the capsule (feet on the ground). */
  attachModel() {
    this.mesh.add(this.model);
    this.model.position.set(0, -CAPSULE_LIFT, 0);
    this.model.rotation.set(0, 0, 0);
  }

  /** away = true: no physics, no input; collider off. The caller owns model + animation. */
  setAway(away: boolean) {
    this.away = away;
    this.collider.setEnabled(!away);
    this.walkTarget = null;
    this.vel.set(0, 0, 0);
    this.moveSpeed = 0;
  }

  /** Teleport the capsule so the feet stand at `feet`, facing `yaw`. */
  placeAt(feet: THREE.Vector3, yaw: number) {
    this.body.setTranslation({ x: feet.x, y: feet.y + CAPSULE_LIFT, z: feet.z }, true);
    this.position.set(feet.x, feet.y + CAPSULE_LIFT, feet.z);
    this.prevPos.copy(this.position);
    this.currPos.copy(this.position);
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = yaw;
  }

  /** Scripted walk to a point (null = back to player control). */
  walkTo(target: THREE.Vector3 | null) {
    this.walkTarget = target;
  }

  /** Talking gesture facing `yaw` for `seconds`; any movement key cancels it. */
  /**
   * Play a one-shot action clip (punch / stick swing / kick) for `seconds`, rooted to the spot,
   * optionally lunging forward between `lunge.from` and `lunge.to` seconds. False if busy.
   */
  playAction(clip: string, seconds: number, lunge: { speed: number; from: number; to: number } | null = null, speed = 1) {
    if (this.away || this.actionT > 0 || !this.grounded) return false;
    this.actionT = seconds;
    this.actionElapsed = 0;
    this.lunge = lunge;
    this.talkTime = 0;
    this.animator.play(clip, { once: true, fade: 0.08 });
    this.animator.setSpeed(speed);
    return true;
  }

  /**
   * Force a full-body clip for `seconds` (falling down, kneeling for arrest, a hit flinch),
   * cutting off whatever was playing. `then` chains a looping clip after it.
   */
  forceAction(clip: string, seconds: number, then?: string, speed = 1) {
    this.actionT = seconds;
    this.actionElapsed = 0;
    this.lunge = null;
    this.talkTime = 0;
    this.animator.play(clip, { once: true, fade: 0.1, then });
    this.animator.setSpeed(speed);
  }

  /** In the middle of an attack. */
  get acting() {
    return this.actionT > 0;
  }

  talk(yaw: number, seconds: number) {
    this.talkYaw = yaw;
    this.talkTime = seconds;
  }

  /** Read input once per frame. */
  handleInput(input: Input, cameraYaw: number) {
    this.camYaw = cameraYaw;
    if (this.away) return;
    if (this.walkTarget) {
      this.wish.set(this.walkTarget.x - this.position.x, 0, this.walkTarget.z - this.position.z);
      const d = this.wish.length();
      this.wish.multiplyScalar(d > 0.05 ? WALK_SPEED / d : 0);
      return;
    }
    const f = Number(input.isDown('KeyW')) - Number(input.isDown('KeyS'));
    const r = Number(input.isDown('KeyD')) - Number(input.isDown('KeyA'));
    if (f || r) this.talkTime = 0;
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    // Camera-relative: forward = (-sin, 0, -cos), right = (cos, 0, -sin).
    this.wish.set(r * cos - f * sin, 0, -r * sin - f * cos);
    if (this.wish.lengthSq() > 1) this.wish.normalize();
    const running = this.canRun && (input.isDown('ShiftLeft') || input.isDown('ShiftRight'));
    this.wish.multiplyScalar((running ? RUN_SPEED : WALK_SPEED) * this.speedScale);
    if (input.wasPressed('Space')) this.jumpBuffer = JUMP_BUFFER;
    // Attacking or blocking: stand your ground (a kick lunges forward along the facing).
    if (this.actionT > 0 || this.blocking) {
      const l = this.lunge;
      const t = this.actionElapsed;
      const yaw = this.mesh.rotation.y;
      const lungeSpeed = l && t >= l.from && t <= l.to ? l.speed : 0;
      this.wish.set(Math.sin(yaw) * lungeSpeed, 0, Math.cos(yaw) * lungeSpeed);
      this.jumpBuffer = 0;
    }
  }

  /** One physics step of movement. Call BEFORE world.step(). */
  step(dt: number) {
    if (this.away) return;
    // Exponential smoothing = frame-rate independent acceleration/deceleration.
    const k = 1 - Math.exp(-(this.wish.lengthSq() > 0 ? ACCEL : DECEL) * dt);
    this.vel.x += (this.wish.x - this.vel.x) * k;
    this.vel.z += (this.wish.z - this.vel.z) * k;

    // A press stays valid briefly (JUMP_BUFFER) and right after an edge (COYOTE_TIME), but only
    // once per airtime: firing sets sinceGrounded past the window so it can't fire twice.
    if (this.jumpBuffer > 0 && !this.jumped && (this.grounded || this.sinceGrounded < COYOTE_TIME)) {
      this.vel.y = JUMP_SPEED;
      this.jumped = true;
      this.jumpBuffer = 0;
      this.sinceGrounded = COYOTE_TIME;
    } else {
      this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    }
    this.vel.y -= GRAVITY * dt;

    const desiredY = this.vel.y * dt;
    this.ctrl.computeColliderMovement(this.collider, { x: this.vel.x * dt, y: desiredY, z: this.vel.z * dt });
    const move = this.ctrl.computedMovement();
    this.grounded = this.ctrl.computedGrounded();
    this.sinceGrounded = this.grounded ? 0 : this.sinceGrounded + dt;
    // Smoothed so brushing along a wall doesn't flicker between walk and idle.
    const actual = dt > 0 ? Math.hypot(move.x, move.z) / dt : 0;
    this.moveSpeed += (actual - this.moveSpeed) * (1 - Math.exp(-15 * dt));
    if (this.grounded && this.vel.y < 0) this.vel.y = 0;
    if (desiredY > 0 && move.y < desiredY * 0.5) this.vel.y = 0; // bumped head

    const t = this.body.translation();
    this.body.setNextKinematicTranslation(STEP_TO.set(t.x + move.x, t.y + move.y, t.z + move.z));
  }

  /** Record the capsule position after each physics step (for interpolation). */
  capture() {
    const t = this.body.translation();
    this.prevPos.copy(this.currPos);
    this.currPos.set(t.x, t.y, t.z);
  }

  /**
   * Sync the model to physics, face the movement direction, pick the animation. Once per frame.
   * alpha blends the last two physics steps so walking is smooth on any refresh rate.
   */
  sync(dt: number, alpha = 1) {
    if (this.away) {
      this.animator.update(dt);
      return;
    }
    this.position.lerpVectors(this.prevPos, this.currPos, alpha);
    this.mesh.position.copy(this.position);

    const speed = this.moveSpeed; // pressing into a wall = idle, not running on the spot
    let faceYaw: number | null = null;
    if (this.pose) faceYaw = this.pose.yaw;
    else if (this.speed > 0.3) faceYaw = Math.atan2(this.vel.x, this.vel.z);
    else if (this.talkTime > 0) faceYaw = this.talkYaw;
    else if (this.faceYaw !== null) faceYaw = this.faceYaw;
    let turnRate = 0;
    if (faceYaw !== null) {
      const delta = Math.atan2(Math.sin(faceYaw - this.mesh.rotation.y), Math.cos(faceYaw - this.mesh.rotation.y));
      const step = delta * (1 - Math.exp(-TURN_RATE * dt));
      this.mesh.rotation.y += step;
      turnRate = dt > 0 ? step / dt : 0;
    }
    // Lean into turns like a person does (roll about the forward axis), more when running.
    const wantLean = THREE.MathUtils.clamp(-turnRate * speed * LEAN_PER, -LEAN_MAX, LEAN_MAX);
    this.lean += (wantLean - this.lean) * (1 - Math.exp(-LEAN_RATE * dt));
    this.model.rotation.z = this.actionT > 0 ? 0 : this.lean;

    this.talkTime -= dt;
    if (this.grounded && this.airTime > HARD_LANDING && this.actionT <= 0) {
      // Long drop: land in a crouch and get up (rooted for a moment).
      this.actionT = LAND_TIME;
      this.actionElapsed = 0;
      this.lunge = null;
      this.animator.play('fall', { once: true, startAt: FALL_LAND_AT, fade: 0.06 });
    }
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    if (this.grounded) this.jumped = false;
    if (this.actionT > 0) {
      // The attack clip is already playing; just let it run.
      this.actionT -= dt;
      this.actionElapsed += dt;
      if (this.actionT <= 0) this.lunge = null;
    } else if (this.blocking) {
      this.animator.play('block', { fade: 0.15 });
    } else if (this.jumped || this.airTime > FALL_AFTER) {
      this.animator.play('jump', { once: true, startAt: JUMP_START });
    } else if (this.pose) {
      this.animator.play(this.pose.clip, { fade: 0.25 });
      this.animator.setSpeed(THREE.MathUtils.clamp(speed / this.pose.clipSpeed, 0.1, 1.5));
    } else if (speed > MOVE_ABOVE) {
      // Walk and run blended by speed (no pop between them), cycles matched to ground speed.
      const w = THREE.MathUtils.smoothstep(speed, WALK_SPEED * 1.05, RUN_ABOVE + 0.8);
      this.animator.locomotion('walk', 'run', w, THREE.MathUtils.clamp(speed / CLIP_SPEED.walk, 0.5, 2), speed / CLIP_SPEED.run);
    } else if (this.talkTime > 0) {
      this.animator.play('talk');
    } else {
      this.animator.play(this.idleClip);
    }
    this.animator.update(dt);
    this.lookAround(dt, speed);
  }

  /** Turn head and neck towards where the camera is looking (on top of the animation). */
  private lookAround(dt: number, speed: number) {
    if (!this.head || !this.neck) return;
    // Camera forward yaw is cameraYaw + PI (see handleInput); the body faces mesh.rotation.y.
    const rel = Math.atan2(Math.sin(this.camYaw + Math.PI - this.mesh.rotation.y), Math.cos(this.camYaw + Math.PI - this.mesh.rotation.y));
    const busy = this.actionT > 0 || this.blocking || speed > RUN_ABOVE;
    const want = busy || Math.abs(rel) > 2.4 ? 0 : THREE.MathUtils.clamp(rel, -HEAD_MAX, HEAD_MAX);
    this.headYaw += (want - this.headYaw) * (1 - Math.exp(-HEAD_RATE * dt));
    if (Math.abs(this.headYaw) < 0.005) return;
    for (const [bone, share] of [[this.neck, 0.4], [this.head, 0.6]] as const) {
      bone.parent!.getWorldQuaternion(this.parentQ);
      this.parentInv.copy(this.parentQ).invert();
      this.lookQ.setFromAxisAngle(PlayerController.UP, this.headYaw * share);
      bone.quaternion.premultiply(this.parentInv.multiply(this.lookQ).multiply(this.parentQ));
    }
  }
}
