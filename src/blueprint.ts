import * as THREE from 'three';
import { blockCenter, itemKey, SHIP_MIN_Y, SHIP_MAX_Y, SHIP_LIMIT, SPECS, retiredModules, type Block, type BlockType, type BlockSize } from './core.ts';
import { BlueprintDraft, blockRegion, type Cell } from './blueprint-draft.ts';
import { equipment, hullDetails } from './equipment.ts';
import { createWeapon, cubeGeo } from './models.ts';
import { disposeObject } from './world.ts';
import { GLOW_LAYER } from './palette.ts';
import { icon } from './item-icons.ts';

const gridColor = 0x607ba7;
const selectColor = 0xf6cf84;
const cubeEdges = new THREE.EdgesGeometry(cubeGeo);
const ghostFill = new THREE.MeshBasicMaterial({ color: selectColor, transparent: true, opacity: .22, depthWrite: false });
const ghostLine = new THREE.LineBasicMaterial({ color: selectColor, depthTest: false, transparent: true, opacity: .85 });
const sliceMaterial = new THREE.MeshBasicMaterial({ color: 0x9ebded, transparent: true, opacity: .13, depthWrite: false });
const sliceLine = new THREE.LineBasicMaterial({ color: 0x90b6e9, transparent: true, opacity: .32, depthWrite: false });

