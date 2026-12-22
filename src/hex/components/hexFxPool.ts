// What the garden's effects are drawn with: specks (cut-out shapes), ribbons
// and clods of earth. One draw call each, however much is in the air, and none
// at all when nothing is. ./hexFx decides what to throw.
//
// A speck is written once, when it is thrown; the vertex shader works out where
// it is from its age, so a phone moves hundreds of them for the price of one
// uniform. `delay` throws it later without anything having to remember to.

import * as THREE from 'three';
import { ATLAS, SHAPE, shapeAtlas, type ShapeName } from './hexFxArt';
import { SUN_DIR } from './daylight';

/** How a speck sits in the air. */
export const POSE = {
  /** Faces the eye. */
  face: 0,
  /** Turns over and over like paper, and lies down where it lands. */
  tumble: 1,
  /** Flat on the ground. */
  flat: 2,
  /** Points the way it is flying. */
  fly: 3,
  /** Points along `v` but stays put (a stuck dart, a blade of grass); `sway` shivers it. */
  aim: 4,
} as const;

export interface Speck {
  shape: ShapeName;
  pose?: keyof typeof POSE;
  at: readonly [number, number, number];
  v?: readonly [number, number, number];
  life: number;
  delay?: number;
  /** Across, in hexes, at birth and at death. */
  size: readonly [number, number];
  color: THREE.Color;
  /** Colour at death. */
  end?: THREE.Color;
  /** 1 covers what is behind it, 0 only adds light. */
  cover?: number;
  g?: number;
  /** Share of its speed lost a second. */
  drag?: number;
  turn?: number;
  spin?: number;
  /** Wander from side to side, in hexes (radians for `aim`). */
  sway?: number;
  /** Falls no lower than this. */
  floor?: number;
  /** Shares of its life spent appearing and disappearing. */
  fade?: readonly [number, number];
  /** Circle `at` instead of flying: v becomes [radius now, radius at death, turns a second], `turn` the start angle, `g` the climb in hexes a second. */
  orbit?: boolean;
  /** Hold this age (seconds) for its whole life: the reduced-motion picture. */
  frozen?: number;
}

const FLOATS = 4;
const ATTRS = ['aPos', 'aVel', 'aSize', 'aCol', 'aEnd', 'aHow', 'aAir'] as const;

