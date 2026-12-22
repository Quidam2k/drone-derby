// The last hour of sun over the garden (#8436): one low golden sun from the
// upper left and a little behind the course, a cool sky filling the shade, leaf
// shadow drifting over the grass, and gold air thickening behind the board.
//
// `bless` teaches every standard material in a tree the same air: dappled sun,
// a garden that dims away from the course, and haze toward the far end. It is a
// few lines added to three's own shader, so it costs no draw call and works on
// instanced, wind-blown and animated things alike.

import * as THREE from 'three';
import type { BoardBounds } from './hexLayout';

/** Toward the sun. Low enough for long shadows, high enough that pits stay readable. */
export const SUN_DIR = new THREE.Vector3(-0.78, 0.6, -0.36).normalize();
export const SUN_COLOR = new THREE.Color('#ffc181');
/** Linear, HDR: what the air glows with behind the course. */
export const HAZE_COLOR = new THREE.Color('#e8b06a');
export const SKY_TOP = new THREE.Color('#4f7fb0');
export const SKY_LOW = new THREE.Color('#ffd9a0');

const SUN_INTENSITY = 7.8;
/** The shade: a cool sky above, green bounce below. */
const FILL = { sky: 0x9db4ea, ground: 0x5f5a3a, intensity: 1.75 } as const;
const ENV_INTENSITY = 0.7;

export interface Daylight {
  /** Point the sun, its shadow and the air at a course. */
  aim(bounds: BoardBounds): void;
  /** Give every standard material under `root` the garden's air. Cheap to repeat. */
  bless(root: THREE.Object3D): void;
  /** Drift the leaf shadow; `eye` is the camera the frame is drawn with. */
  tick(dt: number, eye: THREE.Camera): void;
  readonly sun: THREE.DirectionalLight;
  dispose(): void;
}

