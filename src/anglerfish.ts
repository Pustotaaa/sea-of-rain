import * as THREE from 'three';
import { mat } from './models.ts';
import { paletteGlow, paletteMaterial } from './palette.ts';

export const ANGLER_WAIT = 30;
const PURSUIT_SPEED = .85;
const DISTANCE_LIMIT = 55;
const FOLLOW_DISTANCE = 9;
const TAU = Math.PI * 2;

export class Anglerfish {
  readonly group = new THREE.Group();
  private readonly tail = new THREE.Group();
  private readonly lure = new THREE.Group();
  private readonly light = new THREE.PointLight(0xffc580, 0, 20, 2);
  private readonly stopPosition = new THREE.Vector2();
  private readonly target = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly step = new THREE.Vector3();
  private idle = 0;
  private swimTime = 0;
  private initialized = false;

  constructor(scene: THREE.Scene, private isWater: (x: number, z: number) => boolean) {
    const bodyMaterial = mat(0x273947), finMaterial = mat(0x31465a);
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), bodyMaterial);
    body.scale.set(2.1, 1.65, 3.35);
    this.group.add(body);
    const jaw = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), bodyMaterial);
    jaw.scale.set(1.68, .55, 1.12);
    jaw.position.set(0, -.72, -2.52);
    this.group.add(jaw);
    const mouth = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), mat(0x070911));
    mouth.scale.set(1.43, .58, .68);
    mouth.position.set(0, -.29, -2.84);
    this.group.add(mouth);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.IcosahedronGeometry(.2), paletteMaterial('lantern', 1.05, .8));
      eye.position.set(side * 1.66, .52, -1.75);
      this.group.add(eye);
      const fin = new THREE.Mesh(new THREE.ConeGeometry(.8, 2.6, 3), finMaterial);
      fin.position.set(side * 2.1, -.35, .18);
      fin.rotation.set(.35, 0, -side * 1.13);
      fin.scale.set(1, 1, .65);
      this.group.add(fin);
    }
    const teeth = new THREE.ConeGeometry(.095, .38, 5);
    for (let i = -3; i <= 3; i++) {
      const tooth = new THREE.Mesh(teeth, mat(0xd9c9a1));
      tooth.position.set(i * .33, .08 - Math.abs(i) * .024, -3.32 + Math.abs(i) * .025);
      tooth.rotation.z = Math.PI + i * .07;
      this.group.add(tooth);
    }
    this.tail.position.z = 2.45;
    const peduncle = new THREE.Mesh(new THREE.ConeGeometry(.84, 2.1, 7), bodyMaterial);
    peduncle.position.z = .86;
    peduncle.rotation.x = Math.PI / 2;
    this.tail.add(peduncle);
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.ConeGeometry(.68, 1.9, 3), finMaterial);
      fin.position.set(0, side * .65, 2.3);
      fin.rotation.x = side === 1 ? .65 : Math.PI - .65;
      fin.scale.x = .42;
      this.tail.add(fin);
    }
    this.group.add(this.tail);

    this.lure.position.set(0, .84, -1.55);
    const stem = new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3(0, 2.25, -.35),
      new THREE.Vector3(0, 2.48, -2.3), new THREE.Vector3(0, 1.55, -3)]);
    const stalk = new THREE.Mesh(new THREE.TubeGeometry(stem, 12, .095, 6), finMaterial);
    this.lure.add(stalk);
    const lantern = new THREE.Mesh(new THREE.IcosahedronGeometry(.38, 1), paletteMaterial('lantern', 2.6, 1.8));
    lantern.position.copy(stem.getPoint(1));
    this.lure.add(lantern);
    const halo = paletteGlow('lantern', 4.5);
    halo.position.copy(lantern.position);
    this.light.position.copy(lantern.position);
    this.lure.add(halo, this.light);
    this.group.add(this.lure);
    this.group.visible = false;
    scene.add(this.group);
  }

  update(dt: number, ship: THREE.Vector3, yaw: number) {
    const dx = ship.x - this.stopPosition.x, dz = ship.z - this.stopPosition.y;
    if (!this.initialized || dx * dx + dz * dz > .75 ** 2) {
      this.stopPosition.set(ship.x, ship.z);
      this.idle = 0;
      this.initialized = true;
    }
    if (!this.group.visible) {
      this.idle += dt;
      if (this.idle + 1e-9 < ANGLER_WAIT) return false;
      let spawned = false;
      for (let i = 0; i < 12; i++) {
        const angle = yaw + i * TAU / 12;
        const x = ship.x + Math.sin(angle) * 24, z = ship.z + Math.cos(angle) * 24;
        if (!this.isWater(x, z)) continue;
        this.group.position.set(x, -1, z);
        this.group.rotation.y = angle;
        this.group.visible = spawned = true;
        this.light.intensity = 270;
        break;
      }
      if (!spawned) return false;
      this.swimTime = 0;
      return true;
    }

    const position = this.group.position;
    this.target.set(ship.x, position.y, ship.z);
    this.direction.subVectors(this.target, position);
    const distance = this.direction.length();
    if (distance > DISTANCE_LIMIT) {
      this.group.visible = false;
      this.light.intensity = 0;
      this.idle = 0;
      this.stopPosition.set(ship.x, ship.z);
      return false;
    }
    if (distance > FOLLOW_DISTANCE) {
      this.direction.multiplyScalar(1 / distance);
      const heading = Math.atan2(-this.direction.x, -this.direction.z);
      for (const offset of [0, .65, -.65, 1.25, -1.25]) {
        const angle = heading + offset;
        this.step.set(-Math.sin(angle), 0, -Math.cos(angle));
        const clearance = Math.min(5, distance - FOLLOW_DISTANCE);
        if (!this.isWater(position.x + this.step.x * clearance, position.z + this.step.z * clearance)) continue;
        position.addScaledVector(this.step, Math.min(distance - FOLLOW_DISTANCE, PURSUIT_SPEED * dt));
        const turn = THREE.MathUtils.euclideanModulo(angle - this.group.rotation.y + Math.PI, TAU) - Math.PI;
        this.group.rotation.y += turn * (1 - Math.exp(-dt * 1.5));
        break;
      }
    }
    this.swimTime += dt;
    position.y = -.82 + Math.sin(this.swimTime * 1.05) * .22;
    this.tail.rotation.y = Math.sin(this.swimTime * 2.25) * .36;
    this.lure.rotation.z = Math.sin(this.swimTime * 1.6) * .1;
    this.light.intensity = 270 + Math.sin(this.swimTime * 5) * 26;
    return false;
  }
}
