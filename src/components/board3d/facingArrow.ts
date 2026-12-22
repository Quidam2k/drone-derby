// Which way a racer faces, readable from the sofa (#8435, asg 19192): a solid
// arrowhead lying on the floor just ahead of it, in its player's colour with a
// dark edge. Both games add one to a rig's object, so it turns with the racer.
//
// Solid with a notched tail, because the belts' arrows are open chevrons.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ArrowSize {
  /** Where the tail corners and the tip are, ahead of the racer's centre. */
  from: number;
  to: number;
  halfWidth: number;
  /** Width of the dark edge, outside all of that. */
  edge: number;
  /** Height over the floor: above every flat piece it may lie on. */
  y: number;
}

/** In tiles. Longer than it is wide, so that no tail corner can pass for the tip from any side. */
export const ARROW: ArrowSize = { from: 0.44, to: 0.92, halfWidth: 0.21, edge: 0.04, y: 0.13 };
const EDGE_COLOR = 0x07090e;
/**
 * How much of it shows through whatever stands in front: nearly all for a racer
 * facing away from the camera, which stands on its own arrow, and hardly any
 * for one facing another way, where the thing in front is somebody else.
 */
const HIDDEN_OPACITY = { away: 0.92, other: 0.12 };
/** Paler than the racer, so that one still stands out against its own back. */
const PALER = 0.08;

/** The outline, tip first, as [right, ahead]; `grow` moves every side outward by that much. */
export function arrowOutline({ from, to, halfWidth }: ArrowSize, grow = 0): [number, number][] {
  const notch = from + (to - from) * 0.24;
  const p: [number, number][] = [[0, to], [halfWidth, from], [0, notch], [-halfWidth, from]];
  if (!grow) return p;
  // Each corner goes to where its two sides cross once both have moved.
  return p.map(([x, y], i) => {
    const side = (a: [number, number], b: [number, number]) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(a[1] - b[1]) / len, (b[0] - a[0]) / len]; // outward: the outline runs clockwise
    };
    const n = side(p[(i + 3) % 4], p[i]);
    const m = side(p[i], p[(i + 1) % 4]);
    const k = grow / (1 + n[0] * m[0] + n[1] * m[1]);
    return [x + (n[0] + m[0]) * k, y + (n[1] + m[1]) * k];
  });
}

function flat(points: [number, number][], y: number, color: THREE.Color): THREE.BufferGeometry {
  // A shape lies in XY; laid down, its +Y becomes -Z, the racer's front.
  const g = new THREE.ShapeGeometry(new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b))));
  g.rotateX(-Math.PI / 2).translate(0, y, 0);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => color.toArray()).flat(), 3));
  return g;
}

/**
 * Two draws: the arrow, and a fainter one for the part something is standing in
 * front of. `behind` makes that one paler, to stand out on the racer's own back.
 */
export function facingArrow(color: THREE.ColorRepresentation, size: ArrowSize = ARROW, behind = PALER): THREE.Group {
  const edge = flat(arrowOutline(size, size.edge), size.y, new THREE.Color(EDGE_COLOR));
  const arrow = (paler: number) => {
    const fill = flat(arrowOutline(size), size.y + 0.002, new THREE.Color(color).lerp(new THREE.Color(0xffffff), paler));
    const whole = mergeGeometries([edge, fill])!;
    fill.dispose();
    return whole;
  };
  const group = new THREE.Group();
  group.name = 'facing-arrow';
  for (const hidden of [false, true]) {
    const mesh = new THREE.Mesh(
      arrow(hidden ? behind : PALER),
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        // See-through things write no depth, so it casts no contact shade.
        transparent: true,
        depthWrite: false,
        opacity: 1,
        toneMapped: false, // or yellow turns tan
        depthFunc: hidden ? THREE.GreaterDepth : THREE.LessEqualDepth,
      }),
    );
    mesh.renderOrder = 3;
    if (hidden) {
      mesh.onBeforeRender = (_r, _s, camera) => {
        const m = mesh.matrixWorld.elements;
        const [dx, dz] = [m[12] - camera.matrixWorld.elements[12], m[14] - camera.matrixWorld.elements[14]];
        // -Z is ahead: 1 when it faces straight away from the camera.
        const away = -(m[8] * dx + m[10] * dz) / (Math.hypot(m[8], m[10]) * Math.hypot(dx, dz) || 1);
        const { away: most, other: least } = HIDDEN_OPACITY;
        mesh.material.opacity = least + (most - least) * THREE.MathUtils.smoothstep(away, 0.35, 0.8);
      };
    }
    group.add(mesh);
  }
  edge.dispose();
  return group;
}
