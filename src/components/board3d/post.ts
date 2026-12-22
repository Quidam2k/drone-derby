// The finishing pass for the TV and desktop board (#8435, glow-up 3 P2).
//
// Phase 48 tried bloom and dropped it for three reasons; each is answered here:
//   - Frame cost: only the 'high' tier loads this module (a dynamic import, so
//     a phone never downloads it either).
//   - `stats()` went blind, reading only the last full-screen quad: scene.ts
//     now resets `renderer.info` once a frame, so it sums every pass.
//   - Lamps clipped to white: the threshold is well above 1, so only colours built
//     brighter than white (./arena's LAMP, beams, blasts) glow. Lit surfaces
//     do not.
//
// Order: scene (multisampled, HDR) -> ambient occlusion -> bloom -> the caller's
// own passes -> tone map + colour space -> grade. Both games use this; the
// garden passes its own daylight numbers in PostOptions.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export interface PostOptions {
  /** Threshold is scene-linear luminance: over a white robot in full key light, so only lamps glow. */
  bloom?: { strength?: number; radius?: number; threshold?: number };
  grade?: {
    saturation?: number;
    /** 0 leaves the curve alone, 1 is a full S. */
    contrast?: number;
    /** Multipliers for the darkest and brightest tones. */
    shadowTint?: [number, number, number];
    highlightTint?: [number, number, number];
    /** How far the corners sink, 0 to 1. */
    vignette?: number;
  };
  /** Contact shade. Radius is in tiles; for `sharedDepth` see ContactPass. Off with `false`. */
  ao?: { radius?: number; intensity?: number; sharedDepth?: boolean } | false;
  /** Extra passes between bloom and the tone map. createPost owns and disposes them. */
  beforeOutput?: Pass[];
}

const BLOOM = { strength: 0.34, radius: 0.3, threshold: 1.6 };
const GRADE = {
  saturation: 1.1,
  contrast: 0.6,
  shadowTint: [0.94, 0.99, 1.08],
  highlightTint: [1.05, 1.0, 0.95],
  vignette: 0.55,
} as const;
const AO = { radius: 0.55, intensity: 1, sharedDepth: false };

/** The grade, in display space. */
const gradeShader = (g: Required<NonNullable<PostOptions['grade']>>) => ({
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: g.saturation },
    uContrast: { value: g.contrast },
    uShadow: { value: new THREE.Vector3(...g.shadowTint) },
    uHighlight: { value: new THREE.Vector3(...g.highlightTint) },
    uVignette: { value: g.vignette },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uSaturation;
    uniform float uContrast;
    uniform vec3 uShadow;
    uniform vec3 uHighlight;
    uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSaturation);
      c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
      c *= mix(uShadow, uHighlight, smoothstep(0.1, 0.75, l));
      vec2 d = (vUv - 0.5) * vec2(1.0, 0.85);
      c *= 1.0 - uVignette * smoothstep(0.36, 0.78, length(d));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), src.a);
    }`,
});

/** See-through, or marked `userData.noAO`: must not cast contact shade. */
function skipsAO(o: THREE.Object3D): boolean {
  if (o.userData.noAO) return true;
  const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (!material) return false;
  const m = Array.isArray(material) ? material[0] : material;
  return m.transparent || !m.depthWrite;
}

/**
 * three's GTAO at half size. As shipped it treats every beam, glow and puff of
 * smoke as solid and rings it with a dark halo, so those are hidden while it
 * reads the scene's shape.
 *
 * With `sharedDepth` it reads the depth the picture itself just wrote instead of
 * drawing the scene a second time, which halves the draw calls. See-through
 * things write no depth, so they still cast no shade; `noAO` can't be honoured.
 */
class ContactPass extends GTAOPass {
  private readonly hidden: THREE.Object3D[] = [];

  // Named by three: called around its depth and normal render.
  _overrideVisibility(): void {
    this.scene.traverseVisible((o) => {
      if (skipsAO(o)) this.hidden.push(o);
    });
    for (const o of this.hidden) o.visible = false;
  }

  _restoreVisibility(): void {
    for (const o of this.hidden) o.visible = true;
    this.hidden.length = 0;
  }

  sharedDepth = false;

  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget, dt: number, mask: boolean): void {
    const depth = read.depthTexture;
    if (this.sharedDepth && depth && this.depthTexture !== depth) {
      const first = this.gtaoMaterial.defines.NORMAL_VECTOR_TYPE !== 0;
      this.setGBuffer(depth, undefined);
      if (first) this.gtaoMaterial.needsUpdate = this.pdMaterial.needsUpdate = true;
    }
    super.render(renderer, write, read, dt, mask);
  }

  setSize(width: number, height: number): void {
    super.setSize(Math.max(1, Math.ceil(width / 2)), Math.max(1, Math.ceil(height / 2)));
  }
}

export interface Post {
  render(): void;
  setSize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

export function createPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  options: PostOptions = {},
): Post {
  const bloom = { ...BLOOM, ...options.bloom };
  const grade = { ...GRADE, ...options.grade } as Required<NonNullable<PostOptions['grade']>>;
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
    depthTexture: new THREE.DepthTexture(1, 1),
  });
  const composer = new EffectComposer(renderer, target);
  const passes: Pass[] = [new RenderPass(scene, camera)];
  if (options.ao !== false) {
    const { radius, intensity, sharedDepth } = { ...AO, ...options.ao };
    const ao = new ContactPass(scene, camera);
    ao.sharedDepth = sharedDepth;
    ao.updateGtaoMaterial({
      radius,
      distanceExponent: 1.4,
      thickness: 0.7,
      distanceFallOff: 1,
      scale: 1.25,
      samples: 12,
    });
    ao.blendIntensity = intensity;
    passes.push(ao);
  }
  passes.push(
    new UnrealBloomPass(new THREE.Vector2(1, 1), bloom.strength, bloom.radius, bloom.threshold),
    ...(options.beforeOutput ?? []),
    new OutputPass(),
    new ShaderPass(gradeShader(grade)),
  );
  for (const pass of passes) composer.addPass(pass);
  return {
    render: () => composer.render(),
    setSize(width, height, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
    },
    dispose() {
      for (const pass of passes) pass.dispose();
      composer.dispose();
    },
  };
}
