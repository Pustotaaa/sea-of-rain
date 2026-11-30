import { createNoise2D } from 'simplex-noise';
import { hashCell, type BlockType } from './core.ts';
import { greedyMesh, type MeshBuffers } from './greedy-mesh.ts';

function randomSeed(seed: number) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export type IslandScenery = { kind: 'palm' | 'stone' | 'reef' | 'crystal'; x: number; y: number; z: number; seed: number };
export type IslandChestData = { x: number; y: number; z: number; dropX: number; dropY: number; loot: BlockType[] };
const buildingLoot: readonly BlockType[] = ['wood', 'stone', 'armor', 'stairs'];
const equipmentLoot: readonly BlockType[] = ['sail', 'helm', 'torch', 'turret', 'ballista', 'tesla', 'flame', 'catapult', 'amplifier', 'repair'];
export function rollChestLoot(random: () => number): BlockType[] {
  return Array.from({ length: 3 }, () => {
    const pool = random() < .7 ? buildingLoot : equipmentLoot;
    return pool[Math.floor(random() * pool.length)];
  });
}
export type IslandData = { key: string; cx: number; cz: number; center: [number, number, number]; radius: number; biome: string; heights: [string, number][]; chunks: { key: string; mesh: MeshBuffers }[]; scenery: IslandScenery[]; shrubs: { x: number; y: number; z: number; color: number }[]; ruin?: [number, number, number]; chest?: IslandChestData; voxelCount: number; };
export function generateIsland(cx: number, cz: number, worldSeed = 724): IslandData {
  const key = `${cx},${cz}`, seed = hashCell(cx, cz, worldSeed), random = randomSeed(seed), noise = createNoise2D(randomSeed(worldSeed)), home = cx === 0 && cz === 0;
  const center: [number, number, number] = home ? [22, 0, -27] : [cx * 64 + (random() - .5) * 22, 0, cz * 64 + (random() - .5) * 22];
  const radius = home ? 9 : 7 + random() * 4, biome = random() > .7 ? 'Каменные рифы' : 'Пальмовый берег';
  const grid = new Uint8Array(32 * 8 * 32), heights: [string, number][] = [], cells: { x: number; z: number; h: number }[] = []; let voxelCount = 0;
  const index = (x: number, y: number, z: number) => x + 16 + (z + 16) * 32 + y * 1024;
  for (let x = -15; x <= 15; x++) for (let z = -15; z <= 15; z++) {
    const a = Math.atan2(z, x), edge = radius + Math.sin(a * 3 + seed % 40) * .85 + Math.cos(a * 5) * .65 + noise((center[0] + x) * .12, (center[2] + z) * .12) * .7;
    const distance = Math.hypot(x, z); if (distance > edge) continue;
    const height = Math.max(0, Math.min(5, Math.floor((1 - distance / edge) * 3.6 + noise((center[0] + x) * .18, (center[2] + z) * .18) * .65)));
    for (let y = 0; y <= height + 1; y++) { grid[index(x, y, z)] = y === height + 1 ? (height === 0 || distance > edge - 1.5 ? 1 : 2) : y === 0 ? 4 : 3; voxelCount++; }
    const h = height * .65 + .405; heights.push([`${x},${z}`, h]); cells.push({ x, z, h });
  }
  const sample = (x: number, y: number, z: number) => x < -16 || x > 15 || y < 0 || y > 7 || z < -16 || z > 15 ? 0 : grid[index(x, y, z)];
  const chunks: IslandData['chunks'] = [];
  for (const x of [-16, 0]) for (const z of [-16, 0]) { const mesh = greedyMesh(sample, [x, 0, z], [16, 8, 16]); if (mesh.indices.length) chunks.push({ key: `${key}/${x}/${z}`, mesh }); }
  const inland = cells.filter(c => c.h >= 1.05), used = new Set<string>();
  const choose = () => { for (let tries = 0; tries < 100; tries++) { const c = inland[Math.floor(random() * inland.length)]; if (c && !used.has(`${c.x},${c.z}`)) { used.add(`${c.x},${c.z}`); return c; } } return inland[0]; };
  const scenery: IslandScenery[] = [];
  const scatter = [['palm', biome === 'Каменные рифы' ? 4 : 7], ['stone', 4], ['reef', 4], ['crystal', 2]] as const;
  for (const [kind, count] of scatter) for (let i = 0; i < count; i++) {
    const c = choose();
    if (c) scenery.push({ kind, x: c.x, y: c.h, z: c.z, seed: hashCell(i, scenery.length + 1, seed) });
  }
  const shrubs: IslandData['shrubs'] = []; for (let i = 0; i < 55; i++) { const c = cells[Math.floor(random() * cells.length)]; if (c?.h >= .8) shrubs.push({ x: c.x + (random() - .5) * .6, y: c.h + .14, z: c.z + (random() - .5) * .6, color: [0x664f87, 0x796299, 0x614f79][i % 3] }); }
  const c = home || random() > .7 ? choose() : undefined;
  const terrain = new Map(heights);
  const clear = (x: number, z: number) => !scenery.some(item => Math.hypot(item.x - x, item.z - z) < 1.5)
    && (!c || Math.hypot(c.x - x, c.z - z) >= 2);
  const candidates = cells.filter(cell => cell.h <= 1.06 && clear(cell.x, cell.z) &&
    terrain.get(`${cell.x + 1},${cell.z}`) === cell.h && clear(cell.x + 1, cell.z));
  if (home) candidates.sort((a, b) => a.x - a.z - (b.x - b.z));
  const spot = candidates[home ? 0 : Math.floor(random() * candidates.length)];
  const chest = spot && {
    x: spot.x, y: spot.h, z: spot.z, dropX: spot.x + 1, dropY: spot.h,
    loot: rollChestLoot(random),
  };
  return { key, cx, cz, center, radius, biome, heights, chunks, scenery, shrubs, ruin: c ? [c.x, c.h, c.z] : undefined, chest, voxelCount };
}
export function islandTransfers(data: IslandData) { return data.chunks.flatMap(c => Object.values(c.mesh).map(array => array.buffer)) as ArrayBuffer[]; }
