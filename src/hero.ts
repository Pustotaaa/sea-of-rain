import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import type { ShipPhysics } from './physics.ts';
import { OCEAN_LEVEL } from './lighting.ts';

const CAPSULE_RADIUS = .27;
const CAPSULE_HALF_HEIGHT = .08;
const COLLISION_GAP = .025;
export const HERO_FOOT_OFFSET = CAPSULE_RADIUS + CAPSULE_HALF_HEIGHT + COLLISION_GAP;
export const HERO_WATER_CONTACT_HEIGHT = OCEAN_LEVEL + CAPSULE_RADIUS + CAPSULE_HALF_HEIGHT;

const GRAVITY = 16;
const JUMP_SPEED = 7.4;
const WALK_SPEED = 4.2;
const RUN_SPEED = 6.1;
const JUMP_BUFFER = .12;
const COYOTE_TIME = .085;
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };

export class HeroController {
  private capsule: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private enabled = true;
  private alive = true;
  private jumpTimer = 0;
  private groundTimer = 0;
  private deckPosition?: Vector3;
  verticalVelocity = 0;
  grounded = false;
  get aboard() { return this.deckPosition !== undefined; }

  constructor(
    private physics: ShipPhysics,
    readonly position: Vector3,
    private onWaterContact: () => void = () => {},
  ) {
    const world = physics.world;
    // Rapier's character controller sweeps this capsule through the world.
    // The collider itself must not impart forces to the boat or push it aside.
    this.capsule = world.createCollider(
      RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS)
        .setTranslation(position.x, position.y, position.z)
        .setSensor(true),
    );
    this.controller = world.createCharacterController(COLLISION_GAP);
    this.controller.enableSnapToGround(.12);
    this.controller.enableAutostep(.23, .15, false);
    this.controller.setMaxSlopeClimbAngle(Math.PI * .29);
    this.controller.setMinSlopeSlideAngle(Math.PI / 3);
  }

  jump() {
    if (this.enabled && this.alive) this.jumpTimer = JUMP_BUFFER;
  }

  setEnabled(enabled: boolean) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.capsule.setEnabled(enabled);
    this.teleport(this.position);
  }

  teleport(position: Vector3) {
    this.position.copy(position);
    this.capsule.setTranslation(this.position);
    this.verticalVelocity = 0;
    this.grounded = false;
    this.jumpTimer = 0;
    this.groundTimer = 0;
    this.deckPosition = undefined;
  }

  step(dt: number, direction: Vector3, sprint: boolean) {
    if (!this.enabled || !this.alive || dt <= 0) return;
    const shipPosition = this.physics.body.translation();
    const q = this.physics.body.rotation();
    const shipRotation = new Quaternion(q.x, q.y, q.z, q.w);
    if (this.deckPosition) {
      const d = this.deckPosition.clone().applyQuaternion(shipRotation).add(shipPosition).sub(this.position);
      if (d.lengthSq() > 1e-8) {
        // The ship's rotation and translation have already happened this frame.
        // Preserve the deck-relative position, with a separate sweep for terrain.
        this.controller.computeColliderMovement(this.capsule, d, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined,
          (collider) => collider.parent()?.handle !== this.physics.body.handle);
        this.applyMovement(this.controller.computedMovement());
      }
    }
    // Bound each query to prevent a slow render frame from producing a large
    // gravity impulse; the world and ship have already stepped for this frame.
    const count = Math.ceil(dt / (1 / 60));
    for (let i = 0; i < count; i++) {
      if (this.position.y <= HERO_WATER_CONTACT_HEIGHT) { this.dieInWater(); return; }
      this.move(dt / count, direction, sprint);
    }
    if (this.position.y <= HERO_WATER_CONTACT_HEIGHT) { this.dieInWater(); return; }
    this.deckPosition = undefined;
    if (this.grounded) {
      const surface = this.physics.world.castRay(new RAPIER.Ray(this.position, { x: 0, y: -1, z: 0 }), HERO_FOOT_OFFSET + .07, false, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
      if (surface?.collider.parent()?.handle === this.physics.body.handle) {
        this.deckPosition = this.position.clone().sub(shipPosition).applyQuaternion(shipRotation.invert());
      }
    }
  }

  private dieInWater() {
    this.alive = false;
    this.grounded = false;
    this.deckPosition = undefined;
    this.capsule.setEnabled(false);
    this.onWaterContact();
  }

  private move(dt: number, direction: Vector3, sprint: boolean) {
    if (this.grounded) this.groundTimer = COYOTE_TIME;
    else this.groundTimer = Math.max(0, this.groundTimer - dt);
    if (this.jumpTimer > 0 && this.groundTimer > 0) {
      this.verticalVelocity = JUMP_SPEED;
      this.groundTimer = 0;
      this.jumpTimer = 0;
      this.grounded = false;
    }
    this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    this.verticalVelocity = Math.max(-24, this.verticalVelocity - GRAVITY * dt);

    const length = Math.hypot(direction.x, direction.z);
    const speed = length > 0 ? (sprint ? RUN_SPEED : WALK_SPEED) * dt / length : 0;
    const desired = { x: direction.x * speed, y: this.verticalVelocity * dt, z: direction.z * speed };
    this.controller.computeColliderMovement(this.capsule, desired, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    const movement = this.controller.computedMovement();
    this.grounded = desired.y <= 0 && this.controller.computedGrounded();
    if (this.grounded || (desired.y > 0 && movement.y < desired.y - .001)) this.verticalVelocity = 0;

    this.applyMovement(movement);
  }

  private applyMovement(movement: { x: number; y: number; z: number }) {
    this.position.add(movement);
    this.capsule.setTranslation(this.position);
  }

  overlapsBlock(center: Vector3, size: number) {
    if (!this.enabled || !this.alive) return false;
    const block = new RAPIER.Cuboid(size / 2 - .015, .485, size / 2 - .015);
    return this.capsule.shape.intersectsShape(this.position, UPRIGHT, block, center, this.physics.body.rotation());
  }

  dispose() {
    this.physics.world.removeCharacterController(this.controller);
    this.physics.world.removeCollider(this.capsule, false);
  }
}