const SPECK_VERTEX = /* glsl */ `
  attribute vec4 aPos;   // xyz, birth
  attribute vec4 aVel;   // xyz, life
  attribute vec4 aSize;  // from, to, turn, spin
  attribute vec4 aCol;   // rgb, cover
  attribute vec4 aEnd;   // rgb, floor
  attribute vec4 aHow;   // shape, pose (+10 when circling), fade in, fade out
  attribute vec4 aAir;   // gravity, drag, sway, frozen age (-1: running)
  uniform float uTime;
  uniform vec3 uSun;
  varying vec2 vUv;
  varying vec4 vCol;
  varying float vInk;    // how black the outline is: less so the bigger the speck looks
  varying vec4 vMix;     // how lit, how opaque, how far burnt away (-1: does not burn), is it fire

  mat3 turned(vec3 r) {
    vec3 s = sin(r), c = cos(r);
    return mat3(c.y, 0.0, -s.y, 0.0, 1.0, 0.0, s.y, 0.0, c.y)
         * mat3(1.0, 0.0, 0.0, 0.0, c.x, s.x, 0.0, -s.x, c.x)
         * mat3(c.z, s.z, 0.0, -s.z, c.z, 0.0, 0.0, 0.0, 1.0);
  }

  void main() {
    float age = uTime - aPos.w;
    float life = max(aVel.w, 0.001);
    if (age < 0.0 || age >= life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = aAir.w >= 0.0 ? aAir.w : age;
    float u = clamp(t / life, 0.0, 1.0);
    float circling = step(9.5, aHow.y);
    float pose = aHow.y - 10.0 * circling;
    float seed = aPos.w * 7.0 + aPos.x * 13.0 + aSize.z * 5.0;

    float k = max(aAir.y, 0.15);
    float gone = (1.0 - exp(-k * t)) / k;
    vec3 p = aPos.xyz;
    vec3 going = aVel.xyz * exp(-k * t) - vec3(0.0, aAir.x * gone, 0.0);
    if (circling > 0.5) {
      float a = aSize.z + aVel.z * 6.2832 * t;
      float r = mix(aVel.x, aVel.y, 1.0 - (1.0 - u) * (1.0 - u));
      p += vec3(cos(a) * r, aAir.x * t, sin(a) * r);
      going = vec3(-sin(a), aAir.x, cos(a)) * sign(aVel.z + 0.0001);
    } else if (pose < 3.5) {
      p += aVel.xyz * gone;
      p.y -= aAir.x * (t - gone) / k;
      p.xz += aAir.z * smoothstep(0.0, 0.5, t) * vec2(sin(t * 4.3 + seed), cos(t * 3.4 + seed * 1.7));
    }
    float landed = circling > 0.5 ? 0.0 : 1.0 - smoothstep(0.0, 0.12, p.y - aEnd.w);
    p.y = max(p.y, aEnd.w);

    float size = mix(aSize.x, aSize.y, 1.0 - (1.0 - u) * (1.0 - u));
    vec2 corner = position.xy;
    float lit = 1.0;
    vec3 world;
    vec4 view;
    if (pose > 0.5 && pose < 2.5) {
      vec3 r = vec3(-1.5708, seed + aSize.z, 0.0);
      if (pose < 1.5) r = mix(vec3(seed, seed * 1.7, seed * 0.6) + aSize.w * t * vec3(1.0, 0.45, 0.7), r, landed);
      else r.y = aSize.z + aSize.w * t;
      mat3 m = turned(r);
      if (pose < 1.5) lit = 0.62 + 0.62 * abs(dot(m * vec3(0.0, 0.0, 1.0), uSun));
      view = viewMatrix * vec4(p + m * vec3(corner * size, 0.0), 1.0);
    } else {
      view = viewMatrix * vec4(p, 1.0);
      float a = circling > 0.5 ? aSize.w * t : aSize.z + aSize.w * t;
      vec2 along = vec2(cos(a), sin(a));
      if (pose > 2.5) {
        vec3 dir = pose > 3.5 ? aVel.xyz : going;
        vec2 seen = (viewMatrix * vec4(dir, 0.0)).xy;
        float len = length(seen);
        along = len > 0.0001 ? seen / len : vec2(1.0, 0.0);
        if (pose > 3.5) {
          float shiver = aAir.z * exp(-t * 6.0) * sin(t * 62.0);
          along = mat2(cos(shiver), sin(shiver), -sin(shiver), cos(shiver)) * along;
          corner.x += 0.5 * step(aAir.x, -0.5) - 0.45 * step(0.5, aAir.x);
        }
      }
      view.xy += (along * corner.x + vec2(-along.y, along.x) * corner.y) * size;
    }
    gl_Position = projectionMatrix * view;
    // Drawn as if a little nearer, so a round puff is not sliced by the ground it sits on.
    vec4 near = projectionMatrix * vec4(view.xy, view.z + (pose > 1.5 && pose < 2.5 ? 0.02 : 0.22), 1.0);
    gl_Position.z = near.z / near.w * gl_Position.w;

    // Seen from the lawn an outline is what makes a petal readable; at arm's length it is a sticker.
    float looks = size / max(-view.z, 0.1);
    vInk = 1.0 - 0.8 * smoothstep(0.018, 0.06, looks);

    float cell = aHow.x;
    vec2 q = vec2(position.x + 0.5, 0.5 - position.y);
    vUv = (vec2(mod(cell, ${ATLAS.cols}.0), floor(cell / ${ATLAS.cols}.0 + 0.001)) + q) / vec2(${ATLAS.cols}.0, ${ATLAS.rows}.0);
    float burns = step(cell, ${SHAPE.flame}.5);
    // Whatever drifts right up to the eye melts away instead of filling the screen.
    float close = smoothstep(0.7, 1.8, -view.z);
    float show = close * smoothstep(0.0, max(aHow.z, 0.0001), u) * (1.0 - smoothstep(1.0 - max(aHow.w, 0.0001), 1.0, u));
    vCol = vec4(mix(aCol.rgb, aEnd.rgb, u), aCol.a);
    // Smoke and fire thin out from the edges instead of fading like a window.
    vMix = vec4(lit, burns > 0.5 ? min(1.0, show * 3.0) : show, burns > 0.5 ? 1.0 - show : -1.0, step(abs(cell - ${SHAPE.flame}.0), 0.5));
  }`;

