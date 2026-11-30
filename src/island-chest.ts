import * as THREE from 'three';
import { SPECS, type BlockType } from './core.ts';
import { equipment } from './equipment.ts';
import { box, createWeapon, packCubes } from './models.ts';
import { paletteGlow } from './palette.ts';
import type { IslandChestData } from './island-generator.ts';

type OpenedChest = { collected: number };
export type ChestProgress = Record<string, OpenedChest | 1 | 2>;
type Reward = { type: BlockType; group: THREE.Group; landing: THREE.Vector3 };

export class IslandChest {
  readonly group = new THREE.Group();
  readonly position: THREE.Vector3;
  readonly rewards: Reward[];
  private readonly lid = new THREE.Group();
  private flight = 1;
  private age = 0;
  private collected: number | undefined;

  constructor(readonly id: string, data: IslandChestData, center: THREE.Vector3, progress?: ChestProgress[string]) {
    // Earlier saves stored an opened chest as 1 and a looted chest as 2.
    this.collected = progress === 1 ? 0 : progress === 2 ? 0b111 : progress?.collected;
    this.position = new THREE.Vector3(data.x, data.y, data.z).add(center);
    this.group.position.set(data.x, data.y, data.z);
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

    this.rewards = data.loot.map((type, index) => {
      const group = new THREE.Group();
      if (type === 'wood' || type === 'stone' || type === 'armor') {
        box(group, 0, 0, 0, .34, .34, .34, SPECS[type].color);
      } else {
        const model = SPECS[type].weapon ? createWeapon(type, 0) : equipment(type);
        model.scale.setScalar(type === 'sail' ? .15 : .32);
        model.position.y = -.17;
        group.add(model);
      }
      group.add(paletteGlow('lantern', .8));
      this.group.add(group);
      const landing = new THREE.Vector3(data.dropX - data.x, data.dropY - data.y + .45 + (index % 2) * .08, (index - 1) * .38);
      return { type, group, landing };
    });
    this.tick(0);
  }

  get closed() { return this.collected === undefined; }

  open(): OpenedChest | undefined {
    if (!this.closed) return;
    this.collected = 0;
    this.flight = 0;
    this.tick(0);
    return { collected: 0 };
  }

  canCollect(index: number) {
    return this.rewards[index] !== undefined && this.collected !== undefined &&
      this.flight >= 1 && !(this.collected & (1 << index));
  }

  collect(index: number): OpenedChest | undefined {
    if (!this.canCollect(index)) return;
    this.collected = this.collected! | (1 << index);
    this.rewards[index].group.visible = false;
    return { collected: this.collected };
  }

  tick(dt: number) {
    this.age += dt;
    this.flight = Math.min(1, this.flight + dt * 1.35);
    this.lid.rotation.x = this.closed ? 0 : -1.2 * Math.min(1, this.flight * 5);
    this.rewards.forEach(({ group, landing }, index) => {
      group.visible = this.collected !== undefined && !(this.collected & (1 << index));
      if (!group.visible) return;
      const flight = Math.max(0, (this.flight - index * .09) / (1 - index * .09));
      group.position.set(0, .58, 0).lerp(landing, flight);
      group.position.y += Math.sin(Math.PI * flight) * (1.15 + index * .2)
        + Math.sin(this.age * 3 + index) * .065 * flight;
      group.rotation.y = this.age * 1.8 + index;
    });
  }
}