export class Blueprint {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, .05, 130);
  private readonly vessel = new THREE.Group();
  private readonly models = new THREE.Group();
  private readonly marks = new THREE.Group();
  private readonly axes = new THREE.Group();
  private readonly targets: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly ray = new THREE.Raycaster();
  private readonly cursor = new THREE.Vector2(2, 2);
  private readonly aim = new THREE.Vector3(-.5, 0, .2);
  private readonly modelMaterials = new Map<BlockType, THREE.MeshStandardMaterial>();
  private readonly hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
  private readonly ghost = new THREE.Group();
  private readonly direction = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 1, selectColor, .24, .14);
  private readonly selection = new THREE.LineSegments(cubeEdges, ghostLine);
  private readonly preview = new THREE.Mesh(cubeGeo, ghostFill);
  private readonly piece = document.querySelector<HTMLSelectElement>('#blueprintBlock')!;
  private readonly controls = document.querySelector<HTMLElement>('#blueprint')!;
  private readonly status = document.querySelector<HTMLElement>('#blueprintStatus')!;
  private tool: 'build' | 'copy' | 'paste' = 'build';
  private corner?: Block;
  private hoverBlock?: Block;
  private hoverCell?: Cell;
  private draft?: BlueprintDraft;
  private decor?: THREE.Group;
  private drag?: { x: number; y: number; id: number };
  private view = { theta: .82, phi: 1.04, radius: 23 };
  private yaw = 0;
  private size: BlockSize = 1;
  private dir = 0;
  private slice = SHIP_MAX_Y;
  private rise = 0;

  get open() { return !!this.draft; }
  get progress() { return this.draft; }

  constructor(private canvas: HTMLCanvasElement, private finish: () => void, private saveProgress: () => void, private legacyHull?: 'deep' | 'shallow') {
    this.camera.layers.enable(GLOW_LAYER);
    this.scene.background = new THREE.Color(0x10162c);
    const key = new THREE.DirectionalLight(0xffeee2, 2.4); key.position.set(7, 11, 8);
    this.scene.add(new THREE.HemisphereLight(0xf0f3ff, 0x728db9, 2), key, this.vessel);
    const grid = new THREE.GridHelper(64, 64, 0x7799c9, 0x3a537a);
    grid.position.y = SHIP_MIN_Y - .055; grid.material.transparent = true; grid.material.opacity = .72; this.scene.add(grid);
    this.vessel.add(this.models, this.marks, this.axes);
    const boundary = new THREE.LineSegments(cubeEdges, new THREE.LineBasicMaterial({ color: gridColor, transparent: true, opacity: .5 }));
    boundary.scale.set(10, SHIP_MAX_Y - SHIP_MIN_Y + 1, 20);
    boundary.position.set(-.5, (SHIP_MIN_Y + SHIP_MAX_Y + 1) / 2, -.5);
    this.axes.add(boundary);
    const plane = new THREE.GridHelper(20, 20, 0x8bb4e4, 0x526f9a);
    plane.scale.x = .5; plane.position.set(-.5, 0, -.5); plane.material.transparent = true; plane.material.opacity = .28;
    this.axes.add(plane);
    this.ghost.add(this.preview, new THREE.LineSegments(cubeEdges, ghostLine));
    this.marks.add(this.ghost, this.selection, this.direction);

    this.piece.replaceChildren(...Object.entries(SPECS).filter(([type]) => !retiredModules.has(type as BlockType)).map(([type, spec]) => new Option(spec.label, type)));
    this.piece.value = 'wood';
    this.piece.onchange = () => { if (!SPECS[this.type].scalable) this.size = 1; this.tool = 'build'; this.refresh(); };
    this.controls.querySelectorAll<HTMLButtonElement>('[data-blueprint]').forEach(button => {
      button.onclick = () => { this.command(button.dataset.blueprint!); button.blur(); };
    });
  }

  enter(draft: BlueprintDraft) {
    this.draft = draft;
    this.tool = 'build'; this.corner = undefined;
    this.drag = undefined; this.hoverBlock = this.hoverCell = undefined;
    this.cursor.set(2, 2); this.yaw = 0;
    this.view = { theta: .82, phi: 1.04, radius: 23 };
    this.highlightView('3d');
    this.vessel.rotation.y = 0; this.vessel.position.y = -2.15;
    this.slice = SHIP_MAX_Y;
    this.rise = 0;
    this.controls.hidden = false;
    if (this.legacyHull) {
      this.decor = hullDetails(this.legacyHull === 'deep');
      this.vessel.add(this.decor);
    }
    this.syncModels();
    this.refresh();
  }

  close() {
    const result = this.draft;
    if (!result) return;
    this.draft = undefined; this.drag = undefined;
    if (this.decor) disposeObject(this.decor);
    this.decor = undefined;
    this.clearModels();
    this.controls.hidden = true;
    return result;
  }

  private command(command: string) {
    const draft = this.draft;
    if (!draft) return;
    if (command === 'close') { this.finish(); return; }
    if (command === 'undo' && draft.canUndo) { draft.undo(); this.syncModels(); this.saveProgress(); }
    if (command === 'redo' && draft.canRedo) { draft.redo(); this.syncModels(); this.saveProgress(); }
    if (command === 'mirror') { this.afterEdit(draft.mirror(), 'Левый борт отражён'); return; }
    if (command === 'copy') { this.tool = 'copy'; this.corner = undefined; }
    if (command === 'paste' && draft.hasCopy) { this.tool = 'paste'; this.corner = undefined; }
    if (command === 'rotate') this.dir = (this.dir + 1) % 4;
    if (command === 'size') this.size = SPECS[this.type].scalable ? this.size === 1 ? 2 : this.size === 2 ? 4 : 1 : 1;
    if (command === '3d') { this.view.theta = this.yaw + .82; this.view.phi = 1.04; }
    if (command === 'top') { this.view.theta = this.yaw; this.view.phi = .002; }
    if (command === 'side') { this.view.theta = this.yaw + Math.PI / 2; this.view.phi = Math.PI / 2; }
    if (command === 'bow') { this.view.theta = this.yaw + Math.PI; this.view.phi = Math.PI / 2; }
    if (['3d', 'top', 'side', 'bow'].includes(command)) this.highlightView(command);
    if (command === 'slice-down') this.setSlice(this.slice - 1);
    if (command === 'slice-up') this.setSlice(this.slice + 1);
    this.refresh();
  }

  key(event: KeyboardEvent) {
    if ((event.target instanceof HTMLSelectElement) && !['Escape', 'KeyB'].includes(event.code)) return;
    event.preventDefault();
    if (event.repeat && event.code !== 'KeyQ' && event.code !== 'KeyE') return;
    if (event.ctrlKey || event.metaKey) {
      if (event.code === 'KeyZ') this.command(event.shiftKey ? 'redo' : 'undo');
      if (event.code === 'KeyY') this.command('redo');
      if (event.code === 'KeyC') this.command('copy');
      if (event.code === 'KeyV') this.command('paste');
      return;
    }
    const command: Record<string, string> = { Escape: 'close', KeyB: 'close', Digit1: 'top', Digit2: 'side', Digit3: 'bow', Digit4: '3d', KeyM: 'mirror', KeyR: 'rotate', Tab: 'size', KeyC: 'copy', KeyV: 'paste' };
    if (event.code === 'KeyQ') this.yaw += Math.PI / 8;
    else if (event.code === 'KeyE') this.yaw -= Math.PI / 8;
    else if (command[event.code]) this.command(command[event.code]);
  }

  pointerDown(event: PointerEvent) {
    this.point(event);
    if (event.button === 2) {
      this.drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
      this.canvas.setPointerCapture(event.pointerId);
      return;
    }
    if (event.button !== 0 || !this.draft) return;
    this.updateHover();
    const block = this.hoverBlock, cell = this.hoverCell, draft = this.draft;
    if (this.tool === 'copy') {
      if (!block) return;
      if (!this.corner) { this.corner = block; this.refresh(); return; }
      const count = draft.copy(blockRegion(this.corner, block));
      this.tool = 'build'; this.corner = undefined; this.refresh(`Скопировано блоков: ${count}`); return;
    }
    if (this.tool === 'paste' && cell) {
      const error = draft.paste(cell);
      if (!error) this.tool = 'build';
      this.afterEdit(error, 'Область вставлена'); return;
    }
    if (event.shiftKey && block) this.afterEdit(draft.remove(block), 'Блок снят');
    else if (!event.shiftKey && cell) this.afterEdit(draft.place(cell, this.type, this.size, this.dir), 'Блок установлен');
  }

  pointerMove(event: PointerEvent) {
    this.point(event);
    if (!this.drag) return;
    this.view.theta -= (event.clientX - this.drag.x) * .009;
    this.view.phi = THREE.MathUtils.clamp(this.view.phi - (event.clientY - this.drag.y) * .009, .002, Math.PI - .002);
    this.highlightView('3d');
    this.drag.x = event.clientX; this.drag.y = event.clientY;
  }

  pointerUp(event: PointerEvent) { if (this.drag?.id === event.pointerId) this.drag = undefined; }

  wheel(event: WheelEvent) {
    event.preventDefault();
    if (event.shiftKey) { this.setSlice(this.slice - Math.sign(event.deltaY)); this.refresh(); }
    else this.view.radius = THREE.MathUtils.clamp(this.view.radius * Math.exp(event.deltaY * .001), 5, 54);
  }

  render(renderer: THREE.WebGLRenderer, dt: number) {
    if (!this.draft) return;
    this.camera.aspect = Math.max(.1, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
    this.camera.updateProjectionMatrix();
    this.rise = Math.min(1, this.rise + dt * 2.25);
    this.vessel.position.y = -2.15 * (1 - this.rise) ** 3;
    this.vessel.rotation.y = THREE.MathUtils.lerp(this.vessel.rotation.y, this.yaw, 1 - Math.exp(-dt * 14));
    this.camera.position.setFromSphericalCoords(this.view.radius, this.view.phi, this.view.theta).add(this.aim);
    this.camera.lookAt(this.aim);
    this.camera.updateMatrixWorld();
    this.vessel.updateMatrixWorld(true);
    this.updateHover();
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }

  private get type() { return this.piece.value as BlockType; }
  private point(event: PointerEvent) {
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    this.cursor.set((event.clientX - left) / width * 2 - 1, 1 - (event.clientY - top) / height * 2);
  }

  private setSlice(y: number) {
    const next = THREE.MathUtils.clamp(y, SHIP_MIN_Y, SHIP_MAX_Y);
    if (this.slice !== next) { this.slice = next; this.syncModels(); }
  }

  private afterEdit(error: string, success: string) {
    if (!error) {
      this.syncModels();
      this.saveProgress();
    }
    this.refresh(error || success, !!error);
  }

  private refresh(message?: string, error = false) {
    const draft = this.draft!;
    const count = draft.inventory[itemKey(this.type, this.size)] ?? 0;
    this.controls.querySelector('#blueprintCount')!.textContent = `${count} шт. · ${draft.blocks.length} / ${SHIP_LIMIT} блоков`;
    this.controls.querySelector('#blueprintSize')!.textContent = `${this.size}×${this.size}`;
    this.controls.querySelector('#blueprintPieceIcon')!.innerHTML = icon(this.type, 'blueprint-piece-icon');
    this.controls.querySelector('#blueprintPieceName')!.textContent = SPECS[this.type].label;
    this.controls.querySelector('#blueprintPieceStock')!.textContent = `${this.size}×${this.size} · ${count} шт.`;
    this.controls.querySelector('#blueprintSlice')!.textContent = this.slice === SHIP_MAX_Y ? 'Все слои' : `До слоя ${this.slice}`;
    this.controls.querySelector<HTMLButtonElement>('[data-blueprint="undo"]')!.disabled = !draft.canUndo;
    this.controls.querySelector<HTMLButtonElement>('[data-blueprint="redo"]')!.disabled = !draft.canRedo;
    this.controls.querySelector<HTMLButtonElement>('[data-blueprint="paste"]')!.disabled = !draft.hasCopy;
    this.controls.dataset.tool = this.tool;
    this.status.textContent = message ?? (this.tool === 'copy' ? (this.corner ? 'Выбери противоположный угол области' : 'Выбери первый угол области') : this.tool === 'paste' ? 'Нажми на грань, чтобы вставить область' : 'ЛКМ · поставить   Shift+ЛКМ · снять');
    this.status.classList.toggle('error', error);
  }

  private highlightView(view: string) {
    this.controls.querySelectorAll<HTMLButtonElement>('.blueprint-views button').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.blueprint === view));
    });
  }

  private clearModels() {
    for (const target of this.targets) target.removeFromParent();
    this.targets.length = 0;
    for (const child of [...this.models.children]) {
      if (child.userData.blueprintEquipment) disposeObject(child);
      else child.removeFromParent();
    }
  }

  private syncModels() {
    this.clearModels();
    const cut = this.slice < SHIP_MAX_Y;
    if (this.decor) this.decor.visible = !cut;
    for (const b of this.draft!.blocks) {
      const { x, y, z } = blockCenter(b);
      if (b.y > this.slice) {
        const mesh = new THREE.Mesh(cubeGeo, sliceMaterial);
        mesh.add(new THREE.LineSegments(cubeEdges, sliceLine));
        mesh.position.set(x, y, z); mesh.scale.set(b.size - .055, .94, b.size - .055);
        this.models.add(mesh); continue;
      }
      if (['wood', 'stone', 'armor'].includes(b.type)) {
        if (!this.modelMaterials.has(b.type)) this.modelMaterials.set(b.type, new THREE.MeshStandardMaterial({ color: SPECS[b.type].color, roughness: .89 }));
        const mesh = new THREE.Mesh(cubeGeo, this.modelMaterials.get(b.type)!);
        mesh.position.set(x, y, z); mesh.scale.set(b.size - .04, .965, b.size - .04);
        this.models.add(mesh);
      } else {
        const root = SPECS[b.type].weapon ? createWeapon(b.type, b.dir) : equipment(b.type);
        root.position.set(x, b.y, z);
        root.rotation.y = -b.dir * Math.PI / 2; root.scale.set(b.size, Math.min(2, b.size), b.size);
        root.userData.blueprintEquipment = true;
        this.models.add(root);
      }
      const target = new THREE.Mesh(cubeGeo, this.hitMaterial);
      target.position.set(x, y, z); target.scale.set(b.size, 1, b.size);
      target.userData.block = b;
      this.targets.push(target); this.models.add(target);
    }
  }

  private updateHover() {
    this.hoverBlock = this.hoverCell = undefined;
    this.ghost.visible = this.selection.visible = this.direction.visible = false;
    if (Math.abs(this.cursor.x) > 1 || Math.abs(this.cursor.y) > 1 || this.drag || !this.draft) return;
    this.ray.setFromCamera(this.cursor, this.camera);
    const hit = this.ray.intersectObjects(this.targets, false)[0];
    if (!hit?.face) return;
    const block = hit.object.userData.block as Block;
    this.hoverBlock = block;
    const p = this.vessel.worldToLocal(hit.point);
    if (this.tool === 'copy') {
      const { min, max } = blockRegion(this.corner ?? block, block);
      this.selection.visible = true;
      this.selection.position.set((min.x + max.x) / 2, (min.y + max.y + 1) / 2, (min.z + max.z) / 2);
      this.selection.scale.set(max.x - min.x + 1.03, max.y - min.y + 1.03, max.z - min.z + 1.03);
      return;
    }
    const size = this.tool === 'paste' ? 1 : this.size;
    const n = hit.face.normal;
    let x = Math.floor(p.x + .5 - (size - 1) / 2), y = block.y, z = Math.floor(p.z + .5 - (size - 1) / 2);
    if (n.y) y += Math.sign(n.y);
    if (n.x) x = n.x > 0 ? block.x + block.size : block.x - size;
    if (n.z) z = n.z > 0 ? block.z + block.size : block.z - size;
    this.hoverCell = { x, y, z };
    const copy = this.tool === 'paste' ? this.draft.pasteParts(this.hoverCell) : [];
    const min = copy.length ? { x: Math.min(...copy.map(b => b.x)), y: Math.min(...copy.map(b => b.y)), z: Math.min(...copy.map(b => b.z)) } : this.hoverCell;
    const max = copy.length ? { x: Math.max(...copy.map(b => b.x + b.size - 1)), y: Math.max(...copy.map(b => b.y)), z: Math.max(...copy.map(b => b.z + b.size - 1)) } : { x: x + size - 1, y, z: z + size - 1 };
    this.ghost.visible = true;
    this.ghost.position.set((min.x + max.x) / 2, (min.y + max.y + 1) / 2, (min.z + max.z) / 2);
    this.ghost.scale.set(max.x - min.x + 1, max.y - min.y + .97, max.z - min.z + 1);
    const error = this.tool === 'build' && this.draft.placeError(this.hoverCell, this.type, size);
    ghostFill.color.setHex(error ? 0xe97e88 : selectColor); ghostLine.color.copy(ghostFill.color);
    if (this.tool === 'build') {
      this.direction.visible = true;
      this.direction.position.copy(this.ghost.position).y += .54;
      const heading = this.dir * Math.PI / 2;
      this.direction.setDirection(new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading)));
      this.direction.setLength(Math.max(.62, size * .46), .24, .14);
      this.direction.setColor(ghostFill.color);
    }
  }
}
