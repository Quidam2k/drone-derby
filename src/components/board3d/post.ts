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
// Order: scene (multisampled, HDR) -> bloom -> tone map + colour space -> grade.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** Scene-linear luminance a pixel must beat to glow: over a white robot in full key light. */
const BLOOM_THRESHOLD = 1.6;
const BLOOM_STRENGTH = 0.34;
const BLOOM_RADIUS = 0.3;

/**
 * The grade, in display space: a little contrast and saturation, cool shadows
 * against warm highlights, and a vignette that sinks the hall, not the board.
 */
const GradeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.1);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.6);
      c *= mix(vec3(0.94, 0.99, 1.08), vec3(1.05, 1.0, 0.95), smoothstep(0.1, 0.75, l));
      vec2 d = (vUv - 0.5) * vec2(1.0, 0.85);
      c *= 1.0 - 0.55 * smoothstep(0.36, 0.78, length(d));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), src.a);
    }`,
};

export interface Post {
  render(): void;
  setSize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

export function createPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
): Post {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const passes = [
    new RenderPass(scene, camera),
    new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD),
    new OutputPass(),
    new ShaderPass(GradeShader),
  ];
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