const SPECK_FRAGMENT = /* glsl */ `
  uniform sampler2D uAtlas;
  varying float vInk;
  varying vec2 vUv;
  varying vec4 vCol;
  varying vec4 vMix;
  void main() {
    vec4 mask = texture2D(uAtlas, vUv);
    if (mask.a < 0.01) discard;
    vec3 m = mask.rgb / mask.a;
    float a = mask.a * vMix.y;
    vec3 own = vCol.rgb;
    if (vMix.z >= 0.0) a *= smoothstep(vMix.z * 0.98, vMix.z * 0.98 + 0.16, m.b);
    else if (m.b < 0.999) own = mix(vec3(1.0, 0.86, 0.5) * max(1.0, max(vCol.r, max(vCol.g, vCol.b))), own, m.b);
    vec3 c = mix(own * vec3(0.36, 0.4, 0.5), own * vMix.x, m.r);
    // Fire has no shade: white-gold where it is thick, red where it licks out.
    if (vMix.w > 0.5) c = own * mix(vec3(1.0, 0.2, 0.05), vec3(1.0, 0.95, 0.7), smoothstep(0.25, 0.85, m.b));
    c = mix(c, mix(own * vec3(0.5, 0.42, 0.42), vec3(0.045, 0.03, 0.02) + own * 0.05, vInk), m.g);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * vCol.a);
  }`;

/** Added light and solid cut-outs in one mesh: colour is already times its alpha. */
const OVER = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

export class Specks {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly atlas = shapeAtlas();
  private readonly data: Record<(typeof ATTRS)[number], THREE.InstancedBufferAttribute>;
  private next = 0;
  /** When the last speck in the air is gone. */
  private until = 0;

  constructor(readonly room: number) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.data = Object.fromEntries(
      ATTRS.map((name) => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(room * FLOATS), FLOATS);
        a.setUsage(THREE.DynamicDrawUsage);
        this.geometry.setAttribute(name, a);
        return [name, a];
      }),
    ) as typeof this.data;
    this.geometry.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      ...OVER,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uAtlas: { value: this.atlas }, uSun: { value: SUN_DIR } },
      vertexShader: SPECK_VERTEX,
      fragmentShader: SPECK_FRAGMENT,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.userData.noAO = true;
    this.mesh.visible = false;
  }

  add(now: number, s: Speck): void {
    const i = this.next;
    this.next = (this.next + 1) % this.room;
    const { aPos, aVel, aSize, aCol, aEnd, aHow, aAir } = this.data;
    const birth = now + (s.delay ?? 0);
    const v = s.v ?? [0, 0, 0];
    const end = s.end ?? s.color;
    const fade = s.fade ?? [0.08, 0.35];
    aPos.setXYZW(i, s.at[0], s.at[1], s.at[2], birth);
    aVel.setXYZW(i, v[0], v[1], v[2], s.life);
    aSize.setXYZW(i, s.size[0], s.size[1], s.turn ?? 0, s.spin ?? 0);
    aCol.setXYZW(i, s.color.r, s.color.g, s.color.b, s.cover ?? 1);
    aEnd.setXYZW(i, end.r, end.g, end.b, s.floor ?? -9);
    aHow.setXYZW(i, SHAPE[s.shape], POSE[s.pose ?? 'face'] + (s.orbit ? 10 : 0), fade[0], fade[1]);
    aAir.setXYZW(i, s.g ?? 0, s.drag ?? 0, s.sway ?? 0, s.frozen ?? -1);
    for (const name of ATTRS) this.data[name].needsUpdate = true;
    this.geometry.instanceCount = Math.max(this.geometry.instanceCount, i + 1);
    this.until = Math.max(this.until, birth + s.life);
    this.mesh.visible = true;
  }

  /** Forget whatever has not appeared yet (someone skipped on through the replay). */
  cancelPending(now: number): void {
    const { aPos, aVel } = this.data;
    let until = 0;
    for (let i = 0; i < this.geometry.instanceCount; i++) {
      if (aPos.getW(i) > now) aVel.setW(i, 0);
      else until = Math.max(until, aPos.getW(i) + aVel.getW(i));
    }
    aVel.needsUpdate = true;
    this.until = until;
  }

  step(now: number): boolean {
    this.material.uniforms.uTime.value = now;
    this.mesh.visible = now < this.until;
    if (!this.mesh.visible) this.clear();
    return this.mesh.visible;
  }

  clear(): void {
    this.next = 0;
    this.until = 0;
    this.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.atlas.dispose();
  }
}

