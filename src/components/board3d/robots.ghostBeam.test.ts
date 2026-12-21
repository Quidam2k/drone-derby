// #8390: a preview ghost has a headlight wedge, dimmer than a live robot's.
// The wedge needs a canvas for its gradient, which node lacks, so a stub
// canvas stands in before the (cached) texture is first built.

import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';

import { RobotRig } from './robots';

function beamOf(rig: RobotRig): THREE.Mesh | undefined {
  return rig.object.children.find(
    (c): c is THREE.Mesh => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).geometry instanceof THREE.PlaneGeometry,
  );
}

function chassis(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.6), new THREE.MeshStandardMaterial()));
  return g;
}

describe('ghost headlight (3D)', () => {
  beforeAll(() => {
    const gradient = { addColorStop: () => undefined };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k in t ? t[k as string] : k === 'createLinearGradient' ? () => gradient : () => undefined),
      set: (t, k, v) => ((t[k as string] = v), true),
    });
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
    };
  });

  it('a ghost has a beam, fainter than a live robot beam', () => {
    const live = beamOf(new RobotRig(chassis(), 0, false));
    const ghost = beamOf(new RobotRig(chassis(), 0, true));
    expect(live).toBeDefined();
    expect(ghost).toBeDefined();
    const opacity = (m: THREE.Mesh) => (m.material as THREE.MeshBasicMaterial).opacity;
    expect(opacity(live!)).toBe(1);
    expect(opacity(ghost!)).toBeGreaterThan(0);
    expect(opacity(ghost!)).toBeLessThan(opacity(live!));
  });

  it('a live robot hides its beam while a ghost covers it, and gets it back (#8403)', () => {
    const rig = new RobotRig(chassis(), 0, false);
    const beam = beamOf(rig)!;
    expect(beam.visible).toBe(true);
    rig.setBeamCovered(true);
    expect(beam.visible).toBe(false);
    rig.setPoweredDown(true);
    rig.setBeamCovered(false);
    expect(beam.visible).toBe(false); // still powered down
    rig.setPoweredDown(false);
    expect(beam.visible).toBe(true);
  });
});
