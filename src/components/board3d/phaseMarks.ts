// Register badges for phase-timed pieces on the 3D boards (#16450, #16452,
// #16453), shared by the classic scene and the hex scene. The tabletop prints
// "2·4" on a pusher; here every trap door, pusher, crusher and flamer carries
// a small camera-facing badge with its registers (always shown). When the
// register now playing is one of them, the piece is ARMED: a gold ring lights
// on the floor and the badge turns gold — the STATIC TWIN, kept under reduced
// motion — and, motion allowed, ring and badge quiver for half a second as
// the register starts, which is before the board elements act.

import * as THREE from 'three';
import { isArmed, registersBadge } from '../board/phaseTimed';

/** A piece at its cell centre in world units (y is up; the board is y = 0). */
export interface PhaseMarkPiece {
  x: number;
  z: number;
  registers: number[];
}

export interface PhaseMarks {
  group: THREE.Group;
  /** The register playing (1-5) or null; returns true when the look changed. */
  setRegister(register: number | null, still: boolean): boolean;
  /** Advance the quiver; true while it still needs frames. */
  step(dt: number): boolean;
  dispose(): void;
}

const BADGE_HEIGHT = 0.3;
const BADGE_Y = 0.5;
const QUIVER_SECONDS = 0.5;
const GOLD = '#ffd24a';

function badgeTexture(label: string, armed: boolean): { texture: THREE.CanvasTexture; aspect: number } {
  const h = 64;
  const w = Math.max(h, 28 + label.length * 28);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = armed ? GOLD : 'rgba(14, 18, 30, 0.85)';
    ctx.strokeStyle = armed ? '#fff6d0' : 'rgba(255, 210, 74, 0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(2, 2, w - 4, h - 4, (h - 4) / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = armed ? '#1a1406' : '#fff';
    ctx.font = `800 ${h * 0.58}px 'Segoe UI', system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h * 0.54);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: w / h };
}

interface Slot {
  piece: PhaseMarkPiece;
  badge: THREE.Sprite;
  ring: THREE.Mesh;
  label: string;
  armed: boolean;
}

export function createPhaseMarks(pieces: PhaseMarkPiece[], ringRadius = 0.42): PhaseMarks {
  const group = new THREE.Group();
  group.name = 'phase-marks';
  const textures = new Map<string, { texture: THREE.CanvasTexture; aspect: number }>();
  const tex = (label: string, armed: boolean) => {
    const key = `${armed ? 'A' : 'n'}${label}`;
    let t = textures.get(key);
    if (!t) {
      t = badgeTexture(label, armed);
      textures.set(key, t);
    }
    return t;
  };
  const ringGeo = new THREE.RingGeometry(ringRadius * 0.82, ringRadius, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: GOLD,
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
    depthWrite: false,
  });

  // Pieces sharing a cell (a pusher and a flamer) stack their badges upward.
  const perCell = new Map<string, number>();
  const slots: Slot[] = pieces.map((piece) => {
    const cellKey = `${piece.x.toFixed(2)},${piece.z.toFixed(2)}`;
    const nth = perCell.get(cellKey) ?? 0;
    perCell.set(cellKey, nth + 1);
    const label = registersBadge(piece.registers);
    const t = tex(label, false);
    // depthTest off: the static twin must never vanish inside a crusher's head.
    const badge = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: t.texture, depthWrite: false, depthTest: false, toneMapped: false }),
    );
    badge.scale.set(BADGE_HEIGHT * t.aspect, BADGE_HEIGHT, 1);
    badge.position.set(piece.x, BADGE_Y + nth * BADGE_HEIGHT * 1.35, piece.z);
    badge.renderOrder = 9;
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(piece.x, 0.07, piece.z);
    ring.renderOrder = 8;
    ring.visible = false;
    group.add(badge, ring);
    return { piece, badge, ring, label, armed: false };
  });

  let quiver = 0;
  let clock = 0;

  function place(s: Slot, dx: number): void {
    s.badge.position.x = s.piece.x + dx;
    s.ring.position.x = s.piece.x + dx;
  }

  return {
    group,
    setRegister(register, still) {
      let changed = false;
      let newlyArmed = false;
      for (const s of slots) {
        const armed = isArmed(s.piece.registers, register);
        if (armed === s.armed) continue;
        changed = true;
        newlyArmed ||= armed;
        s.armed = armed;
        s.ring.visible = armed;
        const t = tex(s.label, armed);
        s.badge.material.map = t.texture;
        s.badge.material.needsUpdate = true;
        s.badge.scale.set(BADGE_HEIGHT * t.aspect * (armed ? 1.25 : 1), BADGE_HEIGHT * (armed ? 1.25 : 1), 1);
      }
      if (newlyArmed && !still) quiver = QUIVER_SECONDS;
      if (still || !newlyArmed) for (const s of slots) place(s, 0);
      return changed;
    },
    step(dt) {
      if (quiver <= 0) return false;
      quiver = Math.max(0, quiver - dt);
      clock += dt;
      const amp = 0.035 * (quiver / QUIVER_SECONDS);
      const dx = quiver > 0 ? Math.sin(clock * 70) * amp : 0;
      for (const s of slots) place(s, s.armed ? dx : 0);
      return quiver > 0;
    },
    dispose() {
      for (const s of slots) s.badge.material.dispose();
      for (const t of textures.values()) t.texture.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    },
  };
}
