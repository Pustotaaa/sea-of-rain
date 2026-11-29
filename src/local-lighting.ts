import * as THREE from 'three';
import { sceneColors } from './palette.ts';

export const TORCH_RADIUS = 10;
export const CRYSTAL_RADIUS = 13;
export const LOCAL_LIGHT_COUNT = 12;
export const TORCH_LIGHT_ANCHOR = 'torch-light';
const TORCH_COUNT = 6;

type Source = { position: THREE.Vector3; distance: number; intensity: number };

export class LocalLighting {
  readonly positions = Array.from({ length: LOCAL_LIGHT_COUNT }, () => new THREE.Vector4());
  readonly radiance = Array.from({ length: LOCAL_LIGHT_COUNT }, () => new THREE.Vector3());
  private readonly lights: THREE.PointLight[];

  constructor(scene: THREE.Scene) {
    this.lights = Array.from({ length: LOCAL_LIGHT_COUNT }, (_, i) => {
      const light = new THREE.PointLight(0xffffff, 0, i < TORCH_COUNT ? TORCH_RADIUS : CRYSTAL_RADIUS, 2);
      scene.add(light);
      return light;
    });
  }

  update(observer: THREE.Vector3, torches: readonly THREE.Object3D[], crystals: readonly THREE.Vector3[], elapsed: number) {
    const select = (position: THREE.Vector3, intensity: number): Source => ({
      position, distance: observer.distanceToSquared(position), intensity,
    });
    const nearbyTorches = torches.map((torch, i) => {
      const flicker = 1 + .09 * Math.sin(elapsed * 10.5 + i * 2.4) + .04 * Math.sin(elapsed * 23 + i);
      return select(torch.getWorldPosition(new THREE.Vector3()), 68 * flicker);
    }).sort((a, b) => a.distance - b.distance);
    const nearbyCrystals = crystals.map(position => select(position, 82)).sort((a, b) => a.distance - b.distance);

    for (const [i, light] of this.lights.entries()) {
      const torch = i < TORCH_COUNT;
      const source = torch ? nearbyTorches[i] : nearbyCrystals[i - TORCH_COUNT];
      if (source && source.distance < (30 + light.distance) ** 2) {
        light.position.copy(source.position);
        light.color.copy(torch ? sceneColors.lantern : sceneColors.crystal);
        light.intensity = source.intensity;
        this.positions[i].set(light.position.x, light.position.y, light.position.z, light.distance);
        this.radiance[i].set(light.color.r, light.color.g, light.color.b).multiplyScalar(light.intensity);
      } else {
        light.intensity = 0;
        this.positions[i].w = 0;
        this.radiance[i].set(0, 0, 0);
      }
    }
  }
}
