import * as THREE from 'three';

export const FOG_NEAR = 20;
export const FOG_FAR = 30;
export const fogOrigin = { value: new Float32Array(3) };

export function setFogOrigin(position: THREE.Vector3) {
  fogOrigin.value[0] = position.x;
  fogOrigin.value[1] = position.y;
  fogOrigin.value[2] = position.z;
}

// Share the observer position and radial distance with Three's built-in materials.
// A typed array is retained by UniformsUtils when it clones the shader uniforms.
export function installSeaFog() {
  for (const { uniforms } of Object.values(THREE.ShaderLib)) {
    if ('fogColor' in uniforms) uniforms.seaFogOrigin = fogOrigin;
  }
  Object.assign(THREE.ShaderChunk, {
    fog_pars_vertex: `
      #ifdef USE_FOG
        uniform vec3 seaFogOrigin;
        varying vec3 vSeaFogOffset;
      #endif`,
    fog_vertex: `
      #ifdef USE_FOG
        vSeaFogOffset = mvPosition.xyz - (viewMatrix * vec4(seaFogOrigin, 1.)).xyz;
      #endif`,
    fog_pars_fragment: THREE.ShaderChunk.fog_pars_fragment.replace('varying float vFogDepth;', 'varying vec3 vSeaFogOffset;'),
    fog_fragment: `
      #ifdef USE_FOG
        float fogDistance = length(vSeaFogOffset);
        #ifdef FOG_EXP2
          float fogFactor = 1. - exp(-fogDensity * fogDensity * fogDistance * fogDistance);
        #else
          float fogFactor = smoothstep(fogNear, fogFar, fogDistance);
        #endif
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
        #ifndef OPAQUE
          gl_FragColor.a *= 1. - fogFactor;
        #endif
      #endif`,
  });
}
