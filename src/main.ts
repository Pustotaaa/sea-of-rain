import * as THREE from 'three';
import './style.css';
import { SHIP_LIMIT, SHIP_MIN_Y, SHIP_MAX_Y, SPECS, RESOURCE_NAMES, emptyResources, emptyInventory, starterBlocks, addStarterTorches, blockCenter, placementError, craftCost, pay, addResource, transferResources, totalResources, shipStats, shipCargoCapacity, retiredModules, itemKey, type Block, type BlockType, type BlockSize, type Resources, type Resource, type Inventory } from './core.ts';
import { box, ball, mat, batch, createWeapon, cubeGeo, packCubes, type Voxel } from './models.ts';
import { equipment, hullDetails } from './equipment.ts';
import { OceanWorld, disposeObject, type ResourceNode } from './world.ts';
import { Combat } from './combat.ts';
import { ShipCamera, SoulCamera, setSoulAimRay, withinSoulReach } from './camera.ts';
import { INVENTORY_SLOTS, inventorySlots, type InventoryStack } from './inventory.ts';
import { icon, type ItemIcon } from './item-icons.ts';
import { RECIPES, RECIPE_GROUPS, type Recipe } from './recipes.ts';
import { ShipGrid } from './ship-grid.ts';
import { ShipPhysics, initializePhysics } from './physics.ts';
import { loadWorld, storeWorld, deleteWorld } from './storage.ts';
import { GameAudio } from './audio.ts';
import { HeroController, HERO_FOOT_OFFSET } from './hero.ts';
import { GamePalette, paletteMaterial } from './palette.ts';
import { MIDNIGHT, sampleDaylight, SceneLighting, WORLD_EXPOSURE } from './lighting.ts';
import { LocalLighting, TORCH_LIGHT_ANCHOR } from './local-lighting.ts';
import { setFogOrigin } from './fog.ts';
import { DeckShadows } from './deck-shadows.ts';
import { RenderQuality } from './render-quality.ts';
import { Blueprint } from './blueprint.ts';
import { BlueprintDraft } from './blueprint-draft.ts';
import type { HullBounds } from './water.ts';

import { SeaParticles } from './particles.ts';
import type { ChestProgress, IslandChest } from './island-chest.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const startMenu = $<HTMLDialogElement>('startMenu');
const startButton = $<HTMLButtonElement>('startGame');
const closeButton = $<HTMLButtonElement>('closeGame');
const closedMenuActions = $('closedMenuActions');
const startMenuStatus = $('startMenuStatus');
const worldSlot = new URLSearchParams(location.search).get('ship') === 'new' ? 'starter' : 'sandbox';
const resourceColors: Record<Resource, number> = { log: 0xad8954, plank: 0xc1a273, stone: 0x9790a1, ore: 0x7d839b, metal: 0xbbb2c8, crystal: 0x98a5d8 };
type HotSlot = { type: BlockType | null; size: BlockSize };
type DraftSave = { blocks: Block[]; inventory: Inventory; nextId: number };
type Save = { version: 2 | 3 | 4 | 5; chests?: ChestProgress; legacyHull?: 'deep' | 'shallow'; blocks: Block[]; inventory: Inventory; cargo: Resources; backpack: Resources; elapsed: number; health: number; seed: number; depleted: Record<string, number>; ship: { x: number; y?: number; z: number; yaw: number }; soul: { x: number; y: number; z: number; yaw: number; pitch: number }; wave: number; nextWave: number; kills: number; hotbar: HotSlot[]; blueprint?: DraftSave };
function validBlocks(blocks: Block[]) {
  return Array.isArray(blocks) && blocks.length <= SHIP_LIMIT && blocks.every(b =>
    b && Object.hasOwn(SPECS, b.type) && [1, 2, 4].includes(b.size) &&
    Number.isInteger(b.x) && Number.isInteger(b.y) && Number.isInteger(b.z) &&
    b.x >= -5 && b.x + b.size <= 5 && b.z >= -10 && b.z + b.size <= 10 &&
    b.y >= SHIP_MIN_Y && b.y <= SHIP_MAX_Y && (SPECS[b.type].scalable || b.size === 1) && Number.isFinite(b.hp));
}
async function readSave(): Promise<Save | undefined> {
  try {
    const saved = await loadWorld<Save>(worldSlot);
    if (!saved || (saved.version !== 2 && saved.version !== 3 && saved.version !== 4 && saved.version !== 5) || !validBlocks(saved.blocks) || !Number.isFinite(saved.health) || saved.health <= 0) return;
    for (const resources of [saved.cargo, saved.backpack]) if (!resources || Object.keys(emptyResources()).some(k => !Number.isFinite(resources[k as Resource]) || resources[k as Resource] < 0)) return;
    if (![saved.ship.x, saved.ship.z, saved.ship.yaw, saved.soul.x, saved.soul.y, saved.soul.z, saved.elapsed].every(Number.isFinite)) return;
    const draft = saved.blueprint;
    if (draft && (!validBlocks(draft.blocks) || !draft.inventory || !Number.isSafeInteger(draft.nextId) ||
      draft.nextId <= Math.max(0, ...draft.blocks.map(b => b.id)))) delete saved.blueprint;
    if (saved.version === 2) {
      const deep = saved.blocks.some(b => b.y < 0);
      const firstId = Math.max(saved.blueprint?.nextId ?? 1, Math.max(0, ...saved.blocks.map(b => b.id)) + 1);
      addStarterTorches(saved.blocks, firstId, deep);
      if (saved.blueprint) {
        addStarterTorches(saved.blueprint.blocks, firstId, deep);
        saved.blueprint.nextId = firstId + 2;
      }
    }
    if (saved.version < 5) {
      const migrate = (layout: Block[], stock: Inventory) => {
        for (const block of layout) if (retiredModules.has(block.type)) {
          const condition = block.hp / SPECS[block.type].hp;
          block.type = 'wood';
          block.hp = Math.max(1, SPECS.wood.hp * condition);
          block.dir = 0;
        }
        for (const type of retiredModules) {
          const key = itemKey(type);
          stock[itemKey('wood')] = (stock[itemKey('wood')] ?? 0) + (stock[key] ?? 0);
          delete stock[key];
        }
      };
      migrate(saved.blocks, saved.inventory ??= emptyInventory());
      if (saved.blueprint) migrate(saved.blueprint.blocks, saved.blueprint.inventory);
      if (saved.hotbar) saved.hotbar = saved.hotbar.map(slot =>
        slot.type && retiredModules.has(slot.type) ? { type: 'wood', size: 1 } : slot);
    }
    return saved;
  } catch { return undefined; }
}

function showStartMenu(closed = false) {
  $('startMenuActions').hidden = closed;
  closedMenuActions.hidden = !closed;
  startMenu.classList.toggle('game-closed', closed);
  if (!startMenu.open) startMenu.showModal();
  (closed ? $('reopenMenu') : startButton.disabled ? closeButton : startButton).focus();
}

