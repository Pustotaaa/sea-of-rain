import { Vector2 } from 'three';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const RETRO_HEIGHT = 360;

export class RetroOutputPass extends OutputPass {
  retro = false;
  private readonly active = { value: false };
  private readonly size = { value: new Vector2(1, 1) };

  constructor() {
    super();
    Object.assign(this.uniforms, { retroEnabled: this.active, retroSize: this.size });
    this.material.fragmentShader = this.material.fragmentShader
      .replace('uniform sampler2D tDiffuse;', `uniform sampler2D tDiffuse;
        uniform bool retroEnabled;
        uniform vec2 retroSize;

        float bayer2(vec2 pixel) {
          vec2 cell = mod(pixel, 2.0);
          return 2.0 * mod(cell.x + cell.y, 2.0) + cell.y;
        }`)
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', `vec2 pixel = vec2(0.0);
        vec2 sampleUV = vUv;
        if (retroEnabled) {
          pixel = clamp(floor(vUv * retroSize), vec2(0.0), retroSize - 1.0);
          sampleUV = (pixel + 0.5) / retroSize;
        }
        gl_FragColor = texture2D(tDiffuse, sampleUV);`)
      .replace(/}\s*$/, `
        if (retroEnabled) {
          float bayer4 = 4.0 * bayer2(pixel) + bayer2(floor(pixel * 0.5));
          float threshold = (bayer4 + 0.5) / 16.0;
          gl_FragColor.rgb = floor(clamp(gl_FragColor.rgb, 0.0, 1.0) * 31.0 + threshold) / 31.0;
        }
      }`);
  }

  override render(...args: Parameters<OutputPass['render']>) {
    const readBuffer = args[2];
    this.active.value = this.retro;
    this.size.value.set(readBuffer.width, readBuffer.height);
    super.render(...args);
  }
}
