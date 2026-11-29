import GUI from 'lil-gui';
import Stats from 'stats.js';
import type * as THREE from 'three';
import type { ShipPhysics } from './physics.ts';
import type { RenderQuality } from './render-quality.ts';
export function createDebug(renderer: THREE.WebGLRenderer, physics: ShipPhysics, quality: RenderQuality) {
  const stats = new Stats(); document.body.appendChild(stats.dom);
  const gui = new GUI({ title: 'Архипелаг · разработка' }); gui.add(physics.settings, 'buoyancy', .5, 1.5, .01).name('Плавучесть'); gui.add(physics.settings, 'drag', .1, 3, .05).name('Сопротивление'); gui.add(physics.settings, 'engineGain', .5, 4, .1).name('Отклик тяги'); gui.add(physics.settings, 'stabilization', .1, 3, .1).name('Устойчивость');
  const counters = { drawCalls: 0, reflectionCalls: 0, triangles: 0, shipColliders: 0, terrainColliders: 0, rebuilds: 0 };
  for (const key of Object.keys(counters) as (keyof typeof counters)[]) gui.add(counters, key).listen().disable();
  const actions = { async capture() { const module = await import('spectorjs'); const inspector = new module.Spector(); inspector.displayUI(); inspector.captureCanvas(renderer.domElement); } }; gui.add(actions, 'capture').name('Spector · захват кадра');
  return { begin() { stats.begin(); }, end() { stats.end(); Object.assign(counters, { drawCalls: quality.drawCalls, reflectionCalls: quality.mirrorCalls, triangles: quality.triangles, shipColliders: physics.colliderCount, terrainColliders: physics.terrainColliderCount, rebuilds: physics.rebuilds }); }, dispose() { gui.destroy(); stats.dom.remove(); } };
}
