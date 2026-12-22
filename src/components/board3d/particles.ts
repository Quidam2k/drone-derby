// Fire, smoke, sparks, confetti and flying wreckage (#8435, glow-up 3 P4).
//
// ./effects draws the marks an event leaves (rings, flashes) from a few pooled
// sprites. This is the messy half: hundreds of short-lived specks with weight,
// in two draw calls. One instanced billboard mesh carries everything soft; one
// instanced box mesh carries the chunks.
//
// Specks outlive the event that threw them (smoke hangs, chunks bounce) and
// nothing waits for them: the replay clock never reads this file. `step`
// returns false once the air is clear, so the render loop can sleep.

import * as THREE from 'three';

/** Most specks and chunks alive at once; beyond it the oldest are reused. */
export const SPECKS = 480;
export const CHUNKS = 48;

export interface Burst {
  at: THREE.Vector3;
  count: number;
  /** Outward speed, tiles a second, and how much of it goes up. */
  speed: number;
  up: number;
  /** Lean the whole burst this way (unit ground vector). */
  dir?: { x: number; z: number };
  life: number;
  /** Size at birth and at death, in tiles. */
  size: [number, number];
  /** Linear colours at birth and death. Above 1 glows on the TV (./post). */
  color: [THREE.Color, THREE.Color];
  /** 0 adds light (fire, sparks); 1 covers what is behind it (smoke, paper). */
  cover: number;
  gravity: number;
  /** Fraction of speed lost a second. */
  drag: number;
  /** A hard-edged scrap that flutters, not a soft round speck. */
  paper?: boolean;
  /** Radius the burst starts spread over. */
  spread?: number;
}

const rgb = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const FIRE: [THREE.Color, THREE.Color] = [rgb(0xffc860, 5), rgb(0xd03a08, 0.9)];
const SPARK: [THREE.Color, THREE.Color] = [rgb(0xffe0a0, 6), rgb(0xff7020, 1.6)];
/** Pale enough to show against the dark deck. */
const SMOKE: [THREE.Color, THREE.Color] = [rgb(0x8d8a8c), rgb(0x4a4d58)];
const PAPER = [0xf94144, 0xf9c74f, 0x43e0b0, 0x9d6bf2, 0xffffff, 0x3a86ff];

