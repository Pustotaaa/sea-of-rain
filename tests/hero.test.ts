import { beforeAll, expect, test } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { starterBlocks } from '../src/core.ts';
import { HERO_FOOT_OFFSET, HeroController } from '../src/hero.ts';
import { initializePhysics, ShipPhysics } from '../src/physics.ts';
import { generateIsland } from '../src/island-generator.ts';
import type { Island } from '../src/world.ts';

beforeAll(initializePhysics);

const STEP = 1 / 60;
const STOP = { throttle: 0, steering: 0, anchored: true };
const STILL = new Vector3();

function advance(physics: ShipPhysics, hero: HeroController, frames: number, direction = STILL, input = STOP) {
  for (let i = 0; i < frames; i++) {
    physics.step(STEP, input);
    hero.step(STEP, direction, false);
  }
}

function ground(physics: ShipPhysics) {
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(8, .5, 8).setTranslation(0, .1, 0));
}

test('falls, jumps only from the ground and lands without accumulating height', () => {
  const physics = new ShipPhysics();
  ground(physics);
  const position = new Vector3(0, 3, 0);
  const hero = new HeroController(physics, position, () => new Vector3(0, 2, 0));
  try {
    advance(physics, hero, 20);
    expect(position.y).toBeLessThan(2.5);
    expect(hero.verticalVelocity).toBeLessThan(0);
    advance(physics, hero, 60);
    expect(hero.grounded).toBe(true);
    expect(position.y).toBeCloseTo(.6 + HERO_FOOT_OFFSET, 2);

    hero.jump();
    advance(physics, hero, 20);
    expect(position.y).toBeGreaterThan(2.3);
    expect(hero.grounded).toBe(false);
    hero.jump();
    advance(physics, hero, 15);
    expect(hero.verticalVelocity).toBeLessThan(0);
    advance(physics, hero, 45);
    expect(position.y).toBeCloseTo(.6 + HERO_FOOT_OFFSET, 2);
    expect(hero.grounded).toBe(true);
  } finally {
    hero.dispose();
    physics.dispose();
  }
});

test('walks into a wall, then clears the same obstacle with a jump', () => {
  const physics = new ShipPhysics();
  ground(physics);
  physics.world.createCollider(RAPIER.ColliderDesc.cuboid(.5, .35, 2).setTranslation(1.5, .95, 0));
  const position = new Vector3(0, 1, 0);
  const hero = new HeroController(physics, position, () => new Vector3(0, 2, 0));
  try {
    const right = new Vector3(1, 0, 0);
    advance(physics, hero, 30, right);
    expect(position.x).toBeGreaterThan(.5);
    expect(position.x).toBeLessThan(.8);
    hero.jump();
    advance(physics, hero, 38, right);
    expect(position.x).toBeGreaterThan(2.3);
  } finally {
    hero.dispose();
    physics.dispose();
  }
});

test('recovers after falling into the sea and resets motion on leaving the helm', () => {
  const physics = new ShipPhysics();
  const position = new Vector3(10, 1, 0);
  ground(physics);
  let rescues = 0;
  const hero = new HeroController(physics, position, () => new Vector3(0, 1.15, 0), () => rescues++);
  try {
    advance(physics, hero, 60);
    expect(rescues).toBe(1);
    expect(position.x).toBeCloseTo(0);
    expect(hero.grounded).toBe(true);
    hero.setEnabled(false);
    hero.jump();
    advance(physics, hero, 30, new Vector3(1, 0, 0));
    expect(position.x).toBeCloseTo(0);
    hero.teleport(new Vector3(2, 1.1, 0));
    hero.setEnabled(true);
    advance(physics, hero, 30);
    expect(position.x).toBeCloseTo(2);
    expect(hero.grounded).toBe(true);
  } finally {
    hero.dispose();
    physics.dispose();
  }
});

test('stands on the live deck when the ship changes position', () => {
  const physics = new ShipPhysics();
  physics.rebuild(starterBlocks());
  const position = new Vector3(-1, 1.2, 2);
  let rescues = 0;
  const hero = new HeroController(physics, position, () => position.clone().set(-1, 1.2, 2), () => rescues++);
  try {
    advance(physics, hero, 90);
    expect(hero.grounded).toBe(true);
    const beforeZ = physics.body.translation().z;
    const localZ = position.z - beforeZ;
    advance(physics, hero, 120, STILL, { throttle: 1, steering: 0, anchored: false });
    const shipZ = physics.body.translation().z;
    expect(shipZ).toBeLessThan(beforeZ - 3);
    expect(rescues).toBe(0);
    expect(Math.abs(position.z - shipZ - localZ)).toBeLessThan(.45);
    expect(hero.grounded).toBe(true);
  } finally {
    hero.dispose();
    physics.dispose();
  }
});

test('walks down and back up the starting ship’s cargo ramp without jumping', () => {
  const physics = new ShipPhysics();
  physics.rebuild(starterBlocks());
  for (let i = 0; i < 180; i++) physics.step(STEP, STOP);
  const body = physics.body.translation();
  const position = new Vector3(body.x, body.y + 2.42, body.z - 1.65);
  const hero = new HeroController(physics, position, () => position.clone(), () => {}, true);
  try {
    advance(physics, hero, 20);
    advance(physics, hero, 52, new Vector3(0, 0, 1));
    advance(physics, hero, 18);
    expect(position.z - body.z).toBeGreaterThan(.85);
    expect(position.y - body.y).toBeCloseTo(1 + HERO_FOOT_OFFSET, 1);
    advance(physics, hero, 57, new Vector3(0, 0, -1));
    advance(physics, hero, 15);
    expect(position.z - body.z).toBeLessThan(-.65);
    expect(position.y - body.y).toBeCloseTo(2 + HERO_FOOT_OFFSET, 1);
  } finally { hero.dispose(); physics.dispose(); }
});

test('can leave the ship and swim instead of being teleported to the deck', () => {
  const physics = new ShipPhysics();
  physics.rebuild(starterBlocks());
  let rescues = 0;
  const position = new Vector3(0, 2, 5);
  const hero = new HeroController(physics, position, () => position.clone(), () => rescues++, true);
  try {
    advance(physics, hero, 120, new Vector3(0, 0, 1));
    expect(position.z).toBeGreaterThan(10);
    expect(hero.swimming).toBe(true);
    expect(position.y).toBeCloseTo(.16, 1);
    expect(rescues).toBe(0);
  } finally { hero.dispose(); physics.dispose(); }
});

test('generated island chunks support the hero and block overlapping construction', () => {
  const physics = new ShipPhysics();
  const generated = generateIsland(0, 0, 724);
  const center = new Vector3(...generated.center);
  physics.addIsland({ center, chunks: generated.chunks } as Island);
  const groundY = new Map(generated.heights).get('0,0')!;
  const position = new Vector3(center.x, groundY + 2.5, center.z);
  const hero = new HeroController(physics, position, () => position.clone());
  try {
    advance(physics, hero, 90);
    expect(hero.grounded).toBe(true);
    expect(position.y).toBeCloseTo(groundY + HERO_FOOT_OFFSET, 2);
    expect(hero.overlapsBlock(position.clone(), 1)).toBe(true);
    expect(hero.overlapsBlock(position.clone().add(new Vector3(0, 1, 0)), 1)).toBe(false);
  } finally {
    hero.dispose();
    physics.dispose();
  }
});