// ----------------------------------------------------------------- ribbons
export interface RibbonPoint {
  x: number;
  y: number;
  z: number;
  /** Half the width, in hexes. */
  w: number;
  /** 0-1: opaque, and lit. */
  a: number;
  lit: number;
}
export interface Ribbon {
  life: number;
  delay?: number;
  color: THREE.Color;
  /** The bright thread down the middle; absent = plain cloth. */
  core?: THREE.Color;
  cover?: number;
  /** Fill `out` for the point `s` (0-1) along the ribbon, `t` seconds after it began. */
  shape(t: number, s: number, out: RibbonPoint): void;
  frozen?: number;
}

const POINTS = 26;

export class Ribbons {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly attrs: Record<'position' | 'aAlong' | 'aCol' | 'aCore' | 'aEdge', THREE.BufferAttribute>;
  private readonly live: ({ r: Ribbon; from: number } | null)[];
  private next = 0;
  private readonly row = Array.from({ length: POINTS }, (): RibbonPoint => ({ x: 0, y: 0, z: 0, w: 0, a: 0, lit: 1 }));

  constructor(room: number) {
    this.live = Array.from({ length: room }, () => null);
    const n = room * POINTS * 2;
    const make = (size: number) => new THREE.BufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    this.attrs = { position: make(3), aAlong: make(3), aCol: make(4), aCore: make(3), aEdge: make(4) };
    for (const [name, a] of Object.entries(this.attrs)) this.geometry.setAttribute(name, a);
    const index: number[] = [];
    for (let r = 0; r < room; r++)
      for (let i = 0; i < POINTS - 1; i++) {
        const a = (r * POINTS + i) * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    this.geometry.setIndex(index);
    this.material = new THREE.ShaderMaterial({
      ...OVER,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aAlong;
        attribute vec4 aCol;
        attribute vec3 aCore;
        attribute vec4 aEdge; // side (-1, 1), half width, alpha, lit
        varying vec4 vCol;
        varying vec3 vCore;
        varying vec3 vEdge;
        void main() {
          vec4 view = viewMatrix * vec4(position, 1.0);
          vec2 d = (viewMatrix * vec4(aAlong, 0.0)).xy;
          float len = length(d);
          d = len > 0.00001 ? d / len : vec2(1.0, 0.0);
          view.xy += vec2(-d.y, d.x) * aEdge.x * aEdge.y;
          gl_Position = projectionMatrix * view;
          vec4 near = projectionMatrix * vec4(view.xy, view.z + 0.18, 1.0);
          gl_Position.z = near.z / near.w * gl_Position.w;
          vCol = aCol;
          vCore = aCore;
          vEdge = vec3(aEdge.x, aEdge.z, aEdge.w);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vCol;
        varying vec3 vCore;
        varying vec3 vEdge;
        void main() {
          float off = abs(vEdge.x);
          float a = vEdge.y * (1.0 - smoothstep(0.9, 1.0, off));
          if (a <= 0.004) discard;
          vec3 c = vCol.rgb * vEdge.z;
          c = mix(c, vCore, (1.0 - smoothstep(0.1, 0.36, off)) * step(0.0, vCore.r));
          c = mix(c, vec3(0.04, 0.028, 0.02) + vCol.rgb * 0.06, smoothstep(0.7, 0.84, off));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * vCol.a);
        }`,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.userData.noAO = true;
    this.mesh.visible = false;
  }

  add(now: number, r: Ribbon): void {
    this.live[this.next] = { r, from: now + (r.delay ?? 0) };
    this.next = (this.next + 1) % this.live.length;
    this.mesh.visible = true;
  }

  cancelPending(now: number): void {
    this.live.forEach((l, i) => {
      if (l && l.from > now) this.live[i] = null;
    });
  }

  step(now: number): boolean {
    if (!this.mesh.visible) return false;
    let busy = false;
    const { position, aAlong, aCol, aCore, aEdge } = this.attrs;
    this.live.forEach((l, slot) => {
      const base = slot * POINTS * 2;
      if (l && now >= l.from + l.r.life) this.live[slot] = l = null;
      if (l) busy = true;
      if (!l || now < l.from) {
        for (let i = 0; i < POINTS * 2; i++) aEdge.setXYZW(base + i, 0, 0, 0, 0);
        return;
      }
      const { r } = l;
      const t = r.frozen ?? now - l.from;
      this.row.forEach((p, i) => r.shape(t, i / (POINTS - 1), p));
      for (let i = 0; i < POINTS; i++) {
        const p = this.row[i];
        const a = this.row[Math.max(0, i - 1)];
        const b = this.row[Math.min(POINTS - 1, i + 1)];
        for (const side of [0, 1]) {
          const j = base + i * 2 + side;
          position.setXYZ(j, p.x, p.y, p.z);
          aAlong.setXYZ(j, b.x - a.x, b.y - a.y, b.z - a.z);
          aCol.setXYZW(j, r.color.r, r.color.g, r.color.b, r.cover ?? 1);
          if (r.core) aCore.setXYZ(j, r.core.r, r.core.g, r.core.b);
          else aCore.setXYZ(j, -1, -1, -1);
          aEdge.setXYZW(j, side * 2 - 1, p.w, p.a, p.lit);
        }
      }
    });
    for (const a of Object.values(this.attrs)) a.needsUpdate = true;
    this.mesh.visible = busy;
    return busy;
  }

  clear(): void {
    this.live.fill(null);
    this.mesh.visible = false;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

// ------------------------------------------------------------------- clods
const FALL = 9;

/** Lumps of soil and turf: real solids, lit by the garden's own sun, that bounce and roll to rest. */
export class Clods {
  readonly mesh: THREE.InstancedMesh;
  private readonly clods: { from: number; life: number; p: THREE.Vector3; v: THREE.Vector3; turn: THREE.Euler; spin: number; size: number; floor: number }[];
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();

  constructor(room: number, shadow: boolean) {
    const geometry = new THREE.DodecahedronGeometry(1, 0);
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), room);
    this.mesh.castShadow = shadow;
    // Too small and quick for contact shade to be worth drawing them once more.
    this.mesh.userData.noAO = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // Give the mesh its colours before the first frame that needs them: adding them later rebuilds the shader.
    this.mesh.setColorAt(0, new THREE.Color());
    this.clods = Array.from({ length: room }, () => ({ from: 0, life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), turn: new THREE.Euler(), spin: 0, size: 0, floor: 0 }));
  }

  add(now: number, c: { at: readonly [number, number, number]; v: readonly [number, number, number]; size: number; color: THREE.Color; life: number; delay?: number; spin?: number; floor?: number }): void {
    const i = this.next;
    this.next = (this.next + 1) % this.clods.length;
    const k = this.clods[i];
    Object.assign(k, { from: now + (c.delay ?? 0), life: c.life, spin: c.spin ?? 6, size: c.size, floor: c.floor ?? 0 });
    k.p.set(...c.at);
    k.v.set(...c.v);
    k.turn.set(i * 1.7, i * 2.3, 0);
    this.mesh.setColorAt(i, c.color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
  }

  cancelPending(now: number): void {
    for (const k of this.clods) if (k.from > now) k.life = 0;
  }

  step(now: number, dt: number): boolean {
    if (!this.mesh.visible) return false;
    let busy = false;
    this.clods.forEach((k, i) => {
      const age = now - k.from;
      let show = 0;
      if (age < k.life) {
        busy = true;
        if (age >= 0) {
          k.v.y -= FALL * dt;
          k.p.addScaledVector(k.v, dt);
          const rest = k.floor + k.size * 0.5;
          if (k.p.y < rest && k.v.y < 0) {
            k.p.y = rest;
            k.v.set(k.v.x * 0.45, k.v.y * -0.3, k.v.z * 0.45);
            k.spin *= 0.4;
          }
          k.turn.x += k.spin * dt;
          k.turn.z += k.spin * 0.7 * dt;
          // Shrinks away at the end instead of blinking out.
          show = k.size * Math.min(1, (1 - age / k.life) * 4);
        }
      }
      this.mesh.setMatrixAt(i, this.m.compose(k.p, this.q.setFromEuler(k.turn), this.s.set(show, show * 0.75, show * 0.9)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = busy;
    return busy;
  }

  clear(): void {
    for (const k of this.clods) k.life = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