export class ParticleField {
  /** prefers-reduced-motion: nothing is thrown at all. */
  still = false;
  readonly group = new THREE.Group();

  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(SPECKS * 4), 4);
  private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(SPECKS * 4), 4);
  private readonly specks = Array.from({ length: SPECKS }, () => ({
    age: 1,
    life: 0,
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
    burst: null as Burst | null,
    color: null as [THREE.Color, THREE.Color] | null,
  }));
  private nextSpeck = 0;
  /** Anything in the air. An empty sky costs nothing a frame. */
  private busy = false;

  private readonly chunkMesh: THREE.InstancedMesh;
  private readonly chunks = Array.from({ length: CHUNKS }, () => ({
    age: 1,
    life: 0,
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
    turn: new THREE.Euler(),
    spin: new THREE.Vector3(),
    size: new THREE.Vector3(),
  }));
  private nextChunk = 0;
  private seed = 1;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.geometry.setAttribute('aPlace', this.place);
    this.geometry.setAttribute('aTint', this.tint);
    this.geometry.instanceCount = SPECKS;
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // Premultiplied: alpha 0 adds light, alpha 1 covers. One mesh does both.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec4 aPlace;
        attribute vec4 aTint;
        varying vec2 vP;
        varying vec4 vTint;
        varying float vPaper;
        void main() {
          vP = position.xy * 2.0;
          vTint = aTint;
          // A negative size marks paper; it turns as it falls.
          vPaper = step(aPlace.w, -0.0001);
          vec2 corner = position.xy;
          if (vPaper > 0.5) {
            float turn = float(gl_InstanceID) * 2.4 + aPlace.y * 5.0;
            corner *= vec2(0.7, cos(turn * 1.7));
            corner = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * corner;
          }
          vec4 view = viewMatrix * vec4(aPlace.xyz, 1.0);
          // Gone before it reaches the lens, where one scrap would fill the picture.
          view.xy += corner * abs(aPlace.w) * smoothstep(2.5, 5.0, -view.z);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        varying vec2 vP;
        varying vec4 vTint;
        varying float vPaper;
        void main() {
          float soft = max(vPaper, 1.0 - smoothstep(0.15, 1.0, length(vP)));
          if (soft <= 0.0) discard;
          gl_FragColor = vec4(vTint.rgb, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * soft, vTint.a * soft);
        }`,
    });
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.visible = false;
    this.chunkMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.4 }),
      CHUNKS,
    );
    this.chunkMesh.frustumCulled = false;
    this.chunkMesh.castShadow = true;
    this.chunkMesh.visible = false;
    this.group.add(mesh, this.chunkMesh);
  }

  /** Repeatable, so two runs of a replay look the same. */
  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /** Throw a burst. `paint` gives each speck its own colour (confetti). */
  burst(b: Burst, paint?: readonly number[]): void {
    if (this.still) return;
    this.busy = true;
    const at = b.at.clone();
    for (let i = 0; i < b.count; i++) {
      const s = this.specks[this.nextSpeck];
      this.nextSpeck = (this.nextSpeck + 1) % SPECKS;
      const a = this.rand() * Math.PI * 2;
      const out = b.speed * (0.35 + 0.65 * this.rand());
      const r = (b.spread ?? 0) * Math.sqrt(this.rand());
      s.age = 0;
      s.life = b.life * (0.6 + 0.4 * this.rand());
      s.burst = b;
      s.p.set(at.x + Math.cos(a) * r, at.y, at.z + Math.sin(a) * r);
      s.v.set(
        Math.cos(a) * out + (b.dir?.x ?? 0) * b.speed,
        b.up * (0.4 + 0.6 * this.rand()),
        Math.sin(a) * out + (b.dir?.z ?? 0) * b.speed,
      );
      if (paint) {
        const c = rgb(paint[Math.floor(this.rand() * paint.length)]);
        s.color = [c, c];
      } else s.color = b.color;
    }
  }

  /** A robot blows up: fireball, sparks, a column of smoke, bits of it. */
  explode(at: THREE.Vector3, color: number): void {
    if (this.still) return;
    const mid = at.clone().setY(0.35);
    this.burst({ at: mid, count: 34, speed: 1.5, up: 1.9, life: 0.55, size: [0.62, 0.1], color: FIRE, cover: 0.15, gravity: -0.6, drag: 2.6, spread: 0.2 });
    this.burst({ at: mid, count: 46, speed: 4.4, up: 5, life: 0.95, size: [0.1, 0.03], color: SPARK, cover: 0, gravity: 9, drag: 0.5 });
    this.burst({ at: mid, count: 26, speed: 0.7, up: 1.6, life: 1.9, size: [0.35, 1.15], color: SMOKE, cover: 0.62, gravity: -0.5, drag: 0.9, spread: 0.25 });
    const paint = new THREE.Color(color);
    const steel = new THREE.Color(0x2a2f3a);
    for (let i = 0; i < 16; i++) {
      const c = this.chunks[this.nextChunk];
      const a = this.rand() * Math.PI * 2;
      const out = 1.1 + this.rand() * 2.1;
      c.age = 0;
      c.life = 1.5 + this.rand() * 0.6;
      c.p.copy(mid);
      c.v.set(Math.cos(a) * out, 2.6 + this.rand() * 2.6, Math.sin(a) * out);
      c.turn.set(this.rand() * 6, this.rand() * 6, 0);
      c.spin.set(this.rand() * 16 - 8, this.rand() * 16 - 8, 0);
      c.size.set(0.07 + this.rand() * 0.13, 0.04 + this.rand() * 0.06, 0.06 + this.rand() * 0.1);
      this.chunkMesh.setColorAt(this.nextChunk, i % 3 ? paint : steel);
      this.nextChunk = (this.nextChunk + 1) % CHUNKS;
    }
    if (this.chunkMesh.instanceColor) this.chunkMesh.instanceColor.needsUpdate = true;
  }

  /** A beam lands: hot metal thrown back the way the beam came. */
  strike(at: THREE.Vector3, from: { x: number; z: number }): void {
    this.burst({ at, count: 26, speed: 1.7, up: 2.4, dir: from, life: 0.55, size: [0.09, 0.02], color: SPARK, cover: 0, gravity: 8, drag: 0.8 });
    this.burst({ at, count: 5, speed: 0.3, up: 0.8, life: 0.9, size: [0.2, 0.55], color: SMOKE, cover: 0.45, gravity: -0.3, drag: 1 });
  }

  /** Embers thrown up a pit by something falling in. */
  embers(at: THREE.Vector3): void {
    const deep = at.clone().setY(-1);
    this.burst({ at: deep, count: 60, speed: 0.8, up: 6.4, life: 1.4, size: [0.1, 0.03], color: SPARK, cover: 0, gravity: 4.2, drag: 0.7, spread: 0.32 });
    this.burst({ at: deep, count: 26, speed: 0.35, up: 4, life: 0.8, size: [0.6, 0.12], color: FIRE, cover: 0.15, gravity: -0.4, drag: 1.4, spread: 0.24 });
    this.burst({ at: at.clone().setY(0), count: 14, speed: 0.4, up: 1.5, life: 1.9, size: [0.3, 1], color: SMOKE, cover: 0.55, gravity: -0.4, drag: 0.8, spread: 0.25 });
  }

  /** Paper for a claimed flag. */
  confetti(at: THREE.Vector3, color: number): void {
    this.burst(
      { at: at.clone().setY(0.4), count: 54, speed: 1.3, up: 4.6, life: 1.7, size: [0.15, 0.12], color: FIRE, cover: 1, gravity: 5, drag: 1.5, paper: true },
      [color, color, 0x6fe3bd, 0xffffff],
    );
  }

  /** A win: paper rains on the whole board. */
  celebrate(width: number, height: number): void {
    this.burst(
      { at: new THREE.Vector3(width / 2, 5, height / 2), count: 300, speed: 0.6, up: 0.8, life: 4.2, size: [0.2, 0.17], color: FIRE, cover: 1, gravity: 1.7, drag: 1.1, paper: true, spread: Math.max(width, height) * 0.55 },
      PAPER,
    );
  }

  /** A handful more over the winner, for as long as it dances. */
  shower(at: THREE.Vector3): void {
    this.burst(
      { at: at.clone().setY(3.4), count: 15, speed: 0.5, up: 0.2, life: 3.2, size: [0.15, 0.12], color: FIRE, cover: 1, gravity: 1.7, drag: 1.1, paper: true, spread: 3 },
      PAPER,
    );
  }

  /** A hurt robot's trail: a wisp of smoke, and a spit of sparks if `badly`. */
  wound(at: THREE.Vector3, badly: boolean): void {
    this.burst({ at, count: badly ? 2 : 1, speed: 0.12, up: 0.75, life: 1.6, size: [0.2, 0.8], color: SMOKE, cover: badly ? 0.7 : 0.5, gravity: -0.25, drag: 0.6, spread: 0.1 });
    if (badly && this.rand() < 0.3) {
      this.burst({ at, count: 7, speed: 1.1, up: 1.7, life: 0.45, size: [0.07, 0.02], color: SPARK, cover: 0, gravity: 8, drag: 0.6 });
    }
  }

  /** Move everything on; false once nothing is in the air. */
  step(dt: number): boolean {
    if (!this.busy) return false;
    let specks = false;
    const c = new THREE.Color();
    this.specks.forEach((s, i) => {
      const b = s.burst;
      s.age += dt;
      if (!b || !s.color || s.age >= s.life) {
        s.burst = null;
        this.place.setXYZW(i, 0, 0, 0, 0);
        this.tint.setXYZW(i, 0, 0, 0, 0);
        return;
      }
      specks = true;
      const u = s.age / s.life;
      s.v.y -= b.gravity * dt;
      s.v.multiplyScalar(Math.max(0, 1 - b.drag * dt));
      s.p.addScaledVector(s.v, dt);
      const fade = 1 - u * u;
      c.lerpColors(s.color[0], s.color[1], u).multiplyScalar(fade * (b.cover ? b.cover : 1));
      const size = b.size[0] + (b.size[1] - b.size[0]) * u;
      this.place.setXYZW(i, s.p.x, s.p.y, s.p.z, b.paper ? -size : size);
      this.tint.setXYZW(i, c.r, c.g, c.b, b.cover * fade);
    });
    this.place.needsUpdate = this.tint.needsUpdate = true;

    let chunks = false;
    this.chunks.forEach((k, i) => {
      k.age += dt;
      if (k.age < k.life) {
        chunks = true;
        k.v.y -= 11 * dt;
        k.p.addScaledVector(k.v, dt);
        if (k.p.y < 0.05 && k.v.y < 0) {
          k.p.y = 0.05;
          k.v.set(k.v.x * 0.5, k.v.y * -0.38, k.v.z * 0.5);
          k.spin.multiplyScalar(0.45);
        }
        k.turn.x += k.spin.x * dt;
        k.turn.y += k.spin.y * dt;
        // Shrinks away over its last third instead of blinking out.
        this.s.copy(k.size).multiplyScalar(Math.min(1, (1 - k.age / k.life) * 3));
      } else this.s.setScalar(0);
      this.chunkMesh.setMatrixAt(i, this.m.compose(k.p, this.q.setFromEuler(k.turn), this.s));
    });
    this.chunkMesh.instanceMatrix.needsUpdate = true;

    this.group.children[0].visible = specks;
    this.chunkMesh.visible = chunks;
    this.busy = specks || chunks;
    return this.busy;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.chunkMesh.geometry.dispose();
    (this.chunkMesh.material as THREE.Material).dispose();
    this.chunkMesh.dispose();
  }
}
