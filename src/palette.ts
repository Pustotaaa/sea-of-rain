import * as THREE from 'three';

const tropical = {
  water: 0x2f8f8a, depth: 0x14504f, sky: 0x8db5ab, sand: 0xd1c69b, grass: 0x6a8954,
  wood: 0x927048, metal: 0x657e7d, crystal: 0x7ce1cd, enemy: 0xd5d3ae, eyes: 0x47d89a,
  accent: 0xc4e6ac, danger: 0xe4a07d, healing: 0x66dcb2, tower: 0xffcf81, lantern: 0xffbe71,
  foam: 0xb0d5c3,
};
const night = {
  water: 0x102343, depth: 0x060e24, sky: 0x121a37, sand: 0x969099, grass: 0x544063,
  wood: 0x79523c, metal: 0x7a83a1, crystal: 0xb18bff, enemy: 0x8a5cf0, eyes: 0xd6b9ff,
  accent: 0xf2c46d, danger: 0xff5e6c, healing: 0xa9baff, tower: 0xffcc7f, lantern: 0xffac5b,
  foam: 0x617ca6,
};
const toy = {
  water: 0x1fb5d4, depth: 0x0e7c9e, sky: 0xbfefff, sand: 0xf6e2a8, grass: 0x5cc24a,
  wood: 0xc77b3f, metal: 0x8e9bae, crystal: 0xff7ad9, enemy: 0xe0453a, eyes: 0xffc698,
  accent: 0xffd23f, danger: 0xff4d4d, healing: 0x54e8c2, tower: 0xffe953, lantern: 0xffbe71,
  foam: 0x97e7e5,
};
export type PaletteRole = keyof typeof tropical;
type PaletteColors = Record<PaletteRole, THREE.Color>;
type PaletteMode = 'cycle' | 'tropical' | 'night' | 'toy';
const modeOrder: PaletteMode[] = ['cycle', 'tropical', 'night', 'toy'];
const modeLabels: Record<PaletteMode, string> = { cycle: 'день и ночь', tropical: 'Тропики', night: 'Ночное море', toy: 'Игрушечная' };
const colorRoles = Object.keys(tropical) as PaletteRole[];
const colors = (data: typeof tropical) => Object.fromEntries(colorRoles.map(role => [role, new THREE.Color(data[role])])) as PaletteColors;
const dayColors = colors(tropical), nightColors = colors(night), toyColors = colors(toy);
export const sceneColors = colors(tropical);
const nightAmount = { value: 0 };
const materialRoles = ['wood', 'metal', 'grass', 'enemy', 'tower', 'healing'] as const;
type MaterialRole = typeof materialRoles[number];
const uniforms = { value: materialRoles.map(role => sceneColors[role]) };
const paletteMaterials = new Map<string, THREE.MeshStandardMaterial>();
const materialSettings = new Map<THREE.MeshStandardMaterial, { role: PaletteRole; emissive: number; nightBoost: number; shade: number }>();
const colorListeners = new Set<() => void>();

export class GamePalette {
  readonly colors = sceneColors;
  private mode: PaletteMode = 'cycle';
  private appliedMode?: PaletteMode;
  private appliedNight = -1;
  constructor(fixedMode?: PaletteMode) {
    if (fixedMode) { this.mode = fixedMode; return; }
    try {
      const saved = localStorage.getItem('archipelago-palette') as PaletteMode | null;
      if (saved && modeOrder.includes(saved)) this.mode = saved;
    } catch { /* Private browsing can restrict storage. */ }
  }
  cycle() {
    this.mode = modeOrder[(modeOrder.indexOf(this.mode) + 1) % modeOrder.length];
    try { localStorage.setItem('archipelago-palette', this.mode); } catch { /* The current selection still applies. */ }
    return modeLabels[this.mode];
  }
  update(daylight: number) {
    const darkness = this.mode === 'cycle' ? 1 - THREE.MathUtils.smoothstep(daylight, .24, .84) : Number(this.mode === 'night');
    const amount = Math.round(darkness * 255) / 255;
    if (this.appliedMode !== this.mode || amount !== this.appliedNight) {
      const source = this.mode === 'toy' ? toyColors : dayColors;
      for (const role of colorRoles) this.colors[role].copy(source[role]).lerp(nightColors[role], amount);
      nightAmount.value = amount;
      for (const [material, settings] of materialSettings) updateMaterial(material, settings);
      for (const listener of colorListeners) listener();
      if (typeof document !== 'undefined') {
        const style = document.documentElement.style;
        style.setProperty('--accent', `#${this.colors.accent.getHexString()}`);
        for (const role of ['danger', 'healing', 'wood', 'metal', 'crystal', 'sand', 'tower', 'grass'] as const) style.setProperty(`--${role}`, `#${this.colors[role].getHexString()}`);
      }
      this.appliedMode = this.mode; this.appliedNight = amount;
    }
    if (this.mode === 'night') return .16;
    if (this.mode === 'tropical' || this.mode === 'toy') return Math.max(.76, daylight);
    return daylight;
  }
}

