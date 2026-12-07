// Phase-timed board pieces (#16450, #16452): trap doors, pushers, crushers and
// flamers act only on the registers printed on them. The tabletop prints the
// numbers; this module is the one place both games and every renderer get
// (a) the list of such pieces, (b) the exact tooltip line naming their
// registers, and (c) which register is playing right now, so a piece due to
// fire can show its warning. Pure — no React, no three — and it reads only
// static board data plus the EventLog, never engine internals.

import { phaseText, registersBadge, registersPhrase } from '../help/pieces';

export { phaseText, registersBadge, registersPhrase };

import type { PhaseKind } from '../help/pieces';

export type { PhaseKind };

/** A phase-timed piece at a board cell. `at` is the game's own coordinate. */
export interface PhasePiece<P> {
  kind: PhaseKind;
  at: P;
  registers: number[];
  /** Pushers only: the way it shoves (the game's own facing type). */
  facing?: string | number;
}

interface PhaseBoardParts<P> {
  pushers?: { pos: P; registers: number[]; facing: string | number }[];
  crushers?: { pos: P; registers: number[] }[];
  flamers?: { pos: P; registers: number[] }[];
}

function overlays<P>(board: PhaseBoardParts<P>): PhasePiece<P>[] {
  const out: PhasePiece<P>[] = [];
  for (const p of board.pushers ?? []) out.push({ kind: 'pusher', at: p.pos, registers: p.registers, facing: p.facing });
  for (const c of board.crushers ?? []) out.push({ kind: 'crusher', at: c.pos, registers: c.registers });
  for (const f of board.flamers ?? []) out.push({ kind: 'flamer', at: f.pos, registers: f.registers });
  return out;
}

type TileLike = { kind: string; registers?: number[] };

/** Every phase-timed piece on a square-grid (Drone Derby) board. */
export function classicPhasePieces(
  board: PhaseBoardParts<{ x: number; y: number }> & { tiles: TileLike[][] },
): PhasePiece<{ x: number; y: number }>[] {
  const out: PhasePiece<{ x: number; y: number }>[] = [];
  board.tiles.forEach((row, y) =>
    row.forEach((t, x) => {
      if (t.kind === 'trapdoor' && t.registers) out.push({ kind: 'trapdoor', at: { x, y }, registers: t.registers });
    }),
  );
  return out.concat(overlays(board));
}

/** Every phase-timed piece on a hex (Hedgerow Hustle) board. */
export function hexPhasePieces(
  board: PhaseBoardParts<{ q: number; r: number }> & { cells: Record<string, TileLike> },
): PhasePiece<{ q: number; r: number }>[] {
  const out: PhasePiece<{ q: number; r: number }>[] = [];
  for (const [key, t] of Object.entries(board.cells)) {
    if (t.kind !== 'trapdoor' || !t.registers) continue;
    const [q, r] = key.split(',').map(Number);
    out.push({ kind: 'trapdoor', at: { q, r }, registers: t.registers });
  }
  return out.concat(overlays(board));
}

type RegisterMark = { type: string; register?: number };

/**
 * The register playing at `cursor` (index of the event being shown; -1 or
 * before the first register-started = none). Reads only the
 * `register-started` markers, which both games' EventLogs carry.
 */
export function registerAt(events: readonly RegisterMark[], cursor: number): number | null {
  for (let i = Math.min(cursor, events.length - 1); i >= 0; i--) {
    const e = events[i];
    if (e.type === 'register-started' && typeof e.register === 'number') return e.register;
    if (e.type === 'turn-started' || e.type === 'turn-ended') return null;
  }
  return null;
}

/**
 * The register whose pieces are armed: the visual's register, except once the
 * turn has ended (the replay's end screen must not leave register 5's pieces
 * lit). Both games' reducers keep the last register after turn-ended.
 */
export function liveRegister(register: number, currentEvent?: { type: string } | null): number | null {
  return register > 0 && currentEvent?.type !== 'turn-ended' ? register : null;
}

/** Due this register: the piece lists it. Static, so reduced motion keeps it. */
export function isArmed(registers: number[], register: number | null): boolean {
  return register !== null && registers.includes(register);
}
