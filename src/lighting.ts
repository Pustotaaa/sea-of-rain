import * as THREE from 'three';
import { FOG_NEAR, FOG_FAR, installSeaFog } from './fog.ts';

export const WORLD_EXPOSURE = 1.08;
export const OCEAN_LEVEL = -.08;
const SHADOW_HALF_SIZE = 25;
const SHADOW_MAP_SIZE = 2048;
const UP = new THREE.Vector3(0, 1, 0);
const NIGHT_MIST = new THREE.Color(0x3d4a68);
const DAY_OFFSET = .23;
const DAY_LENGTH = 1200;
export const MIDNIGHT = (.75 - DAY_OFFSET) * DAY_LENGTH;

const KEYS = [
  { time: 0, daylight: .38, sun: 1.15, tint: new THREE.Color(0xffb584), fill: 1.15, rim: .65, bloom: .11 },
  { time: .25, daylight: 1, sun: 3.25, tint: new THREE.Color(0xffe4b6), fill: 1.65, rim: .36, bloom: 0 },
  { time: .50, daylight: .32, sun: .95, tint: new THREE.Color(0xff925f), fill: .95, rim: .7, bloom: .17 },
  { time: .75, daylight: .12, sun: 0, tint: new THREE.Color(0xa9c1ec), fill: .52, rim: .45, bloom: .58 },
  { time: 1, daylight: .38, sun: 1.15, tint: new THREE.Color(0xffb584), fill: 1.15, rim: .65, bloom: .11 },
];

export type DaylightFrame = ReturnType<typeof createDaylightFrame>;
export function createDaylightFrame() {
  return {
    phase: 0, label: 'Рассвет', daylight: 0, sunIntensity: 0, fill: 0, rim: 0, bloom: 0,
    sunColor: new THREE.Color(), sunDirection: new THREE.Vector3(),
    horizon: new THREE.Color(), zenith: new THREE.Color(),
  };
}

export function sampleDaylight(elapsed: number, frame: DaylightFrame = createDaylightFrame()) {
  const phase = THREE.MathUtils.euclideanModulo(elapsed / DAY_LENGTH + DAY_OFFSET, 1);
  const index = Math.min(3, Math.floor(phase * 4));
  const a = KEYS[index], b = KEYS[index + 1];
  const blend = THREE.MathUtils.smoothstep(phase, a.time, b.time);
  const interpolate = (key: 'daylight' | 'sun' | 'fill' | 'rim' | 'bloom') => THREE.MathUtils.lerp(a[key], b[key], blend);
  const angle = phase * Math.PI * 2;
  frame.phase = phase;
  frame.label = phase < .08 || phase >= .92 ? 'Рассвет' : phase < .42 ? 'День' : phase < .57 ? 'Закат' : 'Ночь';
  frame.sunDirection.set(Math.cos(angle), Math.max(.095, .78 * Math.sin(angle) + .19), -.38).normalize();
  frame.sunColor.copy(a.tint).lerp(b.tint, blend);
  frame.daylight = interpolate('daylight');
  frame.sunIntensity = interpolate('sun');
  frame.fill = interpolate('fill');
  frame.rim = interpolate('rim');
  const night = THREE.MathUtils.smoothstep(phase, .54, .65) * (1 - THREE.MathUtils.smoothstep(phase, .92, 1));
  frame.bloom = interpolate('bloom') * night;
  return frame;
}

export function snapShadowCenter(center: THREE.Vector3, direction: THREE.Vector3, result = new THREE.Vector3()) {
  // Quantize the two axes of the orthographic shadow image, not world X/Z.
  const right = new THREE.Vector3().crossVectors(UP, direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right);
  const texel = 2 * SHADOW_HALF_SIZE / SHADOW_MAP_SIZE;
  const x = center.dot(right), y = center.dot(up);
  return result.copy(center).addScaledVector(right, Math.round(x / texel) * texel - x)
    .addScaledVector(up, Math.round(y / texel) * texel - y);
}

export class SceneLighting {
  readonly frame = createDaylightFrame();
  readonly sun = new THREE.DirectionalLight();
  private readonly hemisphere = new THREE.HemisphereLight(0xa6b7ef, 0x373049);
  private readonly rim = new THREE.DirectionalLight(0x9cb3ec);
  private readonly fog = new THREE.Fog(NIGHT_MIST, FOG_NEAR, FOG_FAR);
  private readonly center = new THREE.Vector3();
  private readonly warm = new THREE.Color();
  constructor(scene: THREE.Scene) {
    this.sun.castShadow = true;
    const shadow = this.sun.shadow;
    shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    Object.assign(shadow.camera, { left: -SHADOW_HALF_SIZE, right: SHADOW_HALF_SIZE, top: SHADOW_HALF_SIZE, bottom: -SHADOW_HALF_SIZE, near: 1, far: 110 });
    shadow.camera.updateProjectionMatrix();
    shadow.bias = -.00025;
    shadow.normalBias = .024;
    shadow.radius = 1.15;
    this.rim.position.set(15, 9, -22);
    installSeaFog();
    scene.fog = this.fog;
    scene.background = this.fog.color;
    scene.add(this.hemisphere, this.sun, this.sun.target, this.rim);
  }

  update(position: THREE.Vector3, paletteSky: THREE.Color, visualDaylight: number) {
    const frame = this.frame;
    // A fixed palette also fixes the illumination level, without resetting game time.
    if (Math.abs(visualDaylight - frame.daylight) > .025) {
      if (visualDaylight < .25) {
        frame.sunIntensity = 0; frame.fill = .55; frame.rim = .5; frame.bloom = .58;
      } else {
        frame.sunIntensity = Math.max(frame.sunIntensity, 2.15);
        frame.sunDirection.y = Math.max(frame.sunDirection.y, .42);
        frame.sunDirection.normalize(); frame.sunColor.copy(KEYS[1].tint);
        frame.fill = Math.max(frame.fill, 1.35); frame.bloom = 0;
      }
    }
    const twilight = Math.max(0, 1 - Math.abs(frame.phase - .5) / .14, 1 - Math.min(frame.phase, 1 - frame.phase) / .11);
    frame.horizon.copy(paletteSky).lerp(this.warm.setHex(0xd5a48a), twilight * .26 * visualDaylight);
    frame.zenith.copy(paletteSky).multiplyScalar(.62 + (1 - visualDaylight) * .1);
    this.fog.color.copy(frame.horizon).lerp(NIGHT_MIST, (1 - visualDaylight) * .58);
    this.sun.intensity = frame.sunIntensity * .4;
    this.sun.color.copy(frame.sunColor);
    this.sun.castShadow = this.sun.intensity > .16;
    this.hemisphere.intensity = frame.fill * .48;
    this.rim.intensity = frame.rim * .34;
    snapShadowCenter(position, frame.sunDirection, this.center);
    this.sun.target.position.copy(this.center);
    this.sun.position.copy(this.center).addScaledVector(frame.sunDirection, 56);
    this.rim.target.position.copy(position);
    this.rim.position.copy(position).add(new THREE.Vector3(15, 9, -22));
    this.rim.target.updateMatrixWorld();
    return frame;
  }
}
