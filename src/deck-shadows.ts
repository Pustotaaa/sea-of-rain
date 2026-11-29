import * as THREE from 'three';
import { blockCenter } from './core.ts';
import type { ShipGrid } from './ship-grid.ts';

const SIZE = 32;
const pixels = new Uint8Array(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
  const radial = Math.hypot((x + .5) / SIZE * 2 - 1, (y + .5) / SIZE * 2 - 1);
  pixels[(y * SIZE + x) * 4 + 3] = Math.round(255 * (1 - THREE.MathUtils.smoothstep(radial, .32, 1)));
}
const texture = new THREE.DataTexture(pixels, SIZE, SIZE);
texture.magFilter = THREE.LinearFilter;
texture.minFilter = THREE.LinearFilter;
texture.needsUpdate = true;

export class DeckShadows {
  private readonly mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: .32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
    201,
  );
  private readonly transform = new THREE.Object3D();

  constructor(ship: THREE.Object3D) {
    this.mesh.count = 0;
    this.mesh.userData.excludeFromReflection = true;
    ship.add(this.mesh);
  }

  rebuild(grid: ShipGrid) {
    let index = 0;
    for (const block of grid.blocks.values()) {
      if (block.y === 0 || ['wood', 'stone', 'armor'].includes(block.type)) continue;
      const center = blockCenter(block);
      const floor = block.y - 1, x = Math.round(center.x), z = Math.round(center.z);
      const supported = (x: number, z: number) => grid.cells.has(`${x},${floor},${z}`);
      if (!supported(x, z)) continue;
      const openX = supported(x - 1, z) && supported(x + 1, z);
      const openZ = supported(x, z - 1) && supported(x, z + 1);
      this.transform.position.set(center.x, block.y + .012, center.z);
      this.transform.scale.set(openX ? block.size * 1.7 : .98, 1, openZ ? block.size * 1.7 : .98);
      this.transform.updateMatrix();
      this.mesh.setMatrixAt(index++, this.transform.matrix);
    }
    this.mesh.count = index;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }
}
