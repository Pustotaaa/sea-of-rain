import * as THREE from 'three';

type Effect = 'spark' | 'dust' | 'spray' | 'wind';
const styles = {
  spark: { speed: 2.8, gravity: 2.5, life: .8, size: 7 },
  dust: { speed: 1.2, gravity: .35, life: .55, size: 10 },
  spray: { speed: 1.6, gravity: 3.6, life: .7, size: 8 },
  wind: { speed: .42, gravity: 0, life: 1.2, size: 5 },
} as const;
const capacity = 320;

export class SeaParticles {
  private geometry = new THREE.BufferGeometry();
  private positions = new Float32Array(capacity * 3);
  private shades = new Float32Array(capacity * 3);
  private sizes = new Float32Array(capacity);
  private alpha = new Float32Array(capacity);
  private particles = Array.from({ length: capacity }, () => ({
    position: new THREE.Vector3(), velocity: new THREE.Vector3(), shade: new THREE.Color(),
    life: 0, age: 0, size: 0, gravity: 0,
  }));
  private cursor = 0;

  constructor(scene: THREE.Scene, private reducedMotion: boolean) {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('shade', new THREE.BufferAttribute(this.shades, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('diameter', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 shade;
        attribute float diameter;
        attribute float alpha;
        varying vec3 tint;
        varying float opacity;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = clamp(diameter * 5.0 / max(0.1, -view.z), 1.0, 22.0);
          tint = shade;
          opacity = alpha;
        }`,
      fragmentShader: `
        varying vec3 tint;
        varying float opacity;
        void main() {
          float distanceToCenter = length(gl_PointCoord - vec2(0.5));
          gl_FragColor = vec4(tint, opacity * (1.0 - smoothstep(0.06, 0.5, distanceToCenter)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const points = new THREE.Points(this.geometry, material);
    points.frustumCulled = false;
    points.userData.excludeFromReflection = true;
    scene.add(points);
  }

  emit(effect: Effect, position: THREE.Vector3, color: number, count: number, drift?: THREE.Vector3) {
    if (this.reducedMotion && effect === 'wind') return;
    const spec = styles[effect];
    const amount = this.reducedMotion ? Math.ceil(count / 3) : count;
    for (let index = 0; index < amount; index++) {
      const particle = this.particles[this.cursor++ % capacity];
      particle.position.copy(position);
      particle.velocity.set((Math.random() - .5) * spec.speed, (.2 + Math.random()) * spec.speed, (Math.random() - .5) * spec.speed);
      if (drift) particle.velocity.add(drift);
      particle.shade.setHex(color);
      particle.life = spec.life * (.55 + Math.random() * .45);
      particle.age = 0;
      particle.size = spec.size * (.75 + Math.random() * .55);
      particle.gravity = spec.gravity;
    }
  }

  update(dt: number) {
    let count = 0;
    for (const particle of this.particles) {
      if (particle.age >= particle.life) continue;
      particle.age += dt;
      particle.velocity.y -= particle.gravity * dt;
      particle.position.addScaledVector(particle.velocity, dt);
      particle.position.toArray(this.positions, count * 3);
      particle.shade.toArray(this.shades, count * 3);
      this.sizes[count] = particle.size;
      this.alpha[count] = Math.max(0, 1 - particle.age / particle.life) * .85;
      count++;
    }
    this.geometry.setDrawRange(0, count);
    if (count) for (const name of ['position', 'shade', 'diameter', 'alpha']) {
      this.geometry.getAttribute(name).needsUpdate = true;
    }
  }
}
