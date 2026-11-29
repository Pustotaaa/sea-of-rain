import * as THREE from 'three';

/** A shoulder camera with a boom that retracts before solid objects. */
export class SoulCamera {
  private initialized = false;
  private collisionRay = new THREE.Raycaster();
  constructor(private camera: THREE.PerspectiveCamera, private obstacles: () => THREE.Object3D[], private groundAt: (x: number, z: number) => number) {}

  reset() { this.initialized = false; }

  update(soul: THREE.Vector3, yaw: number, pitch: number, dt: number) {
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(rotation);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(rotation);
    const pivot = soul.clone().add(new THREE.Vector3(0, .3, 0));
    const desired = pivot.clone().addScaledVector(forward, -5.5).addScaledVector(right, .8).add(new THREE.Vector3(0, .45, 0));
    const offset = desired.clone().sub(pivot), distance = offset.length();
    this.collisionRay.set(pivot, offset.normalize()); this.collisionRay.near = .3; this.collisionRay.far = distance + .25;
    const obstacles = this.obstacles(); for (const object of obstacles) object.updateWorldMatrix(true, true);
    const collision = this.collisionRay.intersectObjects(obstacles, true)[0];
    const obstructed = !!collision && collision.distance < distance + .25;
    if (obstructed) desired.copy(pivot).addScaledVector(offset, Math.max(.35, collision.distance - .3));
    desired.y = Math.max(desired.y, .45, this.groundAt(desired.x, desired.z) + .35);
    if (!this.initialized || obstructed) this.camera.position.copy(desired);
    else this.camera.position.lerp(desired, 1 - Math.exp(-dt * 12));
    this.initialized = true;
    // Clamp the smoothed position too, including when the soul climbs a shore.
    this.camera.position.y = Math.max(this.camera.position.y, .45, this.groundAt(this.camera.position.x, this.camera.position.z) + .35);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(soul.clone().addScaledVector(forward, 8));
    this.camera.updateMatrixWorld();
  }
}

export class ShipCamera {
  private orbit = Math.atan2(9, 16);
  private elevation = Math.atan2(9, Math.hypot(9, 16));
  private readonly distance = Math.hypot(9, 9, 16);
  private readonly target = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();

  constructor(private camera: THREE.PerspectiveCamera, private groundAt: (x: number, z: number) => number) {}

  rotate(dx: number, dy: number) {
    this.orbit = THREE.MathUtils.euclideanModulo(this.orbit - dx * .0024, Math.PI * 2);
    this.elevation = THREE.MathUtils.clamp(this.elevation + dy * .0024, .09, 1.32);
  }

  update(ship: THREE.Vector3, heading: number, dt: number) {
    this.target.copy(ship).addScaledVector(THREE.Object3D.DEFAULT_UP, 1.6);
    const angle = heading + this.orbit;
    const horizontal = Math.cos(this.elevation) * this.distance;
    this.offset.set(Math.sin(angle) * horizontal, Math.sin(this.elevation) * this.distance, Math.cos(angle) * horizontal);
    this.offset.add(this.target);
    this.camera.position.lerp(this.offset, 1 - Math.exp(-dt * 10));
    const { x, z } = this.camera.position;
    this.camera.position.y = Math.max(this.camera.position.y, .6, this.groundAt(x, z) + .45);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.target);
  }
}

/** Keep action reach attached to the soul rather than to the camera boom. */
export function setSoulAimRay(ray: THREE.Raycaster, camera: THREE.Camera, soul: THREE.Vector3, reach = 8) {
  camera.updateMatrixWorld(); ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  const offset = soul.clone().sub(camera.position);
  ray.near = Math.max(.05, offset.dot(ray.ray.direction) - .45);
  ray.far = offset.length() + reach;
}

export function withinSoulReach(point: THREE.Vector3, soul: THREE.Vector3, reach = 8) { return point.distanceToSquared(soul) <= reach * reach; }
