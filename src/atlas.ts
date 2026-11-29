import * as THREE from 'three';
import { sceneColors } from './palette.ts';

const side = 16, cols = 4, rows = 2, pixels = new Uint8Array(side * cols * side * rows * 4);
for (let tile = 0; tile < 8; tile++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
  const hash = ((x * 73 + y * 151 + tile * 43) ^ x * y * 7) % 23;
  let value = 217 + hash;
  if (tile === 0 && (x % 6 === 0 || y === 15)) value -= 25;
  if (tile === 2 && (x === 1 || x === 14) && (y === 1 || y === 14)) value = 160;
  if (tile === 3 && (x + y) % 7 === 0) value -= 23;
  const i = ((Math.floor(tile / cols) * side + y) * side * cols + tile % cols * side + x) * 4;
  pixels[i] = pixels[i + 1] = pixels[i + 2] = value; pixels[i + 3] = 255;
}
export const voxelAtlas = new THREE.DataTexture(pixels, side * cols, side * rows, THREE.RGBAFormat);
voxelAtlas.magFilter = THREE.NearestFilter; voxelAtlas.minFilter = THREE.NearestFilter; voxelAtlas.generateMipmaps = false; voxelAtlas.colorSpace = THREE.SRGBColorSpace; voxelAtlas.needsUpdate = true;
function createMaterial(instanced: boolean) {
  const material = new THREE.MeshStandardMaterial({ map: voxelAtlas, roughness: .95, vertexColors: !instanced });
  material.onBeforeCompile = shader => {
    const attribute = instanced ? 'instanceTile' : 'atlasTile';
    shader.vertexShader = `attribute float ${attribute}; varying float vVoxelTile;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>\nvVoxelTile = ${attribute};`);
    shader.uniforms.uPaletteSand = { value: sceneColors.sand };
    shader.uniforms.uPaletteGrass = { value: sceneColors.grass };
    shader.uniforms.uPaletteWood = { value: sceneColors.wood };
    shader.uniforms.uPaletteMetal = { value: sceneColors.metal };
    shader.uniforms.uPaletteDepth = { value: sceneColors.depth };
    shader.fragmentShader = 'varying float vVoxelTile; uniform vec3 uPaletteSand, uPaletteGrass, uPaletteWood, uPaletteMetal, uPaletteDepth;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#ifdef USE_MAP\nvec2 atlasOffset = vec2(mod(vVoxelTile, 4.0), floor(vVoxelTile / 4.0));\nvec2 atlasUV = (atlasOffset + .04 + fract(vMapUv) * .92) / vec2(4.0, 2.0);\nvec4 atlasTexel = texture2D(map, atlasUV);\ndiffuseColor *= atlasTexel;\n#endif`);
    const swatches = instanced
      ? `if (vVoxelTile < .5) diffuseColor.rgb = texel * uPaletteWood;
         else if (vVoxelTile < 1.5) diffuseColor.rgb = texel * mix(uPaletteSand, uPaletteMetal, .64);
         else if (vVoxelTile < 2.5) diffuseColor.rgb = texel * uPaletteMetal;
         else if (vVoxelTile < 3.5) diffuseColor.rgb = texel * uPaletteGrass * .82;`
      : `if (vVoxelTile > 4.5) diffuseColor.rgb = texel * uPaletteSand;
         else if (vVoxelTile > 2.5) diffuseColor.rgb = texel * uPaletteGrass;
         else if (vVoxelTile > 1.5) diffuseColor.rgb = texel * mix(uPaletteGrass, uPaletteDepth, .55);
         else diffuseColor.rgb = texel * mix(uPaletteSand, uPaletteMetal, .38) * .77;`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n#ifdef USE_MAP\nvec3 texel = atlasTexel.rgb;\n${swatches}\n#endif`);
    if (instanced) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (vVoxelTile > 1.5 && vVoxelTile < 2.5) { metalnessFactor = .64; roughnessFactor = .29; }');
    }
    if (!instanced) {
      shader.vertexShader = 'attribute float terrainAO; varying float vTerrainAO;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTerrainAO = terrainAO;');
      shader.fragmentShader = 'varying float vTerrainAO;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', 'diffuseColor.rgb *= vTerrainAO;\n#include <roughnessmap_fragment>');
    }
  };
  material.customProgramCacheKey = () => instanced ? 'voxel-atlas-instances-v2' : 'voxel-atlas-terrain-v3'; return material;
}
export const terrainMaterial = createMaterial(false), blockMaterial = createMaterial(true);
export const isAtlasMaterial = (material: THREE.Material) => material === terrainMaterial || material === blockMaterial;
