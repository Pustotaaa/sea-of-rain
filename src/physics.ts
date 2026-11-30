import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { blockCenter, shipStats, SPECS, type Block } from './core.ts';
import type { Island } from './world.ts';

let initialization: Promise<void> | undefined;
export const initializePhysics = () => initialization ??= RAPIER.init();
const RAMP = new Float32Array([
  -.485, -.495, -.5, .485, -.495, -.5,
  -.485, -.495, .5, .485, -.495, .5,
  -.485, .50, -.5, .485, .50, -.5,
]);
export class ShipPhysics {
  readonly world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  readonly body: RAPIER.RigidBody;
  readonly settings = { buoyancy: 1, drag: .75, engineGain: 1.8, stabilization: 1 };
  private events = new RAPIER.EventQueue(true);
  private contacts = new Set<string>(); private terrainHandles = new Set<number>(); private shipHandles = new Set<number>();
  private chunks = new Map<string, RAPIER.Collider>(); private samples: { point: THREE.Vector3; capacity: number }[] = [];
  private constructionBlocks: Block[] = [];
  private accumulator = 0; private cargoMass = -1; private properties = shipStats([]);
  rebuilds = 0; grounded = false;
  constructor(position = { x: 0, y: -.4, z: 0 }, yaw = 0) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z).setRotation(q).setLinearDamping(.35).setAngularDamping(1.8).setCanSleep(false).setCcdEnabled(true));
    this.world.timestep = 1 / 60;
  }
  rebuild(blocks: Block[], cargoWeight = 0) {
    this.constructionBlocks = blocks;
    for (const handle of this.shipHandles) { const collider = this.world.getCollider(handle); if (collider) this.world.removeCollider(collider, true); }
    this.shipHandles.clear(); this.contacts.clear(); this.samples = [];
    for (const b of blocks) {
      const c = blockCenter(b), s = SPECS[b.type];
      const shape = b.type === 'stairs' ? RAPIER.ColliderDesc.convexHull(RAMP)! : RAPIER.ColliderDesc.cuboid(b.size / 2 - .015, .485, b.size / 2 - .015);
      if (b.type === 'stairs') shape.setRotation(new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -b.dir * Math.PI / 2));
      const collider = this.world.createCollider(shape.setTranslation(c.x, c.y, c.z).setMass(s.weight * b.size * b.size).setFriction(.45).setRestitution(0).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), this.body);
      this.shipHandles.add(collider.handle);
      if (b.y <= 0 || b.type === 'float') for (let x = 0; x < b.size; x++) for (let z = 0; z < b.size; z++) this.samples.push({ point: new THREE.Vector3(b.x + x, b.y + .5, b.z + z), capacity: (b.y < 0 ? .8 : b.y === 0 ? 3.6 : 0) + (b.type === 'float' ? 18 : 0) });
    }
    this.properties = shipStats(blocks, cargoWeight); this.cargoMass = -1; this.updateCargo(cargoWeight); this.body.recomputeMassPropertiesFromColliders(); this.rebuilds++;
  }
  updateCargo(weight: number) {
    const mass = weight * .025; if (mass === this.cargoMass) return; this.cargoMass = mass; this.properties = shipStats(this.constructionBlocks, weight);
    // Cargo lives near the centre of the hull. Geometry/inertia need rebuilding
    // only after construction; changing inventory only updates additional mass.
    this.body.setAdditionalMassProperties(mass, { x: 0, y: .55, z: 0 }, { x: mass, y: mass, z: mass }, { x: 0, y: 0, z: 0, w: 1 }, true);
    this.body.recomputeMassPropertiesFromColliders();
  }
  addIsland(island: Island) {
    for (const chunk of island.chunks) {
      if (this.chunks.has(chunk.key)) continue;
      const collider = this.world.createCollider(RAPIER.ColliderDesc.trimesh(chunk.mesh.positions, chunk.mesh.indices).setTranslation(island.center.x, island.center.y, island.center.z).setFriction(.45).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS));
      this.chunks.set(chunk.key, collider); this.terrainHandles.add(collider.handle);
    }
  }
  removeIsland(island: Island) {
    const removed = new Set<number>();
    for (const chunk of island.chunks) { const collider = this.chunks.get(chunk.key); if (!collider) continue; removed.add(collider.handle); this.terrainHandles.delete(collider.handle); this.world.removeCollider(collider, false); this.chunks.delete(chunk.key); }
    for (const pair of this.contacts) if (pair.split('/').some(handle => removed.has(Number(handle)))) this.contacts.delete(pair);
    this.grounded = this.contacts.size > 0;
  }
  step(dt: number, input: { throttle: number; steering: number; anchored: boolean }) {
    this.accumulator = Math.min(this.accumulator + dt, .1);
    while (this.accumulator >= 1 / 60) { this.integrate(input); this.world.step(this.events); this.accumulator -= 1 / 60; }
    this.events.drainCollisionEvents((a, b, started) => { const valid = this.shipHandles.has(a) && this.terrainHandles.has(b) || this.shipHandles.has(b) && this.terrainHandles.has(a); if (!valid) return; const key = [a, b].sort().join('/'); if (started) this.contacts.add(key); else this.contacts.delete(key); });
    this.grounded = this.contacts.size > 0;
  }
  private integrate(input: { throttle: number; steering: number; anchored: boolean }) {
    this.body.resetForces(true); this.body.resetTorques(true);
    const position = this.body.translation(), q = this.body.rotation(), velocity = this.body.linvel(), angular = this.body.angvel(), mass = Math.max(1, this.body.mass());
    const rotation = new THREE.Quaternion(q.x, q.y, q.z, q.w), forward = new THREE.Vector3(0, 0, -1).applyQuaternion(rotation); forward.y = 0; forward.normalize();
    for (const sample of this.samples) {
      const p = sample.point.clone().applyQuaternion(rotation).add(new THREE.Vector3(position.x, position.y, position.z)), immersion = THREE.MathUtils.clamp(.5 - p.y, 0, 1);
      if (immersion > 0) this.body.addForceAtPoint({ x: 0, y: sample.capacity * (9.81 * immersion * this.settings.buoyancy - velocity.y * 1.4), z: 0 }, p, true);
    }
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation);
    this.body.addTorque({ x: -up.z * mass * 9.81 * this.settings.stabilization - angular.x * mass * 2, y: 0, z: up.x * mass * 9.81 * this.settings.stabilization - angular.z * mass * 2 }, true);
    const speed = velocity.x * forward.x + velocity.z * forward.z;
    const target = input.anchored ? 0 : input.throttle * this.properties.topSpeed * (input.throttle < 0 ? .5 : 1);
    const drive = (target - speed) * mass * (input.anchored ? 6 : this.settings.engineGain);
    this.body.addForce({ x: forward.x * drive - velocity.x * mass * this.settings.drag, y: 0, z: forward.z * drive - velocity.z * mass * this.settings.drag }, true);
    const turn = input.anchored ? 0 : input.steering * this.properties.turnRate * Math.max(.25, Math.min(1, Math.abs(speed) / 2));
    this.body.addTorque({ x: 0, y: (turn - angular.y) * mass * 6, z: 0 }, true);
  }
  sync(object: THREE.Object3D) { const p = this.body.translation(), q = this.body.rotation(); object.position.set(p.x, p.y, p.z); object.quaternion.set(q.x, q.y, q.z, q.w); }
  get yaw() { const q = this.body.rotation(); return new THREE.Euler().setFromQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w), 'YXZ').y; }
  get speed() { const q = this.body.rotation(), forward = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)), v = this.body.linvel(); return v.x * forward.x + v.z * forward.z; }
  get mass() { return this.body.mass(); }
  get centerOfMass() { return this.body.localCom(); }
  get colliderCount() { return this.shipHandles.size; }
  get terrainColliderCount() { return this.chunks.size; }
  dispose() { this.events.free(); this.world.free(); }
}