async function init(saved?: Save) {
  await initializePhysics();
  let blocks = saved?.blocks ?? starterBlocks(), inventory = saved?.inventory ?? emptyInventory();
  let nextId = Math.max(saved?.blueprint?.nextId ?? 1, Math.max(0, ...blocks.map(b => b.id)) + 1);
  const legacyHull = saved && (saved.version >= 4 ? saved.legacyHull
    : blocks.some(b => b.y < 0) ? 'deep' : 'shallow');
  const deepStarter = legacyHull === 'deep';
  const grid = new ShipGrid(); grid.rebuild(blocks); let physics: ShipPhysics | undefined; let hero: HeroController | undefined; let cachedStatsKey = ''; let cachedStats = shipStats(blocks);
  const palette = new GamePalette('night');
  let mountedHelm: Block | undefined, damageUntil = 0, healUntil = 0;
  const audio = new GameAudio(); let debug: ReturnType<typeof import('./debug.ts').createDebug> | undefined;
  const cargo: Resources = saved?.cargo ?? { log: 24, plank: 40, stone: 20, ore: 12, metal: 12, crystal: 5 }, backpack = saved?.backpack ?? emptyResources();
  if (!saved) {
    inventory[itemKey('wood')] = 14;
    inventory[itemKey('stairs')] = 2;
  }
  const state = { elapsed: saved?.elapsed ?? 0, health: saved?.health ?? 1000, yaw: saved?.ship.yaw ?? 0, speed: 0, anchored: true, grounded: false, driving: false, chart: false, paused: true, active: false, ended: false, selected: 0, rotation: 0, station: null as 'workbench' | 'cargo' | null, swing: 0 };
  const hotbar: HotSlot[] = saved?.hotbar ?? ([null, 'wood', 'stone', 'armor', 'stairs', 'sail', 'helm', null, null] as const).map(type => ({ type, size: 1 }));
  const keys = new Set<string>(); let pressed = false, lookDrag = false, dragX = 0, dragY = 0, notifyTime = 0, hitCooldown = 0, uiClock = 0, streamClock = 0, mapClock = 0, saveClock = 0, repairClock = 0, mapYaw = 0;
  const canvas = $<HTMLCanvasElement>('world');
  const inventoryPanel = $<HTMLDialogElement>('inventoryPanel');
  const stationPanel = $<HTMLDialogElement>('station');
  const compactStation = matchMedia('(max-width: 720px), (max-height: 480px) and (max-width: 1000px)');
  const stationViews = $('stationViews');
  const recipeSearch = $<HTMLInputElement>('recipeSearch');
  let selectedRecipe: Recipe | undefined;
  let craftSize: BlockSize = 1;
  const settingsPanel = $<HTMLDialogElement>('settingsPanel');
  const settingsOpen = $<HTMLButtonElement>('settingsOpen');
  const gammaInput = $<HTMLInputElement>('gammaInput');
  const gammaOutput = $<HTMLOutputElement>('gammaValue');
  const gammaChannels = document.getElementById('gammaChannels')!.children;
  const gammaFormat = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const blueprint = new Blueprint(canvas, closeBlueprint, () => void saveWorld(true), legacyHull);
  let pendingBlueprint = saved?.blueprint;
  let blueprintHadMouse = false, blueprintWasPaused = false, blueprintLanding = 0;
  let saveFailed = false;
  let redrawMenuBackdrop = true;
  let inventoryPage = 0;
  let previousInventorySlots: (InventoryStack | null)[] = [];
  let inventoryWasPaused = false, inventoryHadMouse = false;
  let settingsWasPaused = false, settingsHadMouse = false;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(canvas.clientWidth, canvas.clientHeight, false); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = WORLD_EXPOSURE;
  const scene = new THREE.Scene();
  const lighting = new SceneLighting(scene);
  const localLighting = new LocalLighting(scene);
  const night = sampleDaylight(MIDNIGHT, lighting.frame);
  const daylight = palette.update(night.daylight);
  const camera = new THREE.PerspectiveCamera(70, canvas.clientWidth / Math.max(1, canvas.clientHeight), .065, 90); camera.rotation.order = 'YXZ'; scene.add(camera);
  const quality = new RenderQuality(renderer, scene, camera);
  const graphicsButton = $<HTMLButtonElement>('graphicsQuality');
  graphicsButton.disabled = !quality.supportsEffects;
  if (graphicsButton.disabled) graphicsButton.title = 'Высокое качество требует поддержки HDR-буферов WebGL';
  function setGraphicsQuality(high: boolean) {
    quality.setHigh(high);
    graphicsButton.textContent = quality.high ? 'Высокое' : 'Обычное';
    graphicsButton.setAttribute('aria-pressed', String(quality.high));
  }
  function toggleGraphicsQuality() {
    if (!quality.supportsEffects) return;
    setGraphicsQuality(!quality.high);
    try { localStorage.setItem('archipelago-graphics', quality.high ? 'high' : 'standard'); } catch { /* The current choice still works. */ }
  }
  try { setGraphicsQuality(localStorage.getItem('archipelago-graphics') === 'high'); } catch { setGraphicsQuality(false); }
  graphicsButton.onclick = toggleGraphicsQuality;
  const retroButton = $<HTMLButtonElement>('retroGraphics');
  function setRetroGraphics(enable: boolean) {
    quality.setRetro(enable);
    retroButton.setAttribute('aria-pressed', String(enable));
    retroButton.textContent = enable ? 'Вкл.' : 'Выкл.';
  }
  try { setRetroGraphics(localStorage.getItem('archipelago-retro') === 'on'); } catch { setRetroGraphics(false); }
  retroButton.onclick = () => {
    const enable = retroButton.getAttribute('aria-pressed') !== 'true';
    setRetroGraphics(enable);
    try { localStorage.setItem('archipelago-retro', enable ? 'on' : 'off'); } catch { /* The current choice still works. */ }
  };
  function setGamma(value: number) {
    const gamma = Number.isFinite(value) ? THREE.MathUtils.clamp(value, Number(gammaInput.min), Number(gammaInput.max)) : 1;
    gammaInput.value = String(gamma);
    gammaOutput.value = gammaFormat.format(gammaInput.valueAsNumber);
    const exponent = String(1 / gammaInput.valueAsNumber);
    for (const channel of Array.from(gammaChannels)) channel.setAttribute('exponent', exponent);
    canvas.classList.toggle('gamma-adjusted', gammaInput.valueAsNumber !== 1);
  }
  function saveGamma() {
    try { localStorage.setItem('archipelago-gamma', gammaInput.value); } catch { /* The current choice still works. */ }
  }
  try { setGamma(Number(localStorage.getItem('archipelago-gamma') ?? '1')); } catch { setGamma(1); }
  gammaInput.oninput = () => setGamma(gammaInput.valueAsNumber);
  gammaInput.onchange = saveGamma;
  $('gammaReset').onclick = () => { setGamma(1); saveGamma(); };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const particles = new SeaParticles(scene, reducedMotion);
  const world = new OceanWorld(scene, saved?.seed ?? 724, saved?.depleted ?? {}, saved?.chests ?? {}); await world.ready;
  world.surface.setLocalLights(localLighting);
  const shipCamera = new ShipCamera(camera, (x, z) => world.groundAt(x, z));
  const ship = new THREE.Group(); ship.position.set(saved?.ship.x ?? 0, -.3, saved?.ship.z ?? 0); ship.rotation.y = state.yaw; scene.add(ship);
  const construction = new THREE.Group();
  const decor = legacyHull ? hullDetails(deepStarter) : new THREE.Group();
  ship.add(construction, decor);
  const torchAnchors: THREE.Object3D[] = [];
  const deckShadows = new DeckShadows(ship);
  let hullBounds: HullBounds = { centerX: 0, centerZ: 0, halfWidth: 2.5, halfLength: 4.5 };
  const soul = new THREE.Vector3(saved?.soul.x ?? 0, saved?.soul.y ?? 1.4, saved?.soul.z ?? 4); let yaw = saved?.soul.yaw ?? 0, pitch = saved?.soul.pitch ?? -.22;
  const soulBody = new THREE.Group(); scene.add(soulBody); const soulCore = new THREE.Mesh(new THREE.IcosahedronGeometry(.28, 2), new THREE.MeshStandardMaterial({ color: 0xebe1fa, emissive: 0xbfa9de, emissiveIntensity: .7 })); soulCore.castShadow = true; soulBody.add(soulCore);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(.48, 16, 12), new THREE.MeshBasicMaterial({ color: 0xc0acdc, transparent: true, opacity: .12, depthWrite: false })); soulBody.add(halo);
  const soulRing = new THREE.Mesh(new THREE.TorusGeometry(.39, .012, 4, 32), new THREE.MeshBasicMaterial({ color: 0xd7c9eb, transparent: true, opacity: .65 })); soulRing.rotation.x = Math.PI / 2; soulRing.rotation.z = .3; soulBody.add(soulRing);
  const hand = new THREE.Group(); soulBody.add(hand);
  const ghostMaterial = new THREE.MeshBasicMaterial({ color: 0xc6b4de, transparent: true, opacity: .22, depthWrite: false }); const ghost = new THREE.Mesh(cubeGeo, ghostMaterial); ghost.visible = false; ship.add(ghost); const directionArrow = new THREE.ArrowHelper(new THREE.Vector3(0,0,-1), new THREE.Vector3(0,.55,0), 1.4, 0xd3c4e8, .35, .2); ghost.add(directionArrow); const ghostBorder = new THREE.LineSegments(new THREE.EdgesGeometry(cubeGeo), new THREE.LineBasicMaterial({ color: 0xd1c1e7, transparent: true, opacity: .8 })); ghost.add(ghostBorder);
  const chartGroup = new THREE.Group(); chartGroup.position.copy(deepStarter ? new THREE.Vector3(-2.65, 2, -1.15)
    : legacyHull ? new THREE.Vector3(-1.55, 1, 2.8) : new THREE.Vector3(0, 2, -2)); chartGroup.visible = !!legacyHull; chartGroup.userData.chart = true; ship.add(chartGroup); box(chartGroup, 0, .49, 0, .95, .1, .8, 0x9e8253); for (const x of [-.35, .35]) for (const z of [-.25, .25]) box(chartGroup, x, .22, z, .08, .45, .08, 0x80663e); packCubes(chartGroup);
  const chartCanvas = document.createElement('canvas'); chartCanvas.width = 1024; chartCanvas.height = 768; const chartCtx = chartCanvas.getContext('2d')!, chartTexture = new THREE.CanvasTexture(chartCanvas); chartTexture.colorSpace = THREE.SRGBColorSpace; chartTexture.anisotropy = 4;
  const chartMesh = new THREE.Mesh(new THREE.PlaneGeometry(.86, .67), new THREE.MeshStandardMaterial({ map: chartTexture, roughness: 1, side: THREE.DoubleSide })); chartMesh.rotation.x = -Math.PI / 2; chartMesh.position.y = .55; chartGroup.add(chartMesh);
  ghost.userData.excludeFromReflection = true;
  const ray = new THREE.Raycaster();
  const soulCamera = new SoulCamera(camera, () => [construction, decor, chartGroup, ...[...world.islands.values()].filter(i => i.center.distanceTo(soul) < i.radius + 12).map(i => i.group)], (x, z) => world.groundAt(x, z));
  let nearbyChest: IslandChest | undefined;
  let aimedBlock: Block | null = null, aimedNode: ResourceNode | null = null, aimedChart = false, blockHit: THREE.Intersection | null = null;
  let candidate: { x: number; y: number; z: number; size: BlockSize; error: string } | null = null;
  const blockVisuals = new Map<number, THREE.Group>();
  const combat = new Combat(scene, ship, () => blocks, (damage, b) => {
    state.health = Math.max(0, state.health - damage); damageUntil = state.elapsed + .65;
    const impact = blockCenter(b);
    particles.emit('spark', ship.localToWorld(new THREE.Vector3(impact.x, impact.y + .35, impact.z)), 0xff9366, 13);
    b.hp -= damage * 2;
    if (b.hp <= 0) {
      const c = blockCenter(b); combat.debris(ship.localToWorld(new THREE.Vector3(c.x, c.y, c.z)), palette.colors.danger.getHex(), 10);
      blocks = blocks.filter(o => o !== b); rebuildShip();
    }
  }, position => { giveResource('ore', 2, position); }, notify, () => audio.play('shot'));
  combat.wave = saved?.wave ?? 0; combat.kills = saved?.kills ?? 0; combat.nextWave = Math.max(state.elapsed + 35, saved?.nextWave ?? 110);

  function notify(message: string) { $('notification').textContent = message; $('notification').classList.add('visible'); notifyTime = 4; }
  function cargoCapacity() { return shipCargoCapacity(blocks); }
  function nearCargo(position = soul) {
    const holds = blocks.filter(block => block.type === 'cargo');
    return holds.length === 0 ? ship.position.distanceTo(position) < 28
      : holds.some(block => ship.localToWorld(new THREE.Vector3(block.x, block.y, block.z)).distanceTo(position) < 28);
  }
  function stats() { const weight = totalResources(cargo), key = `${grid.revision}/${weight}`; if (key !== cachedStatsKey) { cachedStatsKey = key; cachedStats = shipStats(blocks, weight); physics?.updateCargo(weight); } return cachedStats; }
  function currentSlot() { return hotbar[state.selected]; }
  function deckPosition(nearX = deepStarter ? -1 : 0, nearZ = deepStarter ? 5 : 4) {
    let best: { x: number; y: number; z: number; score: number } | undefined;
    for (const block of blocks) {
      if (block.y !== 0) continue;
      for (let x = block.x; x < block.x + block.size; x++) for (let z = block.z; z < block.z + block.size; z++) {
        let top = 1;
        let obstacle = 0;
        for (let y = 1; y <= SHIP_MAX_Y; y++) {
          const above = grid.cells.get(`${x},${y},${z}`);
          if (!above) continue;
          top = y + 1;
          if (!['wood', 'stone', 'armor'].includes(above.type)) obstacle = 8;
        }
        const score = Math.hypot(x - nearX, z - nearZ) + Math.max(0, top - 2) * 3 + obstacle;
        if (!best || score < best.score) best = { x, y: top, z, score };
      }
    }
    const deck = ship.localToWorld(new THREE.Vector3(best?.x ?? 0, best?.y ?? 1, best?.z ?? 0));
    deck.y += HERO_FOOT_OFFSET + .04;
    return deck;
  }
  function rebuildShip() {
    grid.rebuild(blocks); const detached = grid.detached();
    if (detached.length) { const ids = new Set(detached.map(b => b.id)); for (const b of detached) { const c = blockCenter(b); combat.debris(ship.localToWorld(new THREE.Vector3(c.x, c.y, c.z)), SPECS[b.type].color, 5); } blocks = blocks.filter(b => !ids.has(b.id)); grid.rebuild(blocks); notify(`Отсоединено блоков: ${detached.length}`); }
    cachedStatsKey = ''; physics?.rebuild(blocks, totalResources(cargo));
    deckShadows.rebuild(grid);
    if (mountedHelm && !grid.blocks.has(mountedHelm.id)) leaveHelm();
    for (const child of [...construction.children]) disposeObject(child); blockVisuals.clear(); const hull: Voxel[] = [], hullIds: number[] = [];
    torchAnchors.length = 0;
    for (const b of blocks) { const s = SPECS[b.type], c = blockCenter(b);
      if (['wood', 'stone', 'armor'].includes(b.type)) { hull.push({ x: c.x, y: c.y, z: c.z, sx: b.size - .025, sy: .97, sz: b.size - .025, color: s.color, atlasTile: s.atlasTile }); hullIds.push(b.id); }
      else {
        const root = new THREE.Group(), model = s.weapon ? createWeapon(b.type, 0) : equipment(b.type);
        root.position.set(c.x, b.y, c.z);
        root.rotation.y = -b.dir * Math.PI / 2;
        if (b.size > 1) model.scale.set(b.size, Math.min(b.size, 2), b.size);
        if (s.weapon) model.getObjectByName('weapon-head')!.rotation.y = combat.weaponYaw(b.id);
        if (b.type === 'torch') torchAnchors.push(model.getObjectByName(TORCH_LIGHT_ANCHOR)!);
        root.add(model); root.userData.blockId = b.id; construction.add(root); blockVisuals.set(b.id, root);
      }
    }
    if (hull.length) { const mesh = batch(construction, hull); mesh.userData.blockIds = hullIds; }
    const footprint = blocks.filter(b => b.y === 0 || b.type === 'float');
    if (footprint.length) {
      const left = Math.min(...footprint.map(b => b.x - .5)), right = Math.max(...footprint.map(b => b.x + b.size - .5));
      const bow = Math.min(...footprint.map(b => b.z - .5)), stern = Math.max(...footprint.map(b => b.z + b.size - .5));
      hullBounds = { centerX: (left + right) / 2, centerZ: (bow + stern) / 2, halfWidth: (right - left) / 2, halfLength: (stern - bow) / 2 };
    }
    combat.rebuildSupport(grid); updateHotbar(); updateHUD();
  }
  function updateHand() {
    for (const c of [...hand.children]) disposeObject(c); const slot = currentSlot();
    if (slot.type) { const model = SPECS[slot.type].weapon ? createWeapon(slot.type, 0) : ['wood', 'stone', 'armor'].includes(slot.type) ? new THREE.Group() : equipment(slot.type); if (['wood', 'stone', 'armor'].includes(slot.type)) box(model, 0, .5, 0, 1, 1, 1, SPECS[slot.type].color); model.scale.setScalar(slot.type === 'sail' ? .085 : .22); model.rotation.set(.1, -.6, .04); hand.add(model); }
    else { const tool = new THREE.Group(); box(tool, 0, 0, 0, .055, .42, .055, 0x867a97); box(tool, .02, .2, 0, .34, .065, .07, 0xc5bad4); const light = ball(tool, .15, .2, 0, .07, 0xd2c5e4); light.material = new THREE.MeshStandardMaterial({ color: 0xd2c5e4, emissive: 0x9581b1, emissiveIntensity: .7 }); tool.rotation.z = -.4; hand.add(tool); }
  }
  function updateHotbar() {
    const root = $('hotbar'), scrollLeft = root.scrollLeft;
    root.replaceChildren();
    hotbar.forEach((slot, i) => {
      const button = document.createElement('button'), count = slot.type ? inventory[itemKey(slot.type, slot.size)] ?? 0 : 0;
      const empty = !!slot.type && count <= 0;
      button.className = `slot${i === state.selected ? ' selected' : ''}${empty ? ' empty' : ''}`;
      button.title = empty ? 'Пустая ячейка' : slot.type ? `${SPECS[slot.type].label} · ${slot.size}×${slot.size} · ${count} шт.` : 'Рука души · добыча и взаимодействие';
      button.setAttribute('aria-label', button.title); button.setAttribute('aria-pressed', String(i === state.selected));
      button.innerHTML = `<span class="slot-index">${i + 1}</span>`;
      if (!empty) button.innerHTML += icon(slot.type ?? 'hand', 'slot-icon');
      if (slot.type && !empty) button.innerHTML += `<span class="slot-count">${count}</span>${slot.size > 1 ? `<span class="slot-size">${slot.size}×${slot.size}</span>` : ''}`;
      button.onclick = () => selectSlot(i); root.append(button);
    });
    root.scrollLeft = scrollLeft;
  }
  function selectSlot(i: number) { state.selected = (i + hotbar.length) % hotbar.length; updateHotbar(); updateHand(); }
  function nodeName(n: ResourceNode) { return n.kind === 'log' ? 'Пальма' : n.kind === 'stone' ? 'Каменная глыба' : n.kind === 'ore' ? 'Рудная жила' : 'Кристаллы эфира'; }
  function blockOfHit(hit: THREE.Intersection): Block | null { let o: THREE.Object3D | null = hit.object; while (o) { const id = o.userData.blockId ?? (o.userData.blockIds && hit.instanceId !== undefined ? o.userData.blockIds[hit.instanceId] : undefined); if (id !== undefined) return blocks.find(b => b.id === id) ?? null; o = o.parent; } return null; }
  function nodeOfObject(object: THREE.Object3D) { let o: THREE.Object3D | null = object; while (o) { if (o.userData.resourceId) return world.nodes.find(n => n.id === o!.userData.resourceId) ?? null; o = o.parent; } return null; }
  function updateAim() {
    nearbyChest = undefined; aimedBlock = null; aimedNode = null; aimedChart = false; blockHit = null; candidate = null; ghost.visible = false;
    if (state.driving || state.station || state.chart || state.ended || blueprint.open || blueprintLanding > 0) return;
    let closest = 2.2;
    for (const chest of world.chests) {
      if (!chest.available) continue;
      const target = chest.ready ? chest.position.clone().add(chest.reward.position) : chest.position;
      const distance = target.distanceTo(soul);
      if (distance < closest) { nearbyChest = chest; closest = distance; }
    }
    camera.updateMatrixWorld(); ship.updateWorldMatrix(true, true); setSoulAimRay(ray, camera, soul);
    const hits = ray.intersectObjects([construction, ...(chartGroup.visible ? [chartGroup] : []), ...world.nodes.map(n => n.group)], true).filter(h => withinSoulReach(h.point, soul));
    for (const h of hits) { let o: THREE.Object3D | null = h.object; while (o) { if (o.userData.chart) aimedChart = true; o = o.parent; } if (aimedChart) break;
      const b = blockOfHit(h); if (b) { aimedBlock = b; blockHit = h; break; } const n = nodeOfObject(h.object); if (n && n.amount > 0) { aimedNode = n; break; }
    }
    const slot = currentSlot();
    if (slot.type && aimedBlock && blockHit) {
      const b = aimedBlock, local = ship.worldToLocal(blockHit.point.clone()); const normal = blockHit.face?.normal.clone() ?? new THREE.Vector3(0, 1, 0); normal.transformDirection(blockHit.object.matrixWorld); normal.transformDirection(ship.matrixWorld.clone().invert());
      const axis = Math.abs(normal.y) >= Math.max(Math.abs(normal.x), Math.abs(normal.z)) ? 'y' : Math.abs(normal.x) > Math.abs(normal.z) ? 'x' : 'z';
      let x = Math.floor(local.x + .5 - (slot.size - 1) / 2), y = b.y, z = Math.floor(local.z + .5 - (slot.size - 1) / 2);
      if (axis === 'y') y = b.y + (normal.y >= 0 ? 1 : -1); else if (axis === 'x') x = normal.x >= 0 ? b.x + b.size : b.x - slot.size; else z = normal.z >= 0 ? b.z + b.size : b.z - slot.size;
      const footprint = { x, y, z, size: slot.size };
      const center = ship.localToWorld(new THREE.Vector3(x + (slot.size - 1) / 2, y + .5, z + (slot.size - 1) / 2));
      const error = placementError(blocks, footprint)
        || (hero?.overlapsBlock(center, slot.size) ? 'Отойди от места установки' : '')
        || ((inventory[itemKey(slot.type, slot.size)] ?? 0) < 1 ? 'Нет готового блока этого размера' : '');
      candidate = { ...footprint, error };
      ghost.position.set(x + (slot.size - 1) / 2, y + .5, z + (slot.size - 1) / 2); ghost.scale.set(slot.size, .98, slot.size); ghost.visible = true; directionArrow.setDirection(new THREE.Vector3(Math.sin(state.rotation*Math.PI/2),0,-Math.cos(state.rotation*Math.PI/2))); ghostMaterial.color.copy(error ? palette.colors.danger : palette.colors.accent); (ghostBorder.material as THREE.LineBasicMaterial).color.copy(ghostMaterial.color);
    }
  }
  function place() {
    if (!candidate || !currentSlot().type) return; if (candidate.error) { notify(candidate.error); return; } const slot = currentSlot(), type = slot.type!, s = SPECS[type];
    blocks.push({ id: nextId++, x: candidate.x, y: candidate.y, z: candidate.z, size: slot.size, type, dir: state.rotation, hp: s.hp * slot.size * slot.size, cooldown: 0 }); inventory[itemKey(type, slot.size)]--;
    particles.emit('dust', ship.localToWorld(new THREE.Vector3(candidate.x, candidate.y + .7, candidate.z)), SPECS[type].color, 13);
    state.swing = 1; audio.play('place'); rebuildShip(); updateAim();
    void saveWorld(true);
  }
  function dismantle() {
    if (!aimedBlock || state.driving || state.station) return; const b = aimedBlock;
    if (b.y === 0 && stats().hullArea - b.size ** 2 < 12) { notify('Слишком мало корпуса, чтобы держаться на воде'); return; }
    if (b.type === 'cargo' && totalResources(cargo) > shipCargoCapacity(blocks.filter(block => block !== b))) { notify('Сначала освободи последний трюм'); return; }
    blocks = blocks.filter(o => o !== b); if (b.hp >= SPECS[b.type].hp * b.size * b.size * .999) inventory[itemKey(b.type, b.size)] = (inventory[itemKey(b.type, b.size)] ?? 0) + 1; else { const cost = craftCost(b.type, b.size); for (const [k, v] of Object.entries(cost)) giveResource(k as Resource, Math.floor(v! * .3), soul); } combat.debris(ship.localToWorld(new THREE.Vector3(b.x, b.y + .5, b.z)), SPECS[b.type].color, 4); state.swing = 1; rebuildShip(); updateAim();
    void saveWorld(true);
  }
  type FlyingLoot = { mesh: THREE.Mesh; start: THREE.Vector3; destination: 'cargo' | 'bag'; progress: number }; const flyingLoot: FlyingLoot[] = [];
  function giveResource(kind: Resource, amount: number, position: THREE.Vector3) {
    const toCargo = nearCargo(position), target = toCargo ? cargo : backpack, capacity = toCargo ? cargoCapacity() : 30, accepted = addResource(target, kind, amount, capacity);
    if (accepted > 0) {
      audio.play('loot');
      const material = kind === 'crystal' ? paletteMaterial('crystal', .55, .85) : mat(resourceColors[kind]);
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(.1, 0), material);
      mesh.position.copy(position).add(new THREE.Vector3(0, .6, 0)); scene.add(mesh);
      flyingLoot.push({ mesh, start: mesh.position.clone(), destination: toCargo ? 'cargo' : 'bag', progress: 0 });
    }
    return accepted;
  }
  function strike() {
    if (!state.active || state.paused || state.driving || state.station || state.chart || hitCooldown > 0) return; hitCooldown = .32; state.swing = 1;
    if (currentSlot().type) { updateAim(); place(); return; }
    updateAim(); if (aimedNode) { const n = aimedNode; if (n.group.position.y < -100) return;
      n.hp--; audio.play('mine'); particles.emit('dust', n.position.clone().add(new THREE.Vector3(0, .6, 0)), resourceColors[n.kind], 10); combat.debris(n.position.clone().add(new THREE.Vector3(0, 1, 0)), resourceColors[n.kind], 4);
      if (n.hp <= 0) {
        const wanted = Math.min(n.amount, n.kind === 'crystal' ? 1 : 7);
        const taken = giveResource(n.kind, wanted, n.position);
        if (taken <= 0) { notify(nearCargo(n.position) ? 'Трюм полон' : 'Рюкзак полон. Подведи корабль ближе'); n.hp = 1; return; }
        n.amount -= taken; n.hp = n.maxHp; world.record(n);
        if (n.amount <= 0) combat.debris(n.position.clone().add(new THREE.Vector3(0, 1.5, 0)), resourceColors[n.kind], 15);
        void saveWorld(true);
      }
    } else combat.soulAttack(ray, soul);
  }
  function nearestEquipment(type: BlockType, distance: number) { return blocks.filter(b => b.type === type).map(b => ({ b, distance: ship.localToWorld(new THREE.Vector3(b.x, b.y + .7, b.z)).distanceTo(soul) })).filter(v => v.distance < distance).sort((a, b) => a.distance - b.distance)[0]?.b; }
  function interact() {
    if (state.ended) return; if (state.station) { closeStation(); return; } if (state.driving) { leaveHelm(); return; } if (state.chart) { state.chart = false; chartGroup.visible = !!legacyHull; document.body.classList.remove('chart'); yaw = mapYaw; return; }
    if (canBoard()) {
      const local = ship.worldToLocal(soul.clone());
      hero?.teleport(deckPosition(local.x, local.z)); soulCamera.reset(); return;
    }
    updateAim();
    if (nearbyChest) {
      const chest = nearbyChest;
      const point = chest.position.clone().add(chest.ready ? chest.reward.position : new THREE.Vector3(0, .65, 0));
      if (chest.ready && world.collectChest(chest)) {
        const key = itemKey(chest.type);
        inventory[key] = (inventory[key] ?? 0) + 1;
        updateHotbar();
        notify(`Подобрано · ${SPECS[chest.type].label}`);
      } else if (!world.openChest(chest)) {
        return;
      }
      audio.play('loot');
      particles.emit('spark', point, 0xffbf62, 22);
      updateAim();
      updateHUD();
      void saveWorld(true);
      return;
    }
    if (aimedBlock?.type === 'torch') { dismantle(); return; }
    if (aimedChart || (chartGroup.visible && ship.worldToLocal(soul.clone()).distanceTo(chartGroup.position) < 1.65)) { openBlueprint(); return; }
    const b = aimedBlock && ['helm', 'workbench', 'cargo'].includes(aimedBlock.type) ? aimedBlock : nearestEquipment('cargo', 2) ?? nearestEquipment('helm', 2.7);
    if (!b) return;
    const distance = ship.localToWorld(new THREE.Vector3(b.x, b.y + .7, b.z)).distanceTo(soul); if (distance > 4.5) return;
    if (b.type === 'helm') { mountedHelm = b; hero?.setEnabled(false); state.driving = true; state.anchored = false; state.paused = false; state.active = true; yaw = state.yaw; pitch = -.2; document.body.classList.add('driving'); selectSlot(0); notify('Ты у штурвала. Якорь поднят'); }
    else if (b.type === 'workbench' || b.type === 'cargo') openStation(b.type);
  }
  function canBoard() {
    if (!hero?.swimming) return false;
    const local = ship.worldToLocal(soul.clone());
    const { centerX, centerZ, halfWidth, halfLength } = hullBounds;
    const dx = Math.max(0, Math.abs(local.x - centerX) - halfWidth);
    const dz = Math.max(0, Math.abs(local.z - centerZ) - halfLength);
    return Math.hypot(dx, dz) < 2.2;
  }
  function leaveHelm() {
    const p = deckPosition(mountedHelm?.x, (mountedHelm?.z ?? 3) + 1);
    hero?.teleport(p); hero?.setEnabled(true); mountedHelm = undefined;
    soulCamera.reset();
    state.driving = false; yaw = state.yaw; pitch = -.2; document.body.classList.remove('driving');
  }
  function openStation(station: 'workbench' | 'cargo') {
    state.station = station;
    state.paused = true;
    pressed = false;
    lookDrag = false;
    keys.clear();
    ghost.visible = false;
    document.exitPointerLock?.();
    document.body.classList.add('station-open');
    selectedRecipe = station === 'workbench' ? RECIPES.find(recipe => recipe.id === 'wood') : undefined;
    craftSize = 1;
    recipeSearch.value = '';
    $('stationFeedback').textContent = '';
    $('cargoFeedback').textContent = '';
    renderStation();
    selectStationView('catalog');
    stationPanel.showModal();
  }
  function selectStationView(view: string) {
    stationPanel.dataset.view = view;
    stationViews.querySelectorAll<HTMLButtonElement>('button').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.stationView === view));
    });
  }
  function closeStation() {
    state.station = null;
    state.paused = false;
    document.body.classList.remove('station-open');
    stationPanel.close();
    lockMouse();
    updateHand();
  }
  function available() { const out = emptyResources(); for (const k of Object.keys(out) as Resource[]) out[k] = cargo[k] + backpack[k]; return out; }
  function spend(cost: Partial<Resources>) { const combined = available(); if (!pay(combined, cost)) return false; for (const [k, amount] of Object.entries(cost)) { const key = k as Resource, fromCargo = Math.min(cargo[key], amount!); cargo[key] -= fromCargo; backpack[key] -= amount! - fromCargo; } return true; }
  function assignHotbar(type: BlockType, size: BlockSize) {
    let index = hotbar.findIndex(s => s.type === type && s.size === size);
    if (index < 0) {
      index = state.selected || 1;
      hotbar[index] = { type, size };
    }
    selectSlot(index);
    if (inventoryPanel.open) closeInventory();
    else if (state.station) closeStation();
  }
  function renderInventory() {
    previousInventorySlots = inventorySlots(available(), inventory, previousInventorySlots);
    const pageCount = previousInventorySlots.length / INVENTORY_SLOTS;
    inventoryPage = Math.max(0, Math.min(pageCount - 1, inventoryPage));
    $('inventoryPages').classList.toggle('hidden', pageCount === 1);
    $('inventoryPage').textContent = `${inventoryPage + 1} / ${pageCount}`;
    $<HTMLButtonElement>('inventoryPrev').disabled = inventoryPage === 0;
    $<HTMLButtonElement>('inventoryNext').disabled = inventoryPage + 1 === pageCount;
    const cells = previousInventorySlots.slice(inventoryPage * INVENTORY_SLOTS, (inventoryPage + 1) * INVENTORY_SLOTS).map(stack => {
      if (!stack) {
        const empty = document.createElement('div');
        empty.className = 'inventory-cell'; empty.setAttribute('aria-hidden', 'true');
        return empty;
      }
      const block = stack.kind === 'block' ? stack : null;
      const resource = stack.kind === 'resource' ? stack.resource : null;
      const cell = document.createElement(block ? 'button' : 'div');
      cell.className = 'inventory-cell occupied';
      const name = resource ? RESOURCE_NAMES[resource] : SPECS[block!.type].label;
      const size = block && block.size > 1 ? `${block.size}×${block.size}` : '';
      const label = `${name}${size ? ' · ' + size : ''} · ${stack.count} шт.`;
      cell.title = label; cell.setAttribute('aria-label', label);
      if (resource) cell.setAttribute('role', 'img');
      cell.innerHTML = `${icon(resource ? `resource-${resource}` : block!.type, 'inventory-cell-icon')}<span class="inventory-cell-count">${stack.count}</span>${size ? `<span class="inventory-cell-size">${size}</span>` : ''}`;
      if (block) cell.onclick = () => assignHotbar(block.type, block.size);
      return cell;
    });
    $('inventoryGrid').replaceChildren(...cells);
  }
  function toggleInventory() {
    if (inventoryPanel.open) { closeInventory(); return; }
    if (state.ended) return;
    inventoryWasPaused = state.paused;
    inventoryHadMouse = document.pointerLockElement === canvas;
    state.paused = true; pressed = false; lookDrag = false; keys.clear(); ghost.visible = false;
    $<HTMLButtonElement>('inventoryCraft').disabled = state.driving || state.chart;
    renderInventory(); inventoryPanel.showModal();
    if (inventoryHadMouse) document.exitPointerLock();
    updateHUD();
  }
  function closeInventory() {
    inventoryPanel.close();
    state.paused = inventoryWasPaused;
    if (state.station) $('stationClose').focus();
    else if (inventoryHadMouse && !state.paused) lockMouse();
    else canvas.focus();
    updateHUD();
  }
  function openSettings() {
    if (settingsPanel.open || state.station || inventoryPanel.open || state.ended || blueprint.open) return;
    $('settingsSaveStatus').textContent = '';
    settingsWasPaused = state.paused;
    settingsHadMouse = document.pointerLockElement === canvas;
    state.paused = true; pressed = false; lookDrag = false; keys.clear(); ghost.visible = false;
    settingsPanel.showModal();
    if (settingsHadMouse) document.exitPointerLock();
    updateHUD();
  }
  function closeSettings() {
    if (!settingsPanel.open) return;
    settingsPanel.close();
    state.paused = settingsWasPaused;
    if (settingsHadMouse && !state.paused) lockMouse();
    else settingsOpen.focus();
    updateHUD();
  }
  function openBlueprint() {
    if (blueprint.open || blueprintLanding > 0 || inventoryPanel.open || settingsPanel.open || state.station || state.ended) return;
    blueprintHadMouse = document.pointerLockElement === canvas;
    blueprintWasPaused = state.paused;
    state.paused = true;
    state.chart = false;
    chartGroup.visible = !!legacyHull;
    document.body.classList.remove('chart');
    document.body.classList.add('blueprint-open');
    pressed = false; lookDrag = false; keys.clear(); ghost.visible = false;
    const draft = pendingBlueprint;
    blueprint.enter(new BlueprintDraft(draft?.blocks ?? blocks, draft?.inventory ?? inventory, draft?.nextId ?? nextId, totalResources(cargo)));
    pendingBlueprint = undefined;
    if (blueprintHadMouse) document.exitPointerLock();
    canvas.focus();
  }
  function closeBlueprint() {
    const edited = blueprint.close();
    if (!edited) return;
    const old = new Set(blocks.map(b => b.id));
    const changed = edited.blocks.length !== old.size || edited.blocks.some(b => !old.has(b.id));
    if (changed) {
      const overlapsHero = edited.blocks.some(b => {
        if (old.has(b.id)) return false;
        const { x, y, z } = blockCenter(b);
        return hero?.overlapsBlock(ship.localToWorld(new THREE.Vector3(x, y, z)), b.size);
      });
      blocks = edited.blocks;
      inventory = edited.inventory;
      nextId = edited.nextId;
      rebuildShip();
      if (overlapsHero && !state.driving) {
        const local = ship.worldToLocal(soul.clone());
        hero?.teleport(deckPosition(local.x, local.z));
        soulCamera.reset();
      }
      updateHand();
    }
    void saveWorld(true);
    document.body.classList.remove('blueprint-open');
    state.paused = blueprintWasPaused;
    blueprintLanding = .55;
    keys.clear(); pressed = false; lookDrag = false;
    if (blueprintHadMouse && !state.paused) lockMouse();
    else canvas.focus();
    updateHUD();
  }
  function resourceRows(resources: Resources) {
    return (Object.keys(RESOURCE_NAMES) as Resource[])
      .filter(kind => resources[kind] > 0)
      .map(kind => `<div class="resource-row"><span>${icon(`resource-${kind}`, 'resource-icon')}${RESOURCE_NAMES[kind]}</span><b>${resources[kind]}</b></div>`)
      .join('');
  }
  function updateStationResources() {
    const empty = '<p class="storage-empty">Пусто</p>';
    $('resourceList').innerHTML = resourceRows(cargo) || empty;
    $('backpackList').innerHTML = resourceRows(backpack) || empty;
    const cargoTotal = totalResources(cargo), capacity = cargoCapacity(), bagTotal = totalResources(backpack);
    $('cargoCapacity').textContent = `Трюм · ${cargoTotal} / ${capacity}`;
    $('backpackCapacity').textContent = `${bagTotal} / 30`;
    const cargoMeter = $<HTMLProgressElement>('cargoMeter');
    cargoMeter.max = capacity || 1;
    cargoMeter.value = cargoTotal;
    $<HTMLProgressElement>('backpackMeter').value = bagTotal;
    $<HTMLButtonElement>('transferBtn').disabled = bagTotal === 0 || cargoTotal >= capacity;
  }
  function recipeSize(recipe: Recipe) {
    return 'type' in recipe && SPECS[recipe.type].scalable ? craftSize : 1;
  }
  function recipeCost(recipe: Recipe) {
    return 'type' in recipe ? craftCost(recipe.type, recipeSize(recipe)) : recipe.input;
  }
  function hasIngredients(cost: Partial<Resources>, stock: Resources) {
    return (Object.entries(cost) as [Resource, number][]).every(([kind, amount]) => stock[kind] >= amount);
  }
  function renderRecipeDetails() {
    const recipe = selectedRecipe;
    const sizeControls = $('sizeControls');
    const actions = $('recipeActions');
    const details = $('recipeDetails');
    const ingredients = $('recipeIngredients');
    actions.hidden = !recipe;
    stationViews.querySelector<HTMLButtonElement>('[data-station-view="recipe"]')!.disabled = !recipe;
    sizeControls.hidden = !recipe || !('type' in recipe) || !SPECS[recipe.type].scalable;
    if (!recipe) {
      details.innerHTML = '<p class="catalog-empty">Выбери рецепт из каталога.</p>';
      ingredients.replaceChildren();
      return;
    }

    const size = recipeSize(recipe);
    const spec = 'type' in recipe ? SPECS[recipe.type] : undefined;
    const stats = spec ? [
      ['Прочность', spec.hp * size ** 2],
      ['Масса', `${spec.weight * size ** 2} т`],
      ...(spec.range ? [['Дальность', `${spec.range} м`]] : []),
    ] : [['Выход', 'output' in recipe ? `${recipe.output.amount} шт.` : '']];
    const stock = available();
    const cost = recipeCost(recipe);
    details.innerHTML = `
      <div class="recipe-detail-heading">
        <span class="detail-emblem">${icon(recipe.icon, 'detail-title-icon')}</span>
        <div><h2>${recipe.title}</h2><p>${recipe.description}</p></div>
      </div>
      <div class="recipe-preview">
        <span class="preview-ring" aria-hidden="true"></span>
        ${icon(recipe.icon, 'detail-preview-icon')}
        <span class="preview-size">${spec ? `${size}×${size}` : 'Переработка'}</span>
      </div>
      <dl class="recipe-stats">${stats.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
    ingredients.innerHTML = `<h3>Требуется</h3>${(Object.entries(cost) as [Resource, number][]).map(([kind, amount]) =>
      `<div class="ingredient-row${stock[kind] < amount ? ' missing' : ''}">${icon(`resource-${kind}`, 'resource-icon')}<span>${RESOURCE_NAMES[kind]} ×${amount}</span><small>В наличии ${stock[kind]}</small></div>`
    ).join('')}`;
    sizeControls.querySelectorAll('button').forEach(button => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.size) === size));
    });
    const craft = $<HTMLButtonElement>('craftRecipe'), take = $<HTMLButtonElement>('takeRecipe');
    craft.disabled = !hasIngredients(cost, stock);
    craft.textContent = 'type' in recipe ? 'Создать' : 'Переработать';
    take.hidden = !('type' in recipe);
    if ('type' in recipe) {
      const count = inventory[itemKey(recipe.type, size)] ?? 0;
      take.disabled = count === 0;
      take.textContent = count ? `В руку · ${count}` : 'В руку';
    }
  }
  function craftSelectedRecipe() {
    const recipe = selectedRecipe;
    if (!recipe) return;
    const cost = recipeCost(recipe);
    if ('output' in recipe) {
      const freed = Object.values(cost).reduce((sum, amount) => sum + amount, 0);
      const room = cargoCapacity() - totalResources(cargo) + 30 - totalResources(backpack);
      if (room + freed < recipe.output.amount) {
        $('stationFeedback').textContent = 'Недостаточно места для результата';
        return;
      }
    }
    if (!spend(cost)) return;
    if ('type' in recipe) {
      const key = itemKey(recipe.type, recipeSize(recipe));
      inventory[key] = (inventory[key] ?? 0) + 1;
    } else {
      addOutputResource(recipe.output.resource, recipe.output.amount);
    }
    audio.play('place');
    $('stationFeedback').textContent = `Готово · ${recipe.title}`;
    renderRecipeDetails();
    updateHotbar();
    void saveWorld(true);
  }
  function renderRecipeCatalog(recipes: Recipe[]) {
    const query = recipeSearch.value.trim().toLocaleLowerCase('ru');
    const groups = RECIPE_GROUPS.filter(group => recipes.some(recipe => recipe.group === group.id));
    const filtered = recipes.filter(recipe => `${recipe.title} ${recipe.description}`.toLocaleLowerCase('ru').includes(query));
    if (!selectedRecipe || !filtered.includes(selectedRecipe)) {
      selectedRecipe = filtered[0];
      craftSize = 1;
    }

    const list = $('recipeList');
    list.replaceChildren();
    for (const group of groups) {
      const entries = filtered.filter(recipe => recipe.group === group.id);
      if (!entries.length) continue;
      const section = document.createElement('section');
      section.className = 'recipe-group';
      section.innerHTML = `<h3>${icon(group.icon, 'group-icon')}${group.label}<small>${entries.length}</small></h3><div class="recipe-grid"></div>`;
      const grid = section.querySelector('.recipe-grid')!;
      for (const recipe of entries) {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'recipe-tile';
        tile.setAttribute('aria-pressed', String(recipe === selectedRecipe));
        tile.innerHTML = `${icon(recipe.icon, 'recipe-tile-icon')}<span>${recipe.title}</span>`;
        tile.onclick = () => {
          list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
          tile.setAttribute('aria-pressed', 'true');
          if (selectedRecipe !== recipe) craftSize = 1;
          selectedRecipe = recipe;
          $('stationFeedback').textContent = '';
          renderRecipeDetails();
          if (compactStation.matches) {
            selectStationView('recipe');
            stationViews.querySelector<HTMLButtonElement>('[data-station-view="recipe"]')!.focus();
          }
        };
        grid.append(tile);
      }
      list.append(section);
    }
    if (!filtered.length) list.innerHTML = '<p class="catalog-empty">Рецепты не найдены.</p>';
    renderRecipeDetails();
  }
  function renderCargoInventory() {
    const list = $('inventoryList');
    list.replaceChildren();
    for (const [key, count] of Object.entries(inventory)) {
      const [type, size] = key.split(':') as [BlockType, string];
      if (count <= 0 || !Object.hasOwn(SPECS, type)) continue;
      const row = document.createElement('div');
      row.className = 'inventory-item';
      row.innerHTML = `${icon(type, 'recipe-icon')}<span>${SPECS[type].label}<br><small>${size}×${size} · ${count} шт.</small></span><button type="button" class="secondary">В руку</button>`;
      row.querySelector('button')!.onclick = () => assignHotbar(type, Number(size) as BlockSize);
      list.append(row);
    }
    if (!list.children.length) list.innerHTML = '<p class="catalog-empty">Готовых блоков пока нет.</p>';
  }
  function renderStation() {
    const station = state.station;
    if (!station) return;
    const cargoView = station === 'cargo';
    stationPanel.classList.toggle('cargo-view', cargoView);
    stationViews.querySelector<HTMLButtonElement>('[data-station-view="catalog"]')!.textContent = cargoView ? 'Блоки' : 'Каталог';
    $('stationTitle').textContent = SPECS[station].label;
    $('stationIcon').innerHTML = icon(station, 'station-icon');
    $('catalogTitle').textContent = cargoView ? 'Готовые блоки' : 'Каталог рецептов';
    for (const id of ['recipeSearchField', 'recipeDetail']) $(id).hidden = cargoView;
    stationViews.querySelector<HTMLButtonElement>('[data-station-view="stock"]')!.hidden = !cargoView;
    stationViews.querySelector<HTMLButtonElement>('[data-station-view="recipe"]')!.hidden = cargoView;
    $('recipeList').classList.toggle('hidden', cargoView);
    $('inventoryList').classList.toggle('hidden', !cargoView);
    if (cargoView) {
      updateStationResources();
      renderCargoInventory();
      return;
    }
    renderRecipeCatalog(RECIPES);
  }
  function addOutputResource(kind: Resource, amount: number) { const accepted = addResource(cargo, kind, amount, cargoCapacity()); addResource(backpack, kind, amount - accepted, 30); }
  async function saveWorld(silent = false) {
    if (state.ended) return false;
    const position = mountedHelm ? deckPosition(mountedHelm.x, mountedHelm.z + 1) : soul;
    const draft = blueprint.progress ?? pendingBlueprint;
    try {
      const snapshot: Save = {
        version: 5, legacyHull, chests: { ...world.chestProgress }, blocks: blocks.map(b => ({ ...b, cooldown: 0 })), inventory: { ...inventory }, cargo: { ...cargo }, backpack: { ...backpack },
        elapsed: state.elapsed, health: state.health, seed: world.seed, depleted: { ...world.depleted },
        ship: { x: ship.position.x, y: ship.position.y, z: ship.position.z, yaw: state.yaw },
        soul: { x: position.x, y: position.y, z: position.z, yaw, pitch },
        wave: combat.wave, nextWave: combat.nextWave, kills: combat.kills, hotbar: hotbar.map(s => ({ ...s })),
      };
      if (draft) snapshot.blueprint = { blocks: draft.blocks, inventory: draft.inventory, nextId: draft.nextId };
      await storeWorld(snapshot, worldSlot);
      saveFailed = false;
      if (!silent) notify('Мир сохранён в этом браузере');
      return true;
    } catch {
      if (!silent || !saveFailed) notify('Не удалось сохранить мир в браузере');
      saveFailed = true;
      return false;
    }
  }
  function checkpointSession() {
    if (state.active || blueprint.open) void saveWorld(true);
  }
  function drawChart() {
    const ctx = chartCtx; ctx.fillStyle = '#c3c19a'; ctx.fillRect(0, 0, 1024, 768); ctx.fillStyle = '#6d6479'; ctx.globalAlpha = .12; for (let i = 0; i < 768; i += 4) ctx.fillRect(0, i, 1024, 1); ctx.globalAlpha = 1; ctx.strokeStyle = '#5e546d44'; ctx.lineWidth = 1;
    for (let x = 48; x < 1024; x += 64) { ctx.beginPath(); ctx.moveTo(x, 50); ctx.lineTo(x, 708); ctx.stroke(); } for (let y = 50; y < 710; y += 64) { ctx.beginPath(); ctx.moveTo(45, y); ctx.lineTo(975, y); ctx.stroke(); }
    ctx.fillStyle = '#493d59'; ctx.font = '28px Georgia'; ctx.fillText('АРХИПЕЛАГ', 55, 40); ctx.font = '18px Arial'; ctx.fillText('Карта ближайших вод', 55, 742); ctx.fillText(`${Math.round(ship.position.x)} : ${Math.round(-ship.position.z)}`, 835, 742);
    for (const island of world.islands.values()) { const x = 512 + (island.center.x - ship.position.x) * 2.7, y = 384 + (island.center.z - ship.position.z) * 2.7; ctx.beginPath(); for (let i = 0; i < 30; i++) { const a = i / 30 * Math.PI * 2, r = island.radius * (1 + Math.sin(a * 3 + island.center.x) * .1); const px = x + Math.cos(a) * r * 2.7, py = y + Math.sin(a) * r * 2.7; i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py); } ctx.closePath(); ctx.fillStyle = '#7c6d90'; ctx.fill(); ctx.strokeStyle = '#5b4f6d'; ctx.lineWidth = 2; ctx.stroke(); for (const node of island.nodes) if (node.amount > 0) { ctx.fillStyle = node.kind === 'crystal' ? '#cabae0' : node.kind === 'ore' ? '#525668' : '#8b7ba2'; ctx.fillRect(512 + (node.position.x - ship.position.x) * 2.7, 384 + (node.position.z - ship.position.z) * 2.7, 4, 4); } }
    ctx.save(); ctx.translate(512, 384); ctx.rotate(-state.yaw); ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(-9, 12); ctx.lineTo(0, 8); ctx.lineTo(9, 12); ctx.closePath(); ctx.fillStyle = '#2c324c'; ctx.fill(); ctx.restore(); ctx.strokeStyle = '#473a59'; ctx.beginPath(); ctx.arc(923, 96, 30, 0, Math.PI * 2); ctx.stroke(); ctx.font = '20px Georgia'; ctx.fillStyle = '#473a59'; ctx.fillText('N', 916, 52); ctx.beginPath(); ctx.moveTo(923, 70); ctx.lineTo(912, 109); ctx.lineTo(923, 99); ctx.lineTo(934, 109); ctx.closePath(); ctx.fill(); chartTexture.needsUpdate = true;
  }
  function moveShip(dt: number) {
    if (!physics) return;
    const throttle = state.driving ? (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) : 0;
    const steering = state.driving ? (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) : 0;
    stats(); physics.step(dt, { throttle, steering, anchored: state.anchored }); physics.sync(ship); ship.updateWorldMatrix(true, true); state.yaw = physics.yaw; state.speed = physics.speed;
    if (physics.grounded && !state.grounded) notify('Корабль коснулся берега. Дай задний ход'); state.grounded = physics.grounded;
    if (mountedHelm) soul.copy(ship.localToWorld(new THREE.Vector3(mountedHelm.x, mountedHelm.y + .65, mountedHelm.z)));
    const s = stats(); if (s.mass > s.buoyancy) state.health -= dt * (s.mass - s.buoyancy) * .12;
  }
  function updateCamera(dt: number) {
    if (state.chart) { const target = ship.localToWorld(chartGroup.position.clone().add(new THREE.Vector3(0, 1.15, 0))); camera.position.lerp(target, 1 - Math.exp(-dt * 10)); camera.up.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw)); camera.lookAt(ship.localToWorld(chartGroup.position.clone().add(new THREE.Vector3(0, .55, 0)))); hand.visible = false; soulBody.visible = false; return; }
    camera.up.set(0, 1, 0);
    if (state.driving) {
      shipCamera.update(ship.position, state.yaw, dt);
      hand.visible = false; soulBody.visible = true;
      const helm = mountedHelm;
      soulBody.position.copy(ship.localToWorld(new THREE.Vector3(helm?.x ?? 0, (helm?.y ?? 1) + 1.5, helm?.z ?? 3)));
      return;
    }
    soulBody.visible = true; soulBody.position.copy(soul); soulBody.rotation.y = yaw; soulCore.rotation.y = state.elapsed * .6; soulRing.rotation.z = state.elapsed * .3; halo.scale.setScalar(1 + Math.sin(state.elapsed * 2) * .06);
    soulCamera.update(soul, yaw, pitch, dt);
    hand.visible = !state.station; hand.position.set(.42, -.1 - state.swing * .04, -.08 - state.swing * .2); hand.rotation.z = -.2 - state.swing * .9;
  }
  let interactionItem: ItemIcon | undefined;
  function updateHUD() {
    const hp = Math.max(0, Math.ceil(state.health / 10));
    const healthFill = $('healthFill');
    $('healthValue').textContent = hp + '%'; healthFill.style.width = hp + '%';
    healthFill.classList.toggle('danger', hp < 30 || state.elapsed < damageUntil);
    healthFill.classList.toggle('healing', state.elapsed < healUntil);
    const seconds = Math.floor(state.elapsed), minutes = Math.floor(seconds / 60); $('sessionTimer').textContent = `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    const slot = currentSlot(); $('heldInfo').classList.toggle('hidden', !slot.type || state.driving || state.chart || !!state.station);
    if (slot.type) { const s = stats(); $('heldName').textContent = `${SPECS[slot.type].label} · ${slot.size}×${slot.size}`; $('heldStats').textContent = `${s.mass.toFixed(1)} т · ${blocks.length} / 200 блоков`; $('placementStatus').textContent = candidate?.error || (candidate ? 'Можно установить' : 'Нужна грань корабля'); $('placementStatus').classList.toggle('invalid', !!candidate?.error); }
    $('paused').classList.toggle('hidden', !state.paused || !state.active || !!state.station || state.ended || inventoryPanel.open || settingsPanel.open || startMenu.open);
    let name = '', action = '';
    let item: ItemIcon | undefined;
    if (state.driving) { if (state.grounded) { name = 'На мели'; action = 'Дай задний ход'; } else if (state.anchored) { name = 'Якорь опущен'; action = 'Пробел · поднять якорь'; } }
    else if (state.chart) { item = 'chart'; name = 'Карта ближайших вод'; action = 'E · отойти от стола'; }
    else if (canBoard()) { name = 'Корабль'; action = 'E · подняться на палубу'; }
    else if (nearbyChest) {
      item = nearbyChest.ready ? nearbyChest.type : 'cargo';
      name = nearbyChest.ready ? SPECS[nearbyChest.type].label : 'Сундук';
      action = nearbyChest.ready ? 'E · подобрать' : 'E · открыть';
    }
    else if (aimedChart) { item = 'chart'; name = 'Чертёжный стол'; action = 'E · чертёж   N · карта'; }
    else if (aimedNode) { item = `resource-${aimedNode.kind}`; name = nodeName(aimedNode); action = currentSlot().type ? 'Освободи руку для добычи' : 'ЛКМ · добывать'; }
    else if (aimedBlock?.type === 'torch') { item = 'torch'; name = SPECS.torch.label; action = 'E · снять факел'; }
    else if (aimedBlock && ['helm', 'workbench', 'cargo'].includes(aimedBlock.type)) { item = aimedBlock.type; name = SPECS[aimedBlock.type].label; action = 'E · ' + (aimedBlock.type === 'helm' ? 'встать за штурвал' : aimedBlock.type === 'cargo' ? 'открыть трюм' : 'работать'); }
    if (interactionItem !== item) {
      interactionItem = item;
      $('interactIcon').innerHTML = item ? icon(item, 'interaction-icon') : '';
    }
    $('interaction').classList.toggle('hidden', !name || !!state.station || state.paused || state.ended); $('interactName').textContent = name; $('interactAction').textContent = action; $('crosshair').classList.toggle('target', !!name); $('nodeMeter').classList.toggle('hidden', !aimedNode); if (aimedNode) ($('nodeMeter').firstElementChild as HTMLElement).style.width = `${aimedNode.hp / aimedNode.maxHp * 100}%`;
  }
  function end() { if (state.ended) return; state.ended = true; state.paused = true; state.driving = false; document.exitPointerLock?.(); $('lost').classList.remove('hidden'); $('lostStats').textContent = `${Math.floor(state.elapsed / 60)} мин в море · ${combat.kills} скелетов побеждено`; void deleteWorld(worldSlot).catch(console.error); }
  function lockMouse() { if (state.station || state.ended || inventoryPanel.open || settingsPanel.open || blueprint.open) return; if (!state.active && !saved) notify('WASD · движение   Пробел · прыжок   Tab · инвентарь'); canvas.focus(); audio.unlock(); state.active = true; state.paused = false; try { if (document.pointerLockElement !== canvas) { const result = canvas.requestPointerLock?.(); if (result) void result.catch(() => {}); } } catch { /* Drag look remains available on browsers without pointer lock. */ } updateHUD(); }
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    if (startMenu.open || !state.active) return;
    if (blueprint.open) { blueprint.pointerDown(e); return; }
    if (blueprintLanding > 0) return;
    if (state.station || state.ended || inventoryPanel.open || settingsPanel.open || blueprint.open) return;
    if (e.button === 0) { const alreadyActive = state.active && !state.paused; lockMouse(); if (alreadyActive) { pressed = true; strike(); } }
    if (e.button === 2) {
      if (!state.driving && document.pointerLockElement === canvas && currentSlot().type) { updateAim(); dismantle(); }
      else { lookDrag = true; dragX = e.clientX; dragY = e.clientY; }
    }
  });
  window.addEventListener('pointerup', e => { blueprint.pointerUp(e); pressed = false; lookDrag = false; });
  canvas.addEventListener('pointercancel', e => blueprint.pointerUp(e));
  canvas.addEventListener('pointermove', e => { if (blueprint.open) blueprint.pointerMove(e); });
  window.addEventListener('mousemove', e => {
    const locked = document.pointerLockElement === canvas;
    if (state.station || state.chart || state.paused || (!locked && !lookDrag)) return;
    const dx = locked ? e.movementX : e.clientX - dragX;
    const dy = locked ? e.movementY : e.clientY - dragY;
    if (state.driving) shipCamera.rotate(dx, dy);
    else {
      yaw -= dx * .0024;
      pitch = THREE.MathUtils.clamp(pitch - dy * .0024, -1.5, 1.5);
    }
    dragX = e.clientX; dragY = e.clientY;
  });
  canvas.addEventListener('wheel', e => { e.preventDefault(); if (blueprint.open) { blueprint.wheel(e); return; } if (!state.station && !state.driving) selectSlot(state.selected + (e.deltaY > 0 ? 1 : -1)); }, { passive: false });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && state.active && !state.station && !state.ended && !inventoryPanel.open && !settingsPanel.open && !blueprint.open) { state.paused = true; pressed = false; keys.clear(); updateHUD(); } });
  window.addEventListener('keydown', e => {
    if (startMenu.open || !state.active || settingsPanel.open) return;
    if (blueprint.open) { blueprint.key(e); return; }
    if (blueprintLanding > 0) return;
    if (state.station && !inventoryPanel.open) {
      if (e.code === 'KeyE' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.target !== recipeSearch) closeStation();
      return;
    }
    if (e.code === 'KeyB' && !inventoryPanel.open && !state.station && !e.ctrlKey && !e.metaKey) { e.preventDefault(); if (!e.repeat) openBlueprint(); return; }
    if (e.code === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      if (!e.repeat) toggleInventory();
      return;
    }
    if (inventoryPanel.open) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) { keys.add(e.code); return; }
    keys.add(e.code);
    if (e.code === 'KeyM') { notify(audio.toggle() ? 'Звук выключен' : 'Звук включён'); }
    if (e.code === 'KeyV') toggleGraphicsQuality();
    if (e.code === 'KeyN' && !state.driving && !state.chart) {
      const helm = legacyHull ? undefined : nearestEquipment('helm', 3);
      if (aimedChart || helm) {
        if (helm) chartGroup.position.set(helm.x, helm.y + .65, helm.z);
        state.chart = true;
        chartGroup.visible = true;
        mapYaw = yaw;
        document.body.classList.add('chart');
      }
    }
    if (e.code === 'KeyE') interact();
    if (/Digit[1-9]/.test(e.code)) selectSlot(Number(e.code.slice(5)) - 1);
    if (e.code === 'KeyQ') { state.rotation = (state.rotation + 1) % 4; notify(['К носу', 'Правый борт', 'К корме', 'Левый борт'][state.rotation]); }
    if (e.code === 'KeyR' && currentSlot().type && SPECS[currentSlot().type!].scalable) { const slot = currentSlot(); slot.size = slot.size === 1 ? 2 : slot.size === 2 ? 4 : 1; updateHotbar(); }
    if (e.code === 'Space' && !state.paused && !state.ended) {
      if (state.driving) { state.anchored = !state.anchored; notify(state.anchored ? 'Якорь опущен' : 'Якорь поднят'); }
      else if (!state.chart) hero?.jump();
    }
    if (e.code === 'Escape' && !document.pointerLockElement && !state.chart) {
      if (state.paused) { e.preventDefault(); openSettings(); }
      else { state.paused = true; pressed = false; keys.clear(); updateHUD(); }
    }
  });
  window.addEventListener('keyup', e => keys.delete(e.code));
  window.addEventListener('blur', () => { keys.clear(); pressed = false; lookDrag = false; if (state.active && !state.station && !state.ended) state.paused = true; checkpointSession(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) checkpointSession(); });
  window.addEventListener('pagehide', checkpointSession);
  const screenResize = new ResizeObserver(() => {
    camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    camera.updateProjectionMatrix();
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    quality.resize();
    redrawMenuBackdrop = true;
  });
  screenResize.observe(canvas);
  $('inventoryCraft').onclick = () => {
    inventoryPanel.close();
    openStation('workbench');
  };
  $('inventoryClose').onclick = closeInventory;
  $('inventoryPrev').onclick = () => { inventoryPage--; renderInventory(); };
  $('inventoryNext').onclick = () => { inventoryPage++; renderInventory(); };
  inventoryPanel.addEventListener('cancel', e => { e.preventDefault(); closeInventory(); });
  settingsOpen.onclick = openSettings;
  $('settingsClose').onclick = closeSettings;
  settingsPanel.addEventListener('cancel', e => { e.preventDefault(); closeSettings(); });
  $('settingsSave').onclick = async () => {
    $('settingsSaveStatus').textContent = await saveWorld(true) ? 'Мир сохранён в этом браузере' : 'Не удалось сохранить мир в браузере';
  };
  $('returnToMenu').onclick = () => {
    checkpointSession(); settingsPanel.close();
    state.paused = true; pressed = false; lookDrag = false; keys.clear();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    showStartMenu(); updateHUD();
  };
  startButton.onclick = () => {
    startMenu.close();
    if (pendingBlueprint) {
      audio.unlock();
      state.active = true; state.paused = false;
      openBlueprint();
    } else lockMouse();
  };
  $('stationClose').onclick = closeStation;
  stationPanel.addEventListener('cancel', event => { event.preventDefault(); closeStation(); });
  stationViews.querySelectorAll<HTMLButtonElement>('button').forEach(button => {
    button.onclick = () => selectStationView(button.dataset.stationView!);
  });
  $('touchInventory').onclick = () => { if (state.active) toggleInventory(); };
  $('touchBlueprint').onclick = () => { if (state.active) openBlueprint(); };
  $('transferBtn').onclick = () => {
    const moved = transferResources(backpack, cargo, cargoCapacity());
    $('cargoFeedback').textContent = moved ? 'Рюкзак разгружен в трюм' : 'Трюм полон или рюкзак пуст';
    renderStation();
    updateHUD();
    if (moved) void saveWorld(true);
  };
  recipeSearch.oninput = () => { $('stationFeedback').textContent = ''; renderStation(); };
  $('craftRecipe').onclick = craftSelectedRecipe;
  $('takeRecipe').onclick = () => {
    if (selectedRecipe && 'type' in selectedRecipe) assignHotbar(selectedRecipe.type, recipeSize(selectedRecipe));
  };
  $('sizeControls').querySelectorAll('button').forEach(button => {
    button.onclick = () => {
      craftSize = Number(button.dataset.size) as BlockSize;
      $('stationFeedback').textContent = '';
      renderRecipeDetails();
    };
  });
  $('restartBtn').onclick = async () => {
    try { await deleteWorld(worldSlot); location.reload(); }
    catch { $('lostStats').textContent = 'Не удалось сбросить сохранение в браузере. Попробуй ещё раз.'; }
  };

  const savedHeight = saved?.ship.y;
  physics = new ShipPhysics({ x: ship.position.x, y: savedHeight !== undefined && Number.isFinite(savedHeight) ? savedHeight : -stats().draft, z: ship.position.z }, state.yaw);
  if (saved) await Promise.all([world.loadNear(ship.position), world.loadNear(soul)]);
  for (const island of world.islands.values()) physics.addIsland(island);
  world.onAdded = island => physics!.addIsland(island); world.onRemoved = island => physics!.removeIsland(island);
  rebuildShip(); physics.sync(ship);
  if (!saved) soul.copy(deckPosition());
  hero = new HeroController(physics, soul, deckPosition, () => {
    soulCamera.reset(); notify('Душа вернулась на палубу');
  }, true);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('debug')) void import('./debug.ts').then(module => { debug = module.createDebug(renderer, physics!, quality); });
  updateHand(); updateCamera(.1); updateAim(); drawChart(); updateHUD();
  world.stream(ship.position, soul);
  let previous = performance.now(), sprayClock = 0;
  function frame(now: number) {
    requestAnimationFrame(frame); debug?.begin(); audio.pause(state.paused || !state.active); const dt = Math.min(.06, (now - previous) / 1000); previous = now;
    if (startMenu.open && !redrawMenuBackdrop) { debug?.end(); return; }
    redrawMenuBackdrop = false;
    if (blueprint.open) { blueprint.render(renderer, dt); debug?.end(); return; }
    blueprintLanding = Math.max(0, blueprintLanding - dt);
    if (notifyTime > 0) { notifyTime -= dt; if (notifyTime <= 0) $('notification').classList.remove('visible'); }
    if (!state.paused && !state.ended && blueprintLanding === 0) {
      if (state.active) {
        state.elapsed += dt; hitCooldown -= dt; state.swing = Math.max(0, state.swing - dt * 5); moveShip(dt);
        if (!state.driving) {
          const direction = new THREE.Vector3(), forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
          if (!state.chart) {
            if (keys.has('KeyW') || keys.has('ArrowUp')) direction.add(forward);
            if (keys.has('KeyS') || keys.has('ArrowDown')) direction.sub(forward);
            if (keys.has('KeyD') || keys.has('ArrowRight')) direction.add(right);
            if (keys.has('KeyA') || keys.has('ArrowLeft')) direction.sub(right);
          }
          const wasSwimming = hero?.swimming;
          hero?.step(dt, direction, keys.has('ShiftLeft') || keys.has('ShiftRight'));
          if (wasSwimming !== hero?.swimming) particles.emit('spray', new THREE.Vector3(soul.x, .12, soul.z), 0xa7eaff, 19);
          if (pressed) strike();
        }
        combat.tick(dt, state.elapsed, camera);
        repairClock += dt;
        if (repairClock > 2) {
          repairClock = 0;
          const modules = blocks.filter(b => b.type === 'repair');
          const needsRepair = state.health < 1000 || blocks.some(b => b.hp < SPECS[b.type].hp * b.size * b.size);
          if (modules.length && cargo.plank > 0 && needsRepair) {
            cargo.plank--;
            if (state.health < 1000) healUntil = state.elapsed + .8;
            state.health = Math.min(1000, state.health + modules.length * 9);
            for (const b of blocks) {
              const repair = grid.bonuses.get(b.id)?.repair ?? 0;
              if (repair > 0) b.hp = Math.min(SPECS[b.type].hp * b.size * b.size, b.hp + repair);
            }
          }
          if (nearCargo()) transferResources(backpack, cargo, cargoCapacity());
        }
        if (state.health <= 0 || stats().hullArea < 12) end();
        else {
          saveClock += dt;
          if (saveClock >= 5) { saveClock = 0; void saveWorld(true); }
        }
      }
      for (const chest of world.chests) chest.tick(dt);
      sprayClock += dt;
      if (sprayClock > .095) {
        sprayClock = 0;
        if (Math.abs(state.speed) > .65) {
          const stern = ship.localToWorld(new THREE.Vector3(hullBounds.centerX, 0, hullBounds.centerZ + hullBounds.halfLength));
          stern.y = .08;
          particles.emit('spray', stern, 0xb2ebff, 5);
          const wind = ship.localToWorld(new THREE.Vector3((Math.random() - .5) * 5, 2.3, -3));
          particles.emit('wind', wind, 0xadc9ff, 3, new THREE.Vector3(0, .02, 2.1).applyQuaternion(ship.quaternion));
        } else if (hero?.swimming) particles.emit('spray', new THREE.Vector3(soul.x, .06, soul.z), 0x9fd6f2, 2);
      }
      particles.update(dt);
      for (const loot of flyingLoot) { loot.progress += dt * 1.6; const cargoBlock = blocks.find(b => b.type === 'cargo'), destination = loot.destination === 'cargo' ? ship.localToWorld(new THREE.Vector3(cargoBlock?.x ?? 0, (cargoBlock?.y ?? 0) + .6, cargoBlock?.z ?? 0)) : soul; loot.mesh.position.copy(loot.start).lerp(destination, Math.min(1, loot.progress)); loot.mesh.position.y += Math.sin(Math.min(1, loot.progress) * Math.PI) * 1.5; loot.mesh.rotation.y += dt * 4; if (loot.progress >= 1) { scene.remove(loot.mesh); loot.mesh.geometry.dispose(); } } for (let i = flyingLoot.length - 1; i >= 0; i--) if (flyingLoot[i].progress >= 1) flyingLoot.splice(i, 1);
      for (const [id, group] of blockVisuals) {
        const b = grid.blocks.get(id);
        if (!b) continue;
        if (SPECS[b.type].weapon) group.getObjectByName('weapon-head')!.rotation.y = combat.weaponYaw(id);
        if (b.type === 'helm') { const wheel = group.getObjectByName('wheel'); if (wheel) wheel.rotation.z = state.driving ? Math.sin(state.yaw * 3) * .5 : 0; }
      }
    }
    streamClock += dt; if (streamClock > .15) { streamClock = 0; world.stream(ship.position, soul); if (world.error) { console.error(world.error); notify('Не удалось сгенерировать участок моря. Сохрани мир и обнови страницу'); world.error = undefined; } }
    mapClock += dt; if (mapClock > 1.5) { mapClock = 0; drawChart(); }
    lighting.update(ship.position, palette.colors.sky, daylight);
    localLighting.update(state.driving ? ship.position : soul, torchAnchors, world.crystalLights(), state.elapsed);
    world.surface.update(state.elapsed, daylight, night);
    world.surface.setShip(ship.position, state.yaw, state.speed, hullBounds);
    updateCamera(dt);
    uiClock += dt;
    if (uiClock > .085) { uiClock = 0; if (!state.paused) updateAim(); updateHUD(); }
    setFogOrigin(state.driving ? ship.position : soul);
    const nearShip = camera.position.distanceToSquared(ship.position) <= 15 ** 2;
    for (const [id, group] of blockVisuals) if (grid.blocks.get(id)?.type === 'sail') {
      const cloth = group.getObjectByName('sail-cloth') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      cloth.material.opacity = nearShip ? .30 : 1;
      cloth.material.depthWrite = !nearShip;
      cloth.castShadow = !nearShip;
      if (!reducedMotion) cloth.scale.z = 1 + Math.sin(state.elapsed * 3.6 + id) * .17;
    }
    const shipY = ship.position.y;
    ship.position.y += 2.4 * (blueprintLanding / .55) ** 2;
    try { quality.render(night, daylight, ship, world.root.children, dt, bindWater); }
    finally { ship.position.y = shipY; }
    debug?.end();
  }
  function bindWater(mirror: THREE.Texture | null, matrix: THREE.Matrix4, strength: number, environment: THREE.Texture | null) {
    world.surface.setReflection(mirror, matrix, strength);
    world.surface.setEnvironment(environment);
  }
  requestAnimationFrame(frame);
  Object.defineProperty(window, 'archipelago', { configurable: true, get: () => ({ mode: 'sandbox', engine: 'Rapier WASM', generationWorker: world.generator.inWorker, physicsRebuilds: physics?.rebuilds, terrainColliders: physics?.terrainColliderCount, elapsed: state.elapsed, paused: state.paused || blueprintLanding > 0, blueprint: blueprint.open, active: state.active, driving: state.driving, anchored: state.anchored, grounded: state.grounded, health: state.health, blocks: blocks.length, inventory: { ...inventory }, cargo: { ...cargo }, backpack: { ...backpack }, ship: { x: ship.position.x, z: ship.position.z, yaw: state.yaw, speed: state.speed, ...stats() }, soul: { x: soul.x, y: soul.y, z: soul.z, yaw, pitch, grounded: hero?.grounded, verticalVelocity: hero?.verticalVelocity }, station: state.station, aimed: aimedBlock?.type ?? aimedNode?.kind ?? (aimedChart ? 'chart' : null), islands: world.islands.size, harvested: Object.keys(world.depleted).length, enemies: combat.enemies.length, wave: combat.wave, kills: combat.kills, graphics: quality.high ? 'high' : 'standard', calls: quality.drawCalls, reflectionCalls: quality.mirrorCalls, triangles: quality.triangles }) });
}
closeButton.onclick = () => showStartMenu(true);
$('reopenMenu').onclick = () => showStartMenu();
startMenu.addEventListener('cancel', e => {
  e.preventDefault();
  showStartMenu(closedMenuActions.hidden);
});
showStartMenu();
void readSave().then(init).then(() => {
  startButton.disabled = false;
  startMenuStatus.textContent = '';
  if (startMenu.open && closedMenuActions.hidden) startButton.focus();
}).catch(error => {
  console.error(error);
  startMenuStatus.textContent = 'Не удалось открыть море. Проверь поддержку WebGL2 и WebAssembly и обнови страницу.';
}).finally(() => $('loading').remove());
