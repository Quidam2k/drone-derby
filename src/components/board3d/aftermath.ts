// What a hit leaves behind (#8435): burn marks on the deck, and the pieces of a
// robot that came apart. ./effects and ./particles are the flash of a moment;
// this is what is still there when the smoke clears.
//
// Everything is pooled and nothing here is ever waited for by the replay clock.
// Both `step`s return false once they are cold or gone, so the loop can sleep.

import * as THREE from 'three';

// --------------------------------------------------------------------- burns
/** Marks on the deck at once; the oldest makes way. */
const BURNS = 28;
/** Seconds a fresh burn takes to stop glowing. */
const COOLING = 2.6;

export class Burns {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  /** Per mark: when it was made, how hot, and a number that shapes it. */
  private readonly info = new THREE.InstancedBufferAttribute(new Float32Array(BURNS * 3), 3);
  private readonly time = { value: 0 };
  private next = 0;
  private hotUntil = 0;

  constructor() {
    const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    geometry.setAttribute('aInfo', this.info);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      // Premultiplied: soot covers, embers add.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uTime: this.time },
      vertexShader: `
        attribute vec3 aInfo;
        varying vec2 vP;
        varying vec3 vInfo;
        void main() {
          vP = uv * 2.0 - 1.0;
          vInfo = aInfo;
          gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vP;
        varying vec3 vInfo;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec2 q = vP * 2.4 + vInfo.z * 17.0;
          float n = noise(q) * 0.6 + noise(q * 3.1) * 0.4;
          float r = length(vP) + (n - 0.5) * 0.75;
          float soot = (1.0 - smoothstep(0.25, 0.85, r)) * 0.88;
          float age = max(0.0, uTime - vInfo.x);
          float heat = vInfo.y * exp(-age * 1.9);
          float vein = smoothstep(0.42, 0.7, noise(q * 2.3 + 5.0)) * (1.0 - smoothstep(0.1, 0.62, r));
          vec3 glow = mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.62, 0.2), heat) * heat * vein * 3.2;
          gl_FragColor = vec4(glow, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb + vec3(0.006, 0.005, 0.005) * soot, soot);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, BURNS);
    this.mesh.frustumCulled = false;
    this.clear();
  }

  /** Scorch the deck. `along` stretches the mark the way a beam was travelling. */
  add(at: THREE.Vector3, size: number, heat = 1, along?: { x: number; z: number }): void {
    const i = this.next;
    this.next = (this.next + 1) % BURNS;
    const turn = along ? Math.atan2(-along.z, along.x) : (i * 2.4) % 6.283;
    const m = new THREE.Matrix4().compose(
      // Each a hair above the last, so overlapping marks never fight.
      new THREE.Vector3(at.x, 0.022 + i * 0.0002, at.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn),
      new THREE.Vector3(size * (along ? 1.7 : 1), 1, size * (along ? 0.75 : 1)),
    );
    this.mesh.setMatrixAt(i, m);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.info.setXYZ(i, this.time.value, heat, (i * 0.618) % 1);
    this.info.needsUpdate = true;
    this.hotUntil = this.time.value + COOLING;
    this.mesh.visible = true;
  }

  clear(): void {
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < BURNS; i++) this.mesh.setMatrixAt(i, none);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.hotUntil = 0;
    this.mesh.visible = false;
  }

  step(dt: number): boolean {
    this.time.value += dt;
    return this.time.value < this.hotUntil;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}

// ------------------------------------------------------------------ wreckage
/** Seconds the pieces lie there, the last of them sinking away. */
export const WRECK_SECONDS = 5;
const SINK = 0.8;
/** Biggest pieces kept per robot; the rest are lost in the fire. */
const PIECES = 22;
const GRAVITY = 12;
/** Down here a piece is in the furnace. */
const LOST = -3;

interface Piece {
  pivot: THREE.Group;
  /** Half the piece's smallest side: how high its middle rests. */
  rest: number;
  v: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
}

/** A robot's own parts, thrown clear and left lying on the deck. */
export class Wreckage {
  readonly group = new THREE.Group();
  private pieces: Piece[] = [];
  private seed = 11;

  /** `solid`: is there floor here? Over a pit or the drop there is none, and a piece goes down it. */
  constructor(private readonly solid: (x: number, z: number) => boolean = () => true) {}

  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /**
   * Break a robot up where it stands. `model` is a bot in separate parts (the
   * rig's own body is merged for drawing, so it has none); it is posed at
   * `where` and its geometry and paint are borrowed, not copied.
   */
  scatter(model: THREE.Object3D, where: THREE.Matrix4): void {
    model.matrixAutoUpdate = false;
    model.matrix.copy(where);
    model.updateMatrixWorld(true);
    const middle = new THREE.Vector3().setFromMatrixPosition(where);
    const parts: { mesh: THREE.Mesh; box: THREE.Box3; size: THREE.Vector3; bulk: number }[] = [];
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (mesh.material as THREE.Material).transparent) return;
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
      const size = box.getSize(new THREE.Vector3());
      parts.push({ mesh, box, size, bulk: size.x * size.y + size.y * size.z + size.x * size.z });
    });
    parts.sort((a, b) => b.bulk - a.bulk);
    for (const { mesh, box, size } of parts.slice(0, PIECES)) {
      const at = box.getCenter(new THREE.Vector3());
      const pivot = new THREE.Group();
      pivot.position.copy(at);
      const copy = new THREE.Mesh(mesh.geometry, mesh.material);
      copy.matrixAutoUpdate = false;
      copy.matrix.makeTranslation(-at.x, -at.y, -at.z).multiply(mesh.matrixWorld);
      copy.castShadow = true;
      pivot.add(copy);
      this.group.add(pivot);
      // Outward from the middle, or anywhere if it sat dead centre. Small bits fly furthest.
      const out = new THREE.Vector3(at.x - middle.x, 0, at.z - middle.z);
      if (out.lengthSq() < 0.004) out.set(this.rand() - 0.5, 0, this.rand() - 0.5);
      const light = 1.5 - Math.min(1, Math.max(size.x, size.y, size.z));
      out.normalize().multiplyScalar((0.7 + 1.1 * this.rand()) * light);
      this.pieces.push({
        pivot,
        rest: Math.max(0.03, Math.min(size.x, size.y, size.z) / 2),
        v: out.setY((2.2 + 2.6 * this.rand()) * light + 0.8),
        spin: new THREE.Vector3(this.rand() - 0.5, (this.rand() - 0.5) * 0.6, this.rand() - 0.5).multiplyScalar(16),
        age: 0,
      });
    }
  }

  step(dt: number): boolean {
    if (!this.pieces.length) return false;
    this.pieces = this.pieces.filter((p) => {
      p.age += dt;
      if (p.age >= WRECK_SECONDS || p.pivot.position.y < LOST) {
        this.group.remove(p.pivot);
        return false;
      }
      p.v.y -= GRAVITY * dt;
      p.pivot.position.addScaledVector(p.v, dt);
      p.pivot.rotation.x += p.spin.x * dt;
      p.pivot.rotation.y += p.spin.y * dt;
      p.pivot.rotation.z += p.spin.z * dt;
      const { x, y, z } = p.pivot.position;
      // Once it is below the deck it stays below: it can't come back up through it.
      if (y < p.rest && y > -0.15 && this.solid(x, z)) {
        p.pivot.position.y = p.rest;
        // Too slow to bounce again: it lies where it is.
        p.v.set(p.v.x * 0.5, p.v.y < -1.2 ? p.v.y * -0.34 : 0, p.v.z * 0.5);
        p.spin.multiplyScalar(0.45);
      }
      const left = (WRECK_SECONDS - p.age) / SINK;
      if (left < 1) p.pivot.scale.setScalar(Math.max(left, 1e-3));
      return true;
    });
    return this.pieces.length > 0;
  }

  clear(): void {
    this.pieces = [];
    this.group.clear();
  }
}