function updateMaterial(material: THREE.MeshStandardMaterial, settings: { role: PaletteRole; emissive: number; nightBoost: number; shade: number }) {
  material.color.copy(sceneColors[settings.role]).multiplyScalar(settings.shade);
  material.emissive.copy(sceneColors[settings.role]);
  material.emissiveIntensity = settings.emissive + settings.nightBoost * nightAmount.value;
}

export function paletteMaterial(role: PaletteRole, emissive = 0, nightBoost = 0, shade = 1) {
  const key = `${role}/${emissive}/${nightBoost}/${shade}`;
  let material = paletteMaterials.get(key);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ roughness: .9 });
    const settings = { role, emissive, nightBoost, shade };
    paletteMaterials.set(key, material); materialSettings.set(material, settings); updateMaterial(material, settings);
  }
  return material;
}

export const isPaletteMaterial = (material: THREE.Material) => materialSettings.has(material as THREE.MeshStandardMaterial) || material === crystalGlow || material === lanternGlow || material === foamMaterial;
export const foamMaterial = new THREE.MeshBasicMaterial({ color: sceneColors.foam, transparent: true, opacity: .18, side: THREE.DoubleSide, depthWrite: false });
colorListeners.add(() => foamMaterial.color.copy(sceneColors.foam));

export const GLOW_LAYER = 29;
const glowSize = 32, glowPixels = new Uint8Array(glowSize * glowSize * 4);
for (let y = 0; y < glowSize; y++) for (let x = 0; x < glowSize; x++) {
  const radius = Math.hypot((x + .5) / glowSize * 2 - 1, (y + .5) / glowSize * 2 - 1);
  const i = (y * glowSize + x) * 4;
  glowPixels.set([255, 255, 255, Math.floor(255 * Math.max(0, 1 - radius) ** 3)], i);
}
const glowTexture = new THREE.DataTexture(glowPixels, glowSize, glowSize);
glowTexture.magFilter = THREE.LinearFilter; glowTexture.minFilter = THREE.LinearFilter; glowTexture.needsUpdate = true;
const crystalGlow = new THREE.SpriteMaterial({ map: glowTexture, color: sceneColors.crystal, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, opacity: .65 });
const lanternGlow = new THREE.SpriteMaterial({ map: glowTexture, color: sceneColors.lantern, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, opacity: .15 });
colorListeners.add(() => { crystalGlow.color.copy(sceneColors.crystal); crystalGlow.opacity = .65 + .25 * nightAmount.value; lanternGlow.color.copy(sceneColors.lantern); lanternGlow.opacity = .15 + .6 * nightAmount.value; });
export function paletteGlow(role: 'crystal' | 'lantern', size: number) {
  const sprite = new THREE.Sprite(role === 'crystal' ? crystalGlow : lanternGlow);
  sprite.layers.set(GLOW_LAYER);
  sprite.scale.set(size, size, 1);
  sprite.raycast = () => {};
  return sprite;
}

export function tintDetails(root: THREE.Object3D, roleOf: (material: THREE.MeshStandardMaterial) => MaterialRole | undefined) {
  const luminance = new THREE.Color();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial) || isPaletteMaterial(object.material)) return;
    const role = roleOf(object.material); if (!role) return;
    const { r, g, b } = object.material.color;
    luminance.setHex(tropical[role]);
    const target = .2126 * luminance.r + .7152 * luminance.g + .0722 * luminance.b;
    const shade = THREE.MathUtils.clamp((.2126 * r + .7152 * g + .0722 * b) / target, .2, 1.35);
    object.userData.paletteRole = materialRoles.indexOf(role) + 1;
    object.userData.paletteShade = shade;
  });
}

export function useDetailPalette(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uDetailColors = uniforms; shader.uniforms.uNightAmount = nightAmount;
    shader.vertexShader = 'attribute float instancePaletteRole; attribute float instancePaletteShade; varying vec2 vDetailPalette;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvDetailPalette = vec2(instancePaletteRole, instancePaletteShade);');
    shader.fragmentShader = `uniform vec3 uDetailColors[${materialRoles.length}]; uniform float uNightAmount; varying vec2 vDetailPalette;\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (vDetailPalette.x > .5) diffuseColor.rgb = uDetailColors[int(vDetailPalette.x + .5) - 1] * vDetailPalette.y;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (vDetailPalette.x > 1.5 && vDetailPalette.x < 2.5) { metalnessFactor = .62; roughnessFactor = .34; }');
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vDetailPalette.x > 3.5 && vDetailPalette.x < 4.5) totalEmissiveRadiance += uDetailColors[3] * vDetailPalette.y * .65 * uNightAmount;\nif (vDetailPalette.x > 4.5 && vDetailPalette.x < 5.5) totalEmissiveRadiance += uDetailColors[4] * (.12 + uNightAmount * .45);');
  };
  material.customProgramCacheKey = () => 'archipelago-detail-palette-v1';
}
