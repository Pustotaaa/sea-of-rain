import * as THREE from 'three';
import { SPECS, type BlockType } from './core.ts';
import { equipment } from './equipment.ts';
import { box, packCubes } from './models.ts';
import { paletteGlow } from './palette.ts';
import type { IslandChestData } from './island-generator.ts';

export type ChestProgress = Record<string, 1 | 2>;

export class IslandChest {
  readonly group = new THREE.Group();
  readonly reward = new THREE.Group();
  readonly position: THREE.Vector3;
  readonly type: BlockType;
  private readonly lid = new THREE.Group();
  private readonly landing: THREE.Vector3;
  private flight = 1;
  private age = 0;
  private stage: 0 | 1 | 2;

  constructor(readonly id: string, data: IslandChestData, center: THREE.Vector3, stage: 0 | 1 | 2) {
    this.stage = stage;
    this.type = data.type;
    this.position = new THREE.Vector3(data.x, data.y, data.z).add(center);
    this.landing = new THREE.Vector3(data.dropX - data.x, data.dropY - data.y + .55, 0);
    this.group.position.set(data.x, data.y, data.z);
    this.group.userData.chest = this;
    box(this.group, 0, .24, 0, .9, .48, .68, 0x98653a);
    for (const x of [-.31, .31]) {
      box(this.group, x, .24, .347, .075, .46, .026, 0x4d4150);
      box(this.lid, x, .13, .34, .09, .04, .7, 0xd09a55);
    }
    box(this.lid, 0, .055, .34, .92, .15, .71, 0xa87644);
    box(this.lid, 0, -.014, .708, .16, .18, .05, 0xffc36f);
    this.lid.position.set(0, .5, -.34);
    packCubes(this.group);
    packCubes(this.lid);
    this.group.add(this.lid);

    if (data.type === 'sail' || data.type === 'helm' || data.type === 'stairs') {
      const model = equipment(data.type);
      model.scale.setScalar(data.type === 'sail' ? .21 : .42);
      model.position.y = data.type === 'sail' ? -.26 : -.2;
      this.reward.add(model);
    } else {
      box(this.reward, 0, 0, 0, .47, .47, .47, SPECS[data.type].color);
    }
    const glow = paletteGlow('lantern', 1.1);
    glow.raycast = () => {};
    this.reward.add(glow);
    this.group.add(this.reward);
    this.tick(0);
  }

  get ready() { return this.stage === 1 && this.flight >= 1; }
  get available() { return this.stage === 0 || this.ready; }

  open() {
    if (this.stage !== 0) return false;
    this.stage = 1;
    this.flight = 0;
    this.tick(0);
    return true;
  }

  collect() {
    if (!this.ready) return false;
    this.stage = 2;
    this.reward.visible = false;
    return true;
  }

  tick(dt: number) {
    this.age += dt;
    this.flight = Math.min(1, this.flight + dt * 1.5);
    this.lid.rotation.x = -1.2 * (this.stage === 0 ? 0 : Math.min(1, this.flight * 5));
    this.reward.visible = this.stage === 1;
    this.reward.position.set(0, .58, 0).lerp(this.landing, this.flight);
    this.reward.position.y += Math.sin(Math.PI * this.flight) * 1.45
      + Math.sin(this.age * 3) * .08 * this.flight;
    this.reward.rotation.y = this.age * 1.8;
  }
}