function skyMaterial(uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSkyTop, uSkyLow, uSunDir, uSunColor;
      varying vec3 vDir;
      vec3 daySky(vec3 d) {
        float up = clamp(d.y, 0.0, 1.0);
        vec3 c = mix(uSkyLow, uSkyTop, pow(up + 1e-4, 0.55));
        float s = max(dot(d, uSunDir), 0.0);
        c += uSunColor * (0.55 * pow(s + 1e-4, 6.0) + 1.4 * pow(s + 1e-4, 60.0));
        // Below the horizon: the garden, seen as a green blur.
        vec3 g = mix(vec3(0.16, 0.15, 0.05), vec3(0.05, 0.07, 0.025), clamp(-d.y * 2.0, 0.0, 1.0));
        return mix(g, c, smoothstep(-0.06, 0.05, d.y));
      }
      void main() {
        gl_FragColor = vec4(daySky(normalize(vDir)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const AIR_PARS = /* glsl */ `
  uniform mat4 uDayEye;
  uniform vec4 uDayBox;
  uniform vec3 uDaySun;
  uniform vec3 uDayHaze;
  uniform float uDayTime;
  float dayHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float dayNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(dayHash(i), dayHash(i + vec2(1.0, 0.0)), f.x),
               mix(dayHash(i + vec2(0.0, 1.0)), dayHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  /** Tiles outside the course, 0 anywhere on it. */
  float dayOutside(vec3 p) {
    return length(max(abs(p.xz - uDayBox.xy) - uDayBox.zw, vec2(0.0)));
  }
  /** How much sun gets through the leaves overhead: the course sits in a clearing. */
  float dayDapple(vec3 p) {
    vec2 q = p.xz + uDaySun.xz / uDaySun.y * (5.0 - p.y);
    q += vec2(sin(uDayTime * 0.31), cos(uDayTime * 0.27)) * 0.07;
    float n = dayNoise(q * 0.62) * 0.6 + dayNoise(q * 1.7 + uDayTime * 0.03) * 0.28 + dayNoise(q * 4.3) * 0.12;
    float open = smoothstep(0.4, 0.58, n);
    float depth = mix(0.45, 0.85, smoothstep(0.0, 3.0, dayOutside(p)));
    return mix(1.0 - depth, 1.0, open);
  }`;

const SUN_CALL = 'getDirectionalLightInfo( directionalLight, directLight );';

export function createDaylight(renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadow: { size: number; radius: number }): Daylight {
  const sky = {
    uSkyTop: { value: SKY_TOP },
    uSkyLow: { value: SKY_LOW },
    uSunDir: { value: SUN_DIR },
    uSunColor: { value: SUN_COLOR },
  };
  const domeGeom = new THREE.SphereGeometry(1, 32, 20);
  const domeMat = skyMaterial(sky);

  // Reflections and soft fill come from this sky, not from a grey studio.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envDome = new THREE.Mesh(domeGeom, domeMat);
  envDome.scale.setScalar(20);
  envScene.add(envDome);
  const envRT = pmrem.fromScene(envScene, 0.02);
  pmrem.dispose();
  scene.environment = envRT.texture;
  scene.environmentIntensity = ENV_INTENSITY;

  const dome = new THREE.Mesh(domeGeom, domeMat);
  dome.scale.setScalar(120);
  dome.renderOrder = -10;
  dome.frustumCulled = false;

  const fill = new THREE.HemisphereLight(FILL.sky, FILL.ground, FILL.intensity);
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  sun.shadow.mapSize.set(shadow.size, shadow.size);
  sun.shadow.radius = shadow.radius;
  sun.shadow.bias = -0.0012;
  sun.shadow.normalBias = 0.025;
  scene.add(dome, fill, sun, sun.target);

  const air = {
    uDayEye: { value: new THREE.Matrix4() },
    uDayBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uDaySun: { value: SUN_DIR },
    uDayHaze: { value: HAZE_COLOR },
    uDayTime: { value: 0 },
  };
  const blessed = new WeakSet<THREE.Material>();

  function teach(mat: THREE.MeshStandardMaterial): void {
    if (blessed.has(mat)) return;
    blessed.add(mat);
    // Wind and cloth already hook this material: run theirs first, then ours.
    const before = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.onBeforeCompile = (shader, r) => {
      before.call(mat, shader, r);
      Object.assign(shader.uniforms, air);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${AIR_PARS}`)
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  vec3 dayWorld = (uDayEye * vec4(-vViewPosition, 1.0)).xyz;')
        .replace(
          '#include <lights_fragment_begin>',
          THREE.ShaderChunk.lights_fragment_begin.replace(SUN_CALL, `${SUN_CALL}\n    directLight.color *= dayDapple(dayWorld);`),
        )
        .replace(
          '#include <opaque_fragment>',
          `float dayOut = dayOutside(dayWorld);
          float dayFar = smoothstep(0.0, 15.0, uDayBox.y - uDayBox.w - dayWorld.z);
          // The surround sits back: darker, cooler and greyer than the course.
          float dayBack = smoothstep(0.3, 2.6, dayOut) * (1.0 - dayFar);
          vec3 dayDim = mix(vec3(dot(outgoingLight, vec3(0.3, 0.6, 0.1))), outgoingLight, 0.72) * vec3(0.46, 0.5, 0.55);
          outgoingLight = mix(outgoingLight, dayDim, dayBack);
          outgoingLight = mix(outgoingLight, uDayHaze * 0.75, dayFar * 0.72);
          #include <opaque_fragment>`,
        );
    };
    mat.customProgramCacheKey = () => `${key}|day`;
    mat.needsUpdate = true;
  }

  return {
    sun,
    aim(b) {
      const { x, z } = b.centre;
      const span = Math.max(b.width, b.depth);
      sun.target.position.set(x, 0, z);
      sun.position.set(x, 0, z).addScaledVector(SUN_DIR, span * 2);
      const cam = sun.shadow.camera;
      const half = span * 0.78;
      Object.assign(cam, { left: -half, right: half, top: half * 0.8, bottom: -half * 0.8, near: 0.5, far: span * 3.4 });
      cam.updateProjectionMatrix();
      air.uDayBox.value.set(x, z, b.width / 2, b.depth / 2);
      dome.position.set(x, 0, z);
    },
    bless(root) {
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
          if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) teach(mat as THREE.MeshStandardMaterial);
        }
      });
    },
    tick(dt, eye) {
      air.uDayTime.value += dt;
      air.uDayEye.value.copy(eye.matrixWorld);
    },
    dispose() {
      domeGeom.dispose();
      domeMat.dispose();
      envRT.dispose();
      sun.dispose();
    },
  };
}
