import * as THREE from 'three';
import { OCEAN_LEVEL, type DaylightFrame } from './lighting.ts';
import { fogOrigin } from './fog.ts';
import { LOCAL_LIGHT_COUNT, type LocalLighting } from './local-lighting.ts';
import { sceneColors } from './palette.ts';

const MASK_SIZE = 128;
const MASK_WORLD_SIZE = 256;
const CELL = MASK_WORLD_SIZE / MASK_SIZE;
const WAVE_SIZE = 64;

export interface ShoreIsland { center: THREE.Vector3; heights: Map<string, number> }
export interface HullBounds { centerX: number; centerZ: number; halfWidth: number; halfLength: number }

function waveTexture(phase: number) {
  const pixels = new Uint8Array(WAVE_SIZE * WAVE_SIZE * 4);
  for (let y = 0; y < WAVE_SIZE; y++) for (let x = 0; x < WAVE_SIZE; x++) {
    const u = x / WAVE_SIZE * Math.PI * 2, v = y / WAVE_SIZE * Math.PI * 2;
    const a = Math.cos(2 * u + v + phase), b = Math.cos(3 * v - u - phase), c = Math.cos(5 * u - 4 * v + phase * 2);
    const index = (x + y * WAVE_SIZE) * 4;
    pixels[index] = Math.round(128 + 39 * a + 15 * b + 10 * c);
    pixels[index + 1] = Math.round(128 + 18 * a - 42 * b - 9 * c);
    pixels[index + 2] = pixels[index + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, WAVE_SIZE, WAVE_SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function shoreDistances(islands: Iterable<ShoreIsland>, origin: THREE.Vector2, distances: Float32Array, pixels: Uint8Array) {
  distances.fill(1000);
  // The procedural terrain is cell-based. Stamp the actual coastline into a
  // nearby world-space grid and sweep it in both directions for distances.
  for (const island of islands) for (const key of island.heights.keys()) {
    const comma = key.indexOf(',');
    const x = Math.floor((island.center.x + Number(key.slice(0, comma)) - origin.x) / CELL);
    const y = Math.floor((island.center.z + Number(key.slice(comma + 1)) - origin.y) / CELL);
    if (x >= 0 && x < MASK_SIZE && y >= 0 && y < MASK_SIZE) distances[x + y * MASK_SIZE] = 0;
  }
  const diagonal = Math.SQRT2 * CELL;
  for (let y = 0; y < MASK_SIZE; y++) for (let x = 0; x < MASK_SIZE; x++) {
    const i = x + y * MASK_SIZE;
    if (x > 0) distances[i] = Math.min(distances[i], distances[i - 1] + CELL);
    if (y > 0) {
      distances[i] = Math.min(distances[i], distances[i - MASK_SIZE] + CELL);
      if (x > 0) distances[i] = Math.min(distances[i], distances[i - MASK_SIZE - 1] + diagonal);
      if (x < MASK_SIZE - 1) distances[i] = Math.min(distances[i], distances[i - MASK_SIZE + 1] + diagonal);
    }
  }
  for (let y = MASK_SIZE - 1; y >= 0; y--) for (let x = MASK_SIZE - 1; x >= 0; x--) {
    const i = x + y * MASK_SIZE;
    if (x < MASK_SIZE - 1) distances[i] = Math.min(distances[i], distances[i + 1] + CELL);
    if (y < MASK_SIZE - 1) {
      distances[i] = Math.min(distances[i], distances[i + MASK_SIZE] + CELL);
      if (x > 0) distances[i] = Math.min(distances[i], distances[i + MASK_SIZE - 1] + diagonal);
      if (x < MASK_SIZE - 1) distances[i] = Math.min(distances[i], distances[i + MASK_SIZE + 1] + diagonal);
    }
    pixels[i] = Math.round(Math.min(distances[i] / 24, 1) * 255);
  }
}

const vertexShader = `
  varying vec3 vWorld;
  uniform float uTime;
  #include <fog_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.);
    world.y += sin(world.x * .22 + world.z * .11 + uTime * .8) * .055
             + sin(world.z * .35 - world.x * .09 - uTime * .65) * .035;
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    #include <fog_vertex>
    gl_Position = projectionMatrix * mvPosition;
  }`;

const fragmentShader = `
  varying vec3 vWorld;
  uniform sampler2D uNormal1, uNormal2, uShore, uMirror, uEnvironment;
  uniform vec3 uEnvLayout;
  uniform float uEnvMix;
  #define ENVMAP_TYPE_CUBE_UV
  #define CUBEUV_TEXEL_WIDTH uEnvLayout.x
  #define CUBEUV_TEXEL_HEIGHT uEnvLayout.y
  #define CUBEUV_MAX_MIP uEnvLayout.z
  #include <cube_uv_reflection_fragment>
  uniform mat4 uMirrorMatrix;
  uniform vec2 uShoreOrigin, uMirrorTexel;
  uniform vec4 uShip, uHull;
  uniform float uTime, uSpeed, uDay, uSunStrength, uMirrorStrength;
  #include <fog_pars_fragment>
  uniform vec3 uWater, uDepth, uSand, uFoam, uHorizon, uZenith, uSunColor, uSunDirection;
  uniform vec4 uLocalLight[${LOCAL_LIGHT_COUNT}];
  uniform vec3 uLocalRadiance[${LOCAL_LIGHT_COUNT}];
  void main() {
    vec2 p = vWorld.xz;
    vec2 n1 = texture2D(uNormal1, p * .105 + uTime * vec2(.042, .024)).rg * 2. - 1.;
    vec2 n2 = texture2D(uNormal2, p.yx * .177 + uTime * vec2(-.028, .043)).rg * 2. - 1.;
    vec2 ripple = n1 * .53 + n2 * .31;
    vec3 N = normalize(vec3(ripple.x * .34, 1., ripple.y * .34));
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 R = reflect(-V, N);
    float fresnel = .025 + .975 * pow(1. - clamp(dot(N, V), 0., 1.), 4.4);
    vec3 sky = mix(uHorizon, uZenith, smoothstep(0., .9, R.y));
    if (uEnvMix > 0.) {
      vec3 bakedSky = textureCubeUV(uEnvironment, R, .28).rgb;
      sky = mix(sky, min(bakedSky, vec3(.8)), uEnvMix);
    }
    float spec = max(0., dot(R, uSunDirection));
    sky += uSunColor * uSunStrength * (.16 * pow(spec, 36.) + 2.3 * pow(spec, 200.));

    vec2 coastUV = (p - uShoreOrigin) / ${MASK_WORLD_SIZE.toFixed(1)};
    float valid = step(0., min(coastUV.x, coastUV.y)) * step(max(coastUV.x, coastUV.y), 1.);
    float depth = mix(24., texture2D(uShore, coastUV).r * 24., valid);
    float shallow = 1. - smoothstep(.6, 10., depth);
    vec2 bed = p + ripple * (.3 + depth * .09);
    float sandBands = .89 + .11 * sin(bed.x * 3.4 + bed.y * 1.7 + n1.y * .6)
                    + .07 * sin(bed.y * 7.8 + bed.x * 3.9);
    float caustic = pow(max(0., sin(bed.x * 2.4 + uTime * .42) * sin(bed.y * 2.1 - uTime * .45)), 9.);
    vec3 seabed = uSand * sandBands * (.17 + uDay * .65) + uFoam * caustic * uDay * .12;
    vec3 water = mix(uDepth, uWater, .25 + .63 * shallow);
    water = mix(water, seabed, shallow * .54);

    float mirrorMix = 0.;
    if (uMirrorStrength > 0.) {
      vec4 reflected = uMirrorMatrix * vec4(p.x, ${OCEAN_LEVEL.toFixed(2)}, p.y, 1.);
      vec2 mirrorUV = reflected.xy / max(.001, reflected.w) + ripple * .019;
      float edge = min(min(mirrorUV.x, mirrorUV.y), min(1. - mirrorUV.x, 1. - mirrorUV.y));
      mirrorMix = smoothstep(.015, .075, edge) * step(0., reflected.w) * uMirrorStrength;
      vec2 axis = uMirrorTexel * (1.4 + 1.8 * length(ripple));
      vec3 mirror = texture2D(uMirror, mirrorUV).rgb * .4;
      mirror += (texture2D(uMirror, mirrorUV + vec2(axis.x, 0.)).rgb
               + texture2D(uMirror, mirrorUV - vec2(axis.x, 0.)).rgb
               + texture2D(uMirror, mirrorUV + vec2(0., axis.y)).rgb
               + texture2D(uMirror, mirrorUV - vec2(0., axis.y)).rgb) * .15;
      sky = mix(sky, mirror, mirrorMix);
    }
    vec3 color = mix(water, sky, fresnel);

    vec2 worldShip = p - uShip.xy;
    vec2 localShip = vec2(dot(worldShip, uShip.zw), dot(worldShip, vec2(-uShip.w, uShip.z))) - uHull.xy;
    vec2 box = abs(localShip) - uHull.zw;
    float hullDistance = length(max(box, 0.)) + min(max(box.x, box.y), 0.);
    float hullFoam = (1. - smoothstep(.05, 1.05, hullDistance)) * smoothstep(-.4, .08, hullDistance);
    float wakeLength = clamp(abs(uSpeed) * 1.05, 1., 24.);
    float aft = localShip.y * sign(uSpeed) - uHull.w;
    float wake = smoothstep(0., .9, aft) * (1. - smoothstep(.8, wakeLength, aft))
               * (1. - smoothstep(.28, .88, abs(abs(localShip.x) - uHull.z - aft * .25)))
               * smoothstep(.35, 3.9, abs(uSpeed));
    float foamNoise = .5 + n1.x * .37 + n2.y * .29;
    float shoreFoam = (1. - smoothstep(.4, 3.8, depth))
                    * smoothstep(.33, .68, foamNoise + sin(depth * 2.3 - uTime * 1.85) * .21);
    float foam = clamp(shoreFoam * .58 + hullFoam * foamNoise * .42 + wake * foamNoise * .67, 0., .78);
    color = mix(color, uFoam * (.58 + uDay * .42), foam);
    for (int i = 0; i < ${LOCAL_LIGHT_COUNT}; i++) {
      vec3 delta = uLocalLight[i].xyz - vWorld;
      float distanceSq = dot(delta, delta);
      float radius = uLocalLight[i].w;
      if (distanceSq >= radius * radius) continue;
      vec3 lightDir = delta * inversesqrt(max(distanceSq, .01));
      float edge = 1. - distanceSq / (radius * radius);
      float diffuse = max(dot(N, lightDir), 0.);
      float glint = pow(max(dot(R, lightDir), 0.), 32.);
      color += uLocalRadiance[i] * edge * edge * (diffuse * (.014 + .02 * shallow + .035 * foam) + glint * .22) / max(distanceSq, .8);
    }
    gl_FragColor = vec4(color, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export class OceanSurface {
  private readonly pixels = new Uint8Array(MASK_SIZE * MASK_SIZE).fill(255);
  private readonly distances = new Float32Array(MASK_SIZE * MASK_SIZE);
  private readonly shore = new THREE.DataTexture(this.pixels, MASK_SIZE, MASK_SIZE, THREE.RedFormat);
  private readonly shoreOrigin = new THREE.Vector2(-128, -128);
  private readonly noReflection = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  readonly material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader, fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), seaFogOrigin: fogOrigin,
      uTime: { value: 0 }, uDay: { value: 1 },
      uWater: { value: sceneColors.water }, uDepth: { value: sceneColors.depth }, uSand: { value: sceneColors.sand },
      uFoam: { value: sceneColors.foam }, uHorizon: { value: sceneColors.sky }, uZenith: { value: sceneColors.sky },
      uSunDirection: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uSunStrength: { value: 0 },
      uNormal1: { value: waveTexture(.4) }, uNormal2: { value: waveTexture(2.1) },
      uShore: { value: this.shore }, uShoreOrigin: { value: this.shoreOrigin },
      uShip: { value: new THREE.Vector4(0, 0, 1, 0) }, uHull: { value: new THREE.Vector4(0, 0, 2.5, 4.5) },
      uSpeed: { value: 0 }, uMirror: { value: this.noReflection }, uMirrorMatrix: { value: new THREE.Matrix4() },
      uMirrorTexel: { value: new THREE.Vector2() }, uMirrorStrength: { value: 0 },
      uEnvironment: { value: this.noReflection }, uEnvLayout: { value: new THREE.Vector3(1, 1, 7) }, uEnvMix: { value: 0 },
      uLocalLight: { value: Array.from({ length: LOCAL_LIGHT_COUNT }, () => new THREE.Vector4()) },
      uLocalRadiance: { value: Array.from({ length: LOCAL_LIGHT_COUNT }, () => new THREE.Vector3()) },
    },
  });
  readonly mesh = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400, 100, 100), this.material);

  constructor(scene: THREE.Scene) {
    this.shore.magFilter = this.shore.minFilter = THREE.LinearFilter;
    this.shore.needsUpdate = this.noReflection.needsUpdate = true;
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = OCEAN_LEVEL;
    this.mesh.userData.excludeFromReflection = true;
    scene.add(this.mesh);
  }

  updateMask(position: THREE.Vector3, islands: Iterable<ShoreIsland>, dirty: boolean) {
    const x = Math.floor(position.x / 32) * 32 - MASK_WORLD_SIZE / 2;
    const z = Math.floor(position.z / 32) * 32 - MASK_WORLD_SIZE / 2;
    if (!dirty && x === this.shoreOrigin.x && z === this.shoreOrigin.y) return;
    this.shoreOrigin.set(x, z);
    shoreDistances(islands, this.shoreOrigin, this.distances, this.pixels);
    this.shore.needsUpdate = true;
  }

  update(time: number, daylight: number, frame: DaylightFrame) {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uDay.value = daylight;
    u.uHorizon.value = frame.horizon;
    u.uZenith.value = frame.zenith;
    u.uSunColor.value = frame.sunColor;
    u.uSunDirection.value = frame.sunDirection;
    u.uSunStrength.value = frame.sunIntensity * .2;
  }

  setLocalLights(lighting: LocalLighting) {
    this.material.uniforms.uLocalLight.value = lighting.positions;
    this.material.uniforms.uLocalRadiance.value = lighting.radiance;
  }

  setShip(position: THREE.Vector3, yaw: number, speed: number, bounds: HullBounds) {
    const u = this.material.uniforms;
    u.uShip.value.set(position.x, position.z, Math.cos(yaw), -Math.sin(yaw));
    u.uHull.value.set(bounds.centerX, bounds.centerZ, bounds.halfWidth, bounds.halfLength);
    u.uSpeed.value = speed;
  }

  setEnvironment(texture: THREE.Texture | null) {
    const u = this.material.uniforms;
    u.uEnvironment.value = texture ?? this.noReflection;
    u.uEnvMix.value = texture ? .10 * u.uDay.value : 0;
    if (texture) u.uEnvLayout.value.set(1 / texture.image.width, 1 / texture.image.height, Math.log2(texture.image.height) - 2);
  }

  setReflection(texture: THREE.Texture | null, matrix: THREE.Matrix4, strength: number) {
    const u = this.material.uniforms;
    u.uMirror.value = texture ?? this.noReflection;
    u.uMirrorMatrix.value.copy(matrix);
    u.uMirrorStrength.value = strength;
    if (texture) u.uMirrorTexel.value.set(1 / texture.image.width, 1 / texture.image.height);
  }
}
