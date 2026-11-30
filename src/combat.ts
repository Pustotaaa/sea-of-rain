import * as THREE from 'three';
import { blockCenter, SPECS, type Block, type BlockType } from './core.ts';
import { cubeGeo, mat, skeleton, line } from './models.ts';
import { disposeObject } from './world.ts';
import { ShipGrid } from './ship-grid.ts';
import { sceneColors } from './palette.ts';
import { skiff } from './skiff.ts';

type Enemy = { group: THREE.Group; rider: THREE.Group; oars: THREE.Group[]; hp: number; maxHp: number; speed: number; attack: number; burn: number; kind: string; phase: number; bar: THREE.Mesh };
type AimTarget = { enemy: Enemy; point: THREE.Vector3 };
type WeaponAim = { yaw: number; target?: Enemy };
type Shot = { mesh: THREE.Mesh; start: THREE.Vector3; target: Enemy; progress: number; duration: number; damage: number; fire: boolean; aoe: boolean };
type Fragment = { mesh: THREE.Mesh; velocity: THREE.Vector3; life: number };
const FULL_TURN = Math.PI * 2;
const TURN_SPEED = FULL_TURN / 5;
const MUZZLES: Partial<Record<BlockType, [number, number, number]>> = {
  turret: [.16, .46, -.94], ballista: [0, .50, -1.28], tesla: [0, 1, 0],
  flame: [0, .45, -1], catapult: [0, 1.38, .25],
};

