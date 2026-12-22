// A shaft of light standing on the deck (#8435): a flag being claimed, and the
// winner. One mesh, unlit, so it reads the same with or without the bloom pass.

import * as THREE from 'three';

const HEIGHT = 5;

export class Beacon {
  readonly mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private t = -1;
  private life = 0;
  private strength = 0.8;

  constructor() {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // The far wall only: the near one would lie over the robot and wash out its colour.
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color() }, uK: { value: 0 }, uT: { value: 0 } },
      vertexShader: `
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          vUv = uv;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - w.xyz);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uK; uniform float uT;
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          float face = pow(abs(dot(normalize(vN), normalize(vV))), 1.4);
          float rays = 0.75 + 0.25 * sin(vUv.x * 44.0 + uT * 1.3) * sin(vUv.x * 19.0 - uT * 0.9);
          float up = pow(max(0.0, 1.0 - vUv.y), 1.7);
          gl_FragColor = vec4(uColor * face * rays * up * uK, 1.0);
        }`,
    });
    const geometry = new THREE.CylinderGeometry(0.62, 0.42, HEIGHT, 40, 1, true).translate(0, HEIGHT / 2, 0);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
  }

  /** Light one up for `life` seconds, or until `off` when that is Infinity. */
  on(at: THREE.Vector3, color: number, life: number, strength = 0.8): void {
    this.strength = strength;
    this.mesh.position.set(at.x, 0.03, at.z);
    this.mesh.material.uniforms.uColor.value.setHex(color).lerp(new THREE.Color(0xffffff), 0.25);
    this.life = life;
    this.t = 0;
    this.mesh.visible = true;
    this.pose();
  }

  off(): void {
    this.t = -1;
    this.mesh.visible = false;
  }

  private pose(): void {
    const { uK, uT } = this.mesh.material.uniforms;
    const rise = Math.min(1, this.t / 0.22);
    const fade = this.life === Infinity ? 1 : Math.min(1, Math.max(0, (this.life - this.t) / (this.life * 0.6)));
    uK.value = rise * fade * this.strength;
    uT.value = this.t;
    this.mesh.scale.set(1, 0.3 + 0.7 * rise, 1);
  }

  /** True while it is changing; one left on for good holds still and lets the loop sleep. */
  step(dt: number): boolean {
    if (this.t < 0) return false;
    this.t += dt;
    if (this.t >= this.life) {
      this.off();
      return false;
    }
    this.pose();
    return this.life !== Infinity || this.t < 1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
