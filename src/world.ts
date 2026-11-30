import * as THREE from 'three';
import { batch, box, palm, ruin, packCubes, rng, mat, cubeGeo, sphereGeo, rockGeo, rodGeo, sharedMaterial, type Voxel } from './models.ts';
import { type Resource } from './core.ts';
import { IslandGenerator } from './generation-client.ts';
import { type IslandData } from './island-generator.ts';
import { terrainMaterial } from './atlas.ts';
import { paletteGlow, paletteMaterial } from './palette.ts';
import { OceanSurface } from './water.ts';
import { IslandChest, type ChestProgress } from './island-chest.ts';

export type ResourceNode = { id: string; group: THREE.Group; kind: Resource; amount: number; maxAmount: number; hp: number; maxHp: number; position: THREE.Vector3; lightPosition?: THREE.Vector3; islandKey: string };
export type Island = { key: string; group: THREE.Group; center: THREE.Vector3; radius: number; heights: Map<string, number>; nodes: ResourceNode[]; chest?: IslandChest; biome: string; chunks: IslandData['chunks']; voxelCount: number };
export function disposeObject(root: THREE.Object3D) {
  const geo = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
  root.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.Line) { if (o.geometry !== cubeGeo && o.geometry !== sphereGeo && o.geometry !== rockGeo && o.geometry !== rodGeo) geo.add(o.geometry); const meshMaterials = Array.isArray(o.material) ? o.material : [o.material]; for (const m of meshMaterials) if (!sharedMaterial(m)) materials.add(m); if (o instanceof THREE.InstancedMesh) o.dispose(); } });
  geo.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); root.removeFromParent();
}