export class Combat {
  enemies: Enemy[] = []; wave = 0; kills = 0; nextWave = 110;
  private shots: Shot[] = []; private fragments: Fragment[] = []; private bolts: { line: THREE.Line; life: number }[] = [];
  private support = new Map<number, { fireRate: number; fire: boolean }>();
  private readonly aims = new Map<number, WeaponAim>();
  private readonly sight = new THREE.Ray();
  private readonly bounds = new THREE.Box3();
  private readonly intercept = new THREE.Vector3();
  constructor(private scene: THREE.Scene, private ship: THREE.Group, private getBlocks: () => Block[], private damageShip: (damage: number, block: Block) => void, private onDefeat: (position: THREE.Vector3) => void, private notify: (message: string) => void, private onShot: (type: BlockType) => void = () => {}) {}
  rebuildSupport(grid?: ShipGrid) {
    const source = grid ?? new ShipGrid();
    if (!grid) source.rebuild(this.getBlocks());
    this.support.clear();
    for (const [id, bonus] of source.bonuses) this.support.set(id, { fireRate: bonus.fireRate, fire: bonus.fire });
    for (const id of this.aims.keys()) if (!source.blocks.has(id)) this.aims.delete(id);
  }
  weaponYaw(id: number) { return this.aims.get(id)?.yaw ?? 0; }
  debris(position: THREE.Vector3, color: number, count = 7) {
    for (let i = 0; i < count; i++) { if (this.fragments.length >= 200) this.scene.remove(this.fragments.shift()!.mesh); const m = new THREE.Mesh(cubeGeo, mat(color)); m.position.copy(position); m.scale.setScalar(.06 + Math.random() * .14); this.scene.add(m); this.fragments.push({ mesh: m, velocity: new THREE.Vector3((Math.random() - .5) * 4, 2 + Math.random() * 3, (Math.random() - .5) * 4), life: .7 + Math.random() }); }
  }
  private spawn(kind: string) {
    if (this.enemies.length >= 40) return;
    const group = new THREE.Group();
    const { hull, oars } = skiff(kind === 'captain');
    const rider = skeleton(kind);
    rider.position.y = .39;
    group.add(hull, rider);
    const angle = Math.random() * Math.PI * 2, distance = 28 + Math.random() * 8;
    group.position.set(this.ship.position.x + Math.sin(angle) * distance, .03, this.ship.position.z + Math.cos(angle) * distance);
    group.rotation.y = angle;
    this.scene.add(group);
    const hp = kind === 'captain' ? 230 : kind === 'diver' ? 125 : 75;
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(.8, .045), new THREE.MeshBasicMaterial({ color: sceneColors.danger, side: THREE.DoubleSide }));
    bar.position.y = kind === 'captain' ? 3.7 : 2.9;
    bar.visible = false;
    group.add(bar);
    const speed = 1.2 * (kind === 'captain' ? .95 : 1.2 + Math.random() * .4);
    this.enemies.push({ group, rider, oars, hp, maxHp: hp, speed,
      attack: 0, burn: 0, kind, phase: Math.random() * 6.28, bar });
  }
  private hurt(e: Enemy, damage: number, fire = false) {
    if (e.hp <= 0) return; e.hp -= damage; e.bar.visible = true; if (fire) e.burn = 3;
    if (e.hp <= 0) { this.debris(e.group.position.clone().add(new THREE.Vector3(0, 1, 0)), sceneColors.enemy.getHex(), 12); this.onDefeat(e.group.position.clone()); disposeObject(e.group); this.kills++; }
  }
  soulAttack(ray: THREE.Raycaster, soul = ray.ray.origin) {
    const hits = ray.intersectObjects(this.enemies.map(e => e.group), true).filter(h => h.point.distanceTo(soul) <= 9); if (!hits.length) return false;
    const e = this.enemies.find(e => { let p: THREE.Object3D | null = hits[0].object; while (p) { if (p === e.group) return true; p = p.parent; } return false; });
    if (e) { this.hurt(e, 18); this.debris(hits[0].point, sceneColors.danger.getHex(), 3); return true; } return false;
  }
  private blocked(weapon: Block, origin: THREE.Vector3, target: THREE.Vector3, blocks: readonly Block[]) {
    const distance = target.distanceToSquared(origin);
    this.sight.origin.copy(origin);
    this.sight.direction.subVectors(target, origin).normalize();
    for (const block of blocks) {
      if (block === weapon || block.type === 'sail' || block.type === 'float') continue;
      this.bounds.min.set(block.x - .47, block.y, block.z - .47);
      this.bounds.max.set(block.x + block.size - .53, block.y + .94, block.z + block.size - .53);
      const hit = this.sight.intersectBox(this.bounds, this.intercept);
      if (hit && hit.distanceToSquared(origin) < distance) return true;
    }
    return false;
  }
  private findTarget(weapon: Block, origin: THREE.Vector3, locked: Enemy | undefined, candidates: readonly AimTarget[], blocks: readonly Block[]) {
    const range = SPECS[weapon.type].range! + weapon.size * 1.5;
    let closest = range * range;
    let target: AimTarget | undefined;
    for (const candidate of candidates) {
      if (candidate.enemy.hp <= 0) continue;
      const { x, z } = candidate.point;
      const distance = (x - origin.x) ** 2 + (z - origin.z) ** 2;
      if (distance >= range * range || (candidate.enemy !== locked && distance >= closest)) continue;
      if (this.blocked(weapon, origin, candidate.point, blocks)) continue;
      if (candidate.enemy === locked) return candidate;
      target = candidate;
      closest = distance;
    }
    return target;
  }
  tick(dt: number, elapsed: number, camera: THREE.Camera) {
    if (elapsed >= this.nextWave) { this.wave++; const n = Math.min(5 + this.wave * 2, 22); for (let i = 0; i < n; i++) this.spawn(i % 7 === 6 ? 'captain' : i % 4 === 3 ? 'diver' : 'normal'); this.nextWave = elapsed + 145; this.notify(`Подходят лодки скелетов · волна ${this.wave}`); }
    const blocks = this.getBlocks(); this.ship.updateWorldMatrix(true, true);
    const candidates = this.enemies.map(enemy => ({
      enemy, point: this.ship.worldToLocal(enemy.group.position.clone().add(new THREE.Vector3(0, 1, 0))),
    }));
    for (const b of blocks) {
      const s = SPECS[b.type];
      if (!s.weapon) continue;
      b.cooldown = Math.max(0, b.cooldown - dt);
      const aim = this.aims.get(b.id) ?? { yaw: 0 };
      this.aims.set(b.id, aim);
      const center = blockCenter(b);
      const [muzzleX, muzzleY, muzzleZ] = MUZZLES[b.type]!;
      const origin = new THREE.Vector3(center.x, b.y + muzzleY * Math.min(b.size, 2), center.z);
      const lock = this.findTarget(b, origin, aim.target, candidates, blocks);
      aim.target = lock?.enemy;
      if (!lock) continue;
      const dx = lock.point.x - origin.x, dz = lock.point.z - origin.z;
      const baseYaw = -b.dir * Math.PI / 2;
      const destination = Math.atan2(-dx, -dz) - baseYaw;
      const remaining = THREE.MathUtils.euclideanModulo(destination - aim.yaw + Math.PI, FULL_TURN) - Math.PI;
      const step = TURN_SPEED * dt;
      const aligned = Math.abs(remaining) <= step + 1e-9;
      aim.yaw += aligned ? remaining : Math.sign(remaining) * step;
      if (!aligned || b.cooldown > 0) continue;
      const yaw = baseYaw + aim.yaw, cos = Math.cos(yaw), sin = Math.sin(yaw);
      const muzzle = new THREE.Vector3(origin.x + (muzzleX * cos + muzzleZ * sin) * b.size, origin.y,
        origin.z + (-muzzleX * sin + muzzleZ * cos) * b.size);
      if (this.blocked(b, muzzle, lock.point, blocks)) continue;
      const target = lock.enemy, distance = Math.hypot(dx, dz);
      const pos = this.ship.localToWorld(muzzle);
      const bonus = this.support.get(b.id) ?? { fireRate: 0, fire: false }, damage = s.damage! * (1 + (b.size - 1) * .85), fire = b.type === 'flame' || bonus.fire; b.cooldown = s.rate! / (1 + bonus.fireRate); this.onShot(b.type);
      if (b.type === 'tesla') { let from = pos; for (const e of [target, ...this.enemies.filter(e => e !== target && e.hp > 0 && e.group.position.distanceTo(target!.group.position) < 4).slice(0, 3)]) { const end = e.group.position.clone().add(new THREE.Vector3(0, 1, 0)); const bolt = line(this.scene as unknown as THREE.Group, [from, from.clone().lerp(end, .33).add(new THREE.Vector3(.4, .4, -.2)), from.clone().lerp(end, .66).add(new THREE.Vector3(-.3, .2, .2)), end], 0xd8c9ee); this.bolts.push({ line: bolt, life: .12 }); this.hurt(e, damage, fire); from = end; } }
      else { const m = new THREE.Mesh(b.type === 'ballista' ? new THREE.BoxGeometry(.06, .06, .6) : new THREE.IcosahedronGeometry(b.type === 'catapult' ? .22 : .1, 0), new THREE.MeshBasicMaterial({ color: fire ? sceneColors.danger : sceneColors.tower })); m.position.copy(pos); this.scene.add(m); this.shots.push({ mesh: m, start: pos, target, progress: 0, duration: Math.max(.05, distance / (b.type === 'catapult' ? 13 : 34)), damage, fire, aoe: b.type === 'catapult' }); }
    }
    for (const e of this.enemies) {
      if (e.hp <= 0) continue; if (e.burn > 0) { e.burn -= dt; this.hurt(e, dt * 8); } if (e.hp <= 0) continue;
      const pos = e.group.position, delta = this.ship.position.clone().sub(pos); delta.y = 0;
      const local = this.ship.worldToLocal(pos.clone()); let nearest: Block | undefined, nearestDistance = Infinity;
      for (const b of blocks) { const c = blockCenter(b), d = Math.hypot(c.x - local.x, c.z - local.z); if (d < nearestDistance) { nearest = b; nearestDistance = d; } }
      const rowing = nearestDistance > 1.75;
      if (rowing) pos.addScaledVector(delta.normalize(), e.speed * dt);
      else if (nearest) {
        e.attack -= dt;
        if (e.attack <= 0) { this.damageShip(e.kind === 'captain' ? 18 : 6, nearest); e.attack = 1.5; }
      }
      const stroke = elapsed * 3.5 + e.phase;
      pos.y = .03 + Math.sin(elapsed * 2.2 + e.phase) * .08;
      e.group.rotation.set(Math.sin(elapsed * 1.6 + e.phase) * .065,
        Math.atan2(-delta.x, -delta.z), Math.cos(elapsed * 2.2 + e.phase) * .085, 'YXZ');
      e.oars.forEach((oar, index) => {
        const side = index === 0 ? -1 : 1;
        oar.rotation.y = rowing ? side * Math.sin(stroke) * .42 : 0;
        oar.rotation.z = rowing ? side * Math.cos(stroke) * .22 : 0;
      });
      for (const name of ['armL', 'armR']) {
        const arm = e.rider.getObjectByName(name);
        if (arm) arm.rotation.x = rowing ? -.48 + Math.sin(stroke) * .31 : -Math.max(0, e.attack - 1.1) * 2.4;
      }
      e.bar.quaternion.copy(e.group.quaternion).invert().multiply(camera.quaternion);
      e.bar.scale.x = Math.max(0, e.hp / e.maxHp);
      (e.bar.material as THREE.MeshBasicMaterial).color.copy(sceneColors.danger);
      if (pos.distanceTo(this.ship.position) > 150) { e.hp = 0; disposeObject(e.group); }
    }
    this.enemies = this.enemies.filter(e => e.hp > 0);
    for (const shot of this.shots) {
      shot.progress += dt / shot.duration; const end = shot.target.group.position.clone().add(new THREE.Vector3(0, 1, 0)); shot.mesh.position.copy(shot.start).lerp(end, Math.min(1, shot.progress)); if (shot.aoe) shot.mesh.position.y += Math.sin(Math.min(1, shot.progress) * Math.PI) * 4; shot.mesh.lookAt(end);
      if (shot.progress >= 1) { if (shot.aoe) { for (const e of this.enemies) if (e.group.position.distanceTo(end) < 3.8) this.hurt(e, shot.damage, shot.fire); this.debris(end, sceneColors.danger.getHex(), 10); } else this.hurt(shot.target, shot.damage, shot.fire); shot.mesh.geometry.dispose(); (shot.mesh.material as THREE.Material).dispose(); this.scene.remove(shot.mesh); }
    }
    this.shots = this.shots.filter(s => s.progress < 1);
    for (const f of this.fragments) { f.life -= dt; f.velocity.y -= dt * 7; f.mesh.position.addScaledVector(f.velocity, dt); f.mesh.rotation.x += dt * 3; f.mesh.rotation.z += dt * 2; if (f.life <= 0) this.scene.remove(f.mesh); } this.fragments = this.fragments.filter(f => f.life > 0);
    for (const b of this.bolts) { b.life -= dt; if (b.life <= 0) { this.scene.remove(b.line); b.line.geometry.dispose(); (b.line.material as THREE.Material).dispose(); } } this.bolts = this.bolts.filter(b => b.life > 0);
  }
}
