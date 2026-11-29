import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OCEAN_LEVEL, type DaylightFrame } from './lighting.ts';
import { FOG_FAR, FOG_NEAR, fogOrigin } from './fog.ts';
import { RETRO_HEIGHT, RetroOutputPass } from './retro-output.ts';
import { GLOW_LAYER } from './palette.ts';

const MIRROR_LAYER = 30;
const WORLD_TO_REFLECTOR = new THREE.Matrix4();
const REFLECTOR_DRAW_GROUP = new THREE.Group();

export class RenderQuality {
  high = false;
  private retro = false;
  readonly supportsEffects: boolean;
  drawCalls = 0;
  mirrorCalls = 0;
  triangles = 0;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly environmentScene = new THREE.Scene();
  private readonly sky = new Sky();
  private environmentTarget?: THREE.WebGLRenderTarget;
  private lastPhase = -1;
  private lastDaylight = -1;
  private readonly lastHorizon = new THREE.Color();
  private composer?: EffectComposer;
  private output?: RetroOutputPass;
  private gtao?: GTAOPass;
  private bloom?: UnrealBloomPass;
  private mirror?: Reflector;
  private readonly mirrorMatrix = new THREE.Matrix4();
  private mirrorObjects = new Set<THREE.Object3D>();
  private readonly size = new THREE.Vector2();

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    this.camera.layers.enable(GLOW_LAYER);
    this.supportsEffects = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sky.scale.setScalar(400);
    this.environmentScene.add(this.sky);
  }

  setHigh(enable: boolean) {
    this.high = enable && this.supportsEffects;
    if (!this.high) this.updateMirrorLayers([]);
  }

  setRetro(enable: boolean) {
    if (this.retro === enable) return;
    this.retro = enable;
    if (this.output) this.output.retro = enable;
    this.resize();
  }

  resize() {
    const size = this.renderer.getDrawingBufferSize(this.size);
    if (this.retro && size.y > RETRO_HEIGHT) {
      size.x = Math.max(1, Math.round(size.x * RETRO_HEIGHT / size.y));
      size.y = RETRO_HEIGHT;
    }
    if (this.composer) {
      const ratio = this.retro ? 1 : this.renderer.getPixelRatio();
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(size.x / ratio, size.y / ratio);
      this.gtao?.setSize(Math.max(1, Math.round(size.x * .65 / ratio)), Math.max(1, Math.round(size.y * .65 / ratio)));
    }
    if (this.mirror) {
      this.mirror.getRenderTarget().setSize(Math.max(1, Math.floor(size.x / 2)), Math.max(1, Math.floor(size.y / 2)));
    }
  }

  render(frame: DaylightFrame, daylight: number, ship: THREE.Object3D, islands: Iterable<THREE.Object3D>, dt: number,
    bindWater: (mirror: THREE.Texture | null, transform: THREE.Matrix4, strength: number, sky: THREE.Texture | null) => void) {
    if (this.supportsEffects) this.updateEnvironment(frame, daylight);
    const restoreReset = this.renderer.info.autoReset;
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    try {
      this.camera.updateMatrixWorld();
      const texture = this.high ? this.renderMirror(ship, islands) : null;
      this.mirrorCalls = this.renderer.info.render.calls;
      bindWater(texture, this.mirrorMatrix, texture ? .72 : 0, this.environmentTarget?.texture ?? null);
      const glow = this.supportsEffects && frame.bloom > .015;
      if (this.high || glow || this.retro) {
        if (!this.composer) this.createComposer();
        if (this.high && !this.gtao) this.createGtao();
        if (this.gtao) this.gtao.enabled = this.high;
        if (this.bloom) {
          this.bloom.enabled = glow;
          this.bloom.strength = frame.bloom;
        }
        this.composer!.render(dt);
      } else this.renderer.render(this.scene, this.camera);
      this.drawCalls = this.renderer.info.render.calls;
      this.triangles = this.renderer.info.render.triangles;
    } finally {
      this.renderer.info.autoReset = restoreReset;
    }
  }

  private updateEnvironment(frame: DaylightFrame, daylight: number) {
    this.scene.environmentIntensity = .04 + .19 * daylight;
    const phaseDistance = Math.abs(frame.phase - this.lastPhase);
    const changedSky = Math.max(Math.abs(frame.horizon.r - this.lastHorizon.r), Math.abs(frame.horizon.g - this.lastHorizon.g), Math.abs(frame.horizon.b - this.lastHorizon.b)) > .32;
    if (this.environmentTarget && Math.min(phaseDistance, 1 - phaseDistance) < .047 && Math.abs(this.lastDaylight - daylight) < .28 && !changedSky) return;
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(frame.sunDirection);
    u.turbidity.value = 2.7 + 2 * (1 - daylight);
    u.rayleigh.value = 1.4;
    u.mieCoefficient.value = .003;
    u.mieDirectionalG.value = .79;
    const next = this.pmrem.fromScene(this.environmentScene, .09, .1, 900, { size: 128 });
    this.scene.environment = next.texture;
    this.environmentTarget?.dispose();
    this.environmentTarget = next;
    this.lastPhase = frame.phase;
    this.lastDaylight = daylight;
    this.lastHorizon.copy(frame.horizon);
  }

  private renderMirror(ship: THREE.Object3D, islands: Iterable<THREE.Object3D>) {
    if (this.camera.position.y < OCEAN_LEVEL + .12) return null;
    if (!this.mirror) {
      this.mirror = new Reflector(new THREE.PlaneGeometry(1, 1), { multisample: 0, clipBias: .003 });
      this.mirror.rotation.x = -Math.PI / 2;
      this.mirror.position.y = OCEAN_LEVEL;
      this.mirror.updateMatrixWorld(true);
      this.mirror.camera.layers.set(MIRROR_LAYER);
      this.resize();
    }
    const nearby = [...islands]
      .map(island => ({ island, distance: island.position.distanceToSquared(ship.position) }))
      .filter(entry => entry.distance <= 85 ** 2)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 2)
      .map(entry => entry.island);
    this.updateMirrorLayers([ship, ...nearby]);
    const material = this.mirror.material as THREE.ShaderMaterial;
    this.mirror.onBeforeRender(this.renderer, this.scene, this.camera, this.mirror.geometry, material, REFLECTOR_DRAW_GROUP);
    this.mirrorMatrix.copy(material.uniforms.textureMatrix.value);
    this.mirrorMatrix.multiply(WORLD_TO_REFLECTOR.copy(this.mirror.matrixWorld).invert());
    return this.mirror.getRenderTarget().texture;
  }

  private updateMirrorLayers(roots: readonly THREE.Object3D[]) {
    const next = new Set<THREE.Object3D>();
    if (roots.length) {
      function include(object: THREE.Object3D) {
        if (object.userData.excludeFromReflection) return;
        next.add(object);
        for (const child of object.children) include(child);
      }
      for (const root of roots) include(root);
      for (const child of this.scene.children) if (child instanceof THREE.Light) next.add(child);
    }
    for (const object of this.mirrorObjects) if (!next.has(object)) object.layers.disable(MIRROR_LAYER);
    for (const object of next) if (!this.mirrorObjects.has(object)) object.layers.enable(MIRROR_LAYER);
    this.mirrorObjects = next;
  }

  private createComposer() {
    const target = this.supportsEffects ? undefined : new THREE.WebGLRenderTarget(1, 1);
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (this.supportsEffects) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .5, .42, .96);
      this.composer.addPass(this.bloom);
    }
    this.output = new RetroOutputPass();
    this.output.retro = this.retro;
    this.composer.addPass(this.output);
    this.resize();
  }

  private createGtao() {
    const camera = this.camera;
    const pass = new GTAOPass(this.scene, camera, 1, 1);
    const render = pass.render.bind(pass);
    pass.render = (...args: Parameters<GTAOPass['render']>) => {
      const autoUpdate = this.renderer.shadowMap.autoUpdate;
      this.renderer.shadowMap.autoUpdate = false;
      // GTAO replaces materials, so a glow sprite would write its entire quad to the depth buffer.
      camera.layers.disable(GLOW_LAYER);
      try { render(...args); }
      finally {
        camera.layers.enable(GLOW_LAYER);
        this.renderer.shadowMap.autoUpdate = autoUpdate;
      }
    };
    // Fade AO in the same part of the mist as the world beneath it.
    Object.assign(pass.blendMaterial.uniforms, {
      seaFogOrigin: fogOrigin, tDepth: { value: pass.depthTexture },
      projectionInverse: { value: camera.projectionMatrixInverse }, cameraWorld: { value: camera.matrixWorld },
    });
    pass.blendMaterial.fragmentShader = `
      uniform float intensity;
      uniform sampler2D tDiffuse, tDepth;
      uniform mat4 projectionInverse, cameraWorld;
      uniform vec3 seaFogOrigin;
      varying vec2 vUv;
      void main() {
        float depth = texture2D(tDepth, vUv).r;
        vec4 view = projectionInverse * vec4(vec3(vUv, depth) * 2. - 1., 1.);
        vec3 world = (cameraWorld * vec4(view.xyz / view.w, 1.)).xyz;
        float visible = (1. - step(1., depth)) * (1. - smoothstep(${FOG_NEAR.toFixed(1)}, ${FOG_FAR.toFixed(1)}, distance(world, seaFogOrigin)));
        vec3 ao = texture2D(tDiffuse, vUv).rgb;
        gl_FragColor = vec4(mix(vec3(1.), ao, visible * intensity), 1.);
      }`;
    pass.blendIntensity = .58;
    pass.updateGtaoMaterial({ radius: 1.25, thickness: .45, samples: 8, distanceFallOff: .85 });
    this.gtao = pass;
    this.composer!.insertPass(pass, 1);
    this.resize();
  }
}