export class OceanWorld {
  readonly root = new THREE.Group(); readonly islands = new Map<string, Island>(); readonly depleted: Record<string, number>;
  readonly surface: OceanSurface; readonly ready: Promise<void>;
  private shoreDirty = true;
  readonly generator = new IslandGenerator();
  onAdded?: (island: Island) => void; onRemoved?: (island: Island) => void;
  error?: Error;
  private pending: { x: number; z: number }[] = []; private lastCell = ''; private loading = new Map<string, Promise<void>>();
  private viewShip = new THREE.Vector3(); private viewSoul = new THREE.Vector3(); private haveView = false;
  constructor(scene: THREE.Scene, public seed = 724, depleted: Record<string, number> = {}, readonly chestProgress: ChestProgress = {}) {
    this.depleted = depleted; scene.add(this.root);
    this.surface = new OceanSurface(scene);
    this.ready = this.request(0, 0);
  }
  get nodes() { return [...this.islands.values()].flatMap(i => i.nodes).filter(n => n.amount > 0); }
  get chests() { return [...this.islands.values()].flatMap(island => island.chest ? [island.chest] : []); }
  openChest(chest: IslandChest) {
    if (!chest.open()) return false;
    this.chestProgress[chest.id] = 1;
    return true;
  }
  collectChest(chest: IslandChest) {
    if (!chest.collect()) return false;
    this.chestProgress[chest.id] = 2;
    return true;
  }
  crystalLights() {
    const sources: THREE.Vector3[] = [];
    for (const island of this.islands.values()) for (const node of island.nodes) {
      if (node.lightPosition && node.amount > 0) sources.push(node.lightPosition);
    }
    return sources;
  }
  loadNear(position: THREE.Vector3) { return this.request(Math.floor((position.x + 32) / 64), Math.floor((position.z + 32) / 64)); }
  stream(ship: THREE.Vector3, soul: THREE.Vector3) {
    this.viewShip.copy(ship); this.viewSoul.copy(soul); this.haveView = true;
    const sx = Math.floor((ship.x + 32) / 64), sz = Math.floor((ship.z + 32) / 64), px = Math.floor((soul.x + 32) / 64), pz = Math.floor((soul.z + 32) / 64), key = `${sx},${sz}/${px},${pz}`;
    if (key !== this.lastCell) { this.lastCell = key; this.pending = [];
      for (const [cx, cz] of [[sx, sz], [px, pz]]) for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) if (!this.islands.has(`${x},${z}`) && !this.loading.has(`${x},${z}`) && !this.pending.some(p => p.x === x && p.z === z)) this.pending.push({ x, z });
      this.pending.sort((a, b) => Math.hypot(a.x * 64 - ship.x, a.z * 64 - ship.z) - Math.hypot(b.x * 64 - ship.x, b.z * 64 - ship.z));
      for (const [id, island] of this.islands) if (island.center.distanceTo(ship) > 170 && island.center.distanceTo(soul) > 130) { this.onRemoved?.(island); disposeObject(island.group); this.islands.delete(id); this.shoreDirty = true; }
    }
    if (this.loading.size < 2) { const next = this.pending.shift(); if (next) void this.request(next.x, next.z).catch(error => { this.error = error; }); }
    this.surface.mesh.position.x = Math.floor(ship.x / 64) * 64; this.surface.mesh.position.z = Math.floor(ship.z / 64) * 64;
    this.surface.updateMask(soul, this.islands.values(), this.shoreDirty); this.shoreDirty = false;
  }
  async whenIdle() { await Promise.all([...this.loading.values()]); }
  groundAt(x: number, z: number) { for (const i of this.islands.values()) if (Math.abs(x - i.center.x) < i.radius + 2 && Math.abs(z - i.center.z) < i.radius + 2) { const h = i.heights.get(`${Math.round(x - i.center.x)},${Math.round(z - i.center.z)}`); if (h !== undefined) return h; } return -10; }
  record(node: ResourceNode) { this.depleted[node.id] = node.amount; if (node.amount <= 0) node.group.visible = false; }
  private request(cx: number, cz: number) {
    const key = `${cx},${cz}`; if (this.islands.has(key)) return Promise.resolve(); const existing = this.loading.get(key); if (existing) return existing;
    const task = this.generator.generate(cx, cz, this.seed).then(data => { const center = new THREE.Vector3(...data.center); if (this.haveView && center.distanceTo(this.viewShip) > 170 && center.distanceTo(this.viewSoul) > 130) return; this.materialize(data); }).finally(() => this.loading.delete(key));
    this.loading.set(key, task); return task;
  }
  private materialize(data: IslandData) {
    const group = new THREE.Group(), center = new THREE.Vector3(...data.center); group.position.copy(center); this.root.add(group);
    const island: Island = { key: data.key, group, center, radius: data.radius, heights: new Map(data.heights), nodes: [], biome: data.biome, chunks: data.chunks, voxelCount: data.voxelCount }; this.islands.set(data.key, island); this.shoreDirty = true;
    for (const chunk of data.chunks) {
      const mesh = chunk.mesh, geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3)); geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2)); geometry.setAttribute('color', new THREE.BufferAttribute(mesh.colors, 3)); geometry.setAttribute('atlasTile', new THREE.BufferAttribute(mesh.tiles, 1)); geometry.setAttribute('terrainAO', new THREE.BufferAttribute(mesh.ao, 1)); geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1)); geometry.computeBoundingSphere();
      const terrain = new THREE.Mesh(geometry, terrainMaterial); terrain.castShadow = true; terrain.receiveShadow = true; terrain.userData.chunkKey = chunk.key; group.add(terrain);
    }
    for (const n of data.nodes) {
      const random = rng(n.seed), nodeGroup = new THREE.Group(); nodeGroup.position.set(n.x, n.y, n.z); nodeGroup.userData.resourceId = n.id;
      if (n.kind === 'log') palm(nodeGroup, 0, 0, 0, random, .8 + random() * .5);
      else if (n.kind === 'crystal') {
        for (let j = 0; j < 5; j++) { const height = j === 0 ? 1.65 : .6 + random() * .72; const mesh = new THREE.Mesh(new THREE.ConeGeometry(.16 + random() * .1, height, 4), paletteMaterial('crystal', .55, .85)); mesh.position.set(j === 0 ? 0 : (random() - .5) * .8, height * .42, j === 0 ? 0 : (random() - .5) * .8); mesh.rotation.z = (random() - .5) * .45; mesh.castShadow = true; nodeGroup.add(mesh); }
        const glow = paletteGlow('crystal', 3.7); glow.position.set(0, .72, 0); nodeGroup.add(glow);
      }
      else for (let j = 0; j < 6; j++) { const m = new THREE.Mesh(rockGeo, mat(n.kind === 'ore' ? (j % 2 ? 0x6b7187 : 0xaea8b6) : (j % 2 ? 0x928d9a : 0xa8aa94))); m.scale.setScalar(.3 + random() * .4); m.position.set((random() - .5) * 1.05, .25 + random() * .2, (random() - .5) * 1.05); m.rotation.set(random(), random(), random()); m.castShadow = true; m.receiveShadow = true; nodeGroup.add(m); if (n.kind === 'ore') box(nodeGroup, m.position.x, m.position.y + .2, m.position.z, .15, .16, .15, 0xb7aec3); }
      packCubes(nodeGroup); group.add(nodeGroup);
      const position = nodeGroup.position.clone().add(center);
      const lightPosition = n.kind === 'crystal' ? position.clone().add(new THREE.Vector3(0, 1.65, 0)) : undefined;
      const node: ResourceNode = { id: n.id, group: nodeGroup, kind: n.kind, amount: this.depleted[n.id] ?? n.amount, maxAmount: n.amount, hp: n.hp, maxHp: n.hp, position, lightPosition, islandKey: data.key }; nodeGroup.visible = node.amount > 0; island.nodes.push(node);
    }
    const shrubs: Voxel[] = data.shrubs.map(s => ({ ...s, sx: .4, sy: .24, sz: .45, atlasTile: 3 })); batch(group, shrubs);
    if (data.ruin) { const ancient = new THREE.Group(); ruin(ancient, ...data.ruin); packCubes(ancient); group.add(ancient); }
    if (data.chest) {
      island.chest = new IslandChest(data.key, data.chest, center, this.chestProgress[data.key] ?? 0);
      group.add(island.chest.group);
    }
    this.onAdded?.(island);
  }
}
