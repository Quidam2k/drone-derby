// Pure board validation — the essentials: a board is playable iff `errors`
// is empty. The hex editor (H5) will grow this; the rule stays the same.

import type { Hex, HexBoardDef, HexTileDef } from './types';
import { NO_FLAG_KINDS, inBounds, tileAt } from './board';
import { parseKey, hexKey } from './hex';

export const MIN_SPAWNS = 2;
export const MAX_SPAWNS = 6;

export interface BoardValidation {
  errors: string[];
  warnings: string[];
}

const PORTAL_COLORS = new Set(['red', 'blue', 'green', 'purple', 'orange', 'yellow']);

function isFacing(f: unknown): boolean {
  return Number.isInteger(f) && (f as number) >= 0 && (f as number) <= 5;
}

/** Register schedules (pushers, trap-doors, crushers, flamers): non-empty, 1–5. */
function badRegisters(regs: unknown): boolean {
  return (
    !Array.isArray(regs) ||
    regs.length === 0 ||
    regs.some((r) => !Number.isInteger(r) || r < 1 || r > 5)
  );
}

function badTurns(turns: unknown): boolean {
  return turns !== undefined && turns !== 1 && turns !== 2;
}

function tileError(t: HexTileDef, key: string): string | null {
  const at = `tile (${key})`;
  if (!t || typeof t !== 'object') return `${at} is not a valid tile`;
  switch (t.kind) {
    case 'floor':
    case 'pit':
    case 'radiation':
    case 'waste':
    case 'teleporter':
    case 'repulsor':
    case 'oil':
    case 'wrench':
      return null;
    case 'trapdoor':
      return badRegisters(t.registers) ? `${at}: trap-door needs registers from 1–5` : null;
    case 'portal':
      return PORTAL_COLORS.has(t.color) ? null : `${at}: portal needs a color`;
    case 'conveyor':
      return isFacing(t.dir) && typeof t.express === 'boolean'
        ? null
        : `${at}: belt needs a facing 0–5 and an express flag`;
    case 'water':
      return t.current === undefined || isFacing(t.current)
        ? null
        : `${at}: water current must be a facing 0–5`;
    case 'gear':
    case 'whirlpool':
      return typeof t.cw === 'boolean' && !badTurns(t.turns)
        ? null
        : `${at}: ${t.kind} needs a spin (cw true/false) and turns 1 or 2`;
    case 'checkpoint':
    case 'spawn':
      return Number.isInteger(t.n) ? null : `${at}: ${t.kind} needs an integer number`;
    default:
      return `${at} is not a valid tile`;
  }
}

/** Numbered 1..n, unique and contiguous. */
function numberingErrors(label: string, numbers: number[]): string[] {
  const errors: string[] = [];
  const seen = new Set<number>();
  for (const n of numbers) {
    if (seen.has(n)) errors.push(`duplicate ${label} number ${n}`);
    seen.add(n);
  }
  for (let n = 1; n <= numbers.length; n++) {
    if (!seen.has(n)) errors.push(`missing ${label} number ${n} (must run 1..${numbers.length})`);
  }
  return errors;
}

export function validateBoard(board: HexBoardDef): BoardValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const keys = Object.keys(board.cells ?? {});
  if (keys.length === 0) return { errors: ['board has no cells'], warnings };

  const spawns: number[] = [];
  const flags: number[] = [];
  const portals = new Map<string, number>();
  for (const key of keys) {
    const pos = parseKey(key);
    if (!Number.isInteger(pos.q) || !Number.isInteger(pos.r) || hexKey(pos) !== key) {
      errors.push(`cell key "${key}" is not "q,r"`);
      continue;
    }
    const t = board.cells[key];
    const err = tileError(t, key);
    if (err) {
      errors.push(err);
      continue;
    }
    if (t.kind === 'spawn') spawns.push(t.n);
    if (t.kind === 'checkpoint') flags.push(t.n);
    if (t.kind === 'portal') portals.set(t.color, (portals.get(t.color) ?? 0) + 1);
  }

  const onBoard = (label: string, pos: Hex | undefined): boolean => {
    if (pos && inBounds(board, pos)) return true;
    errors.push(`${label} is off the board`);
    return false;
  };

  for (const w of board.walls ?? []) {
    if (!onBoard(`wall (${w.q},${w.r})`, w)) continue;
    if (!isFacing(w.side)) errors.push(`wall (${w.q},${w.r}): side must be 0–5`);
    if (w.oneWay !== undefined && w.oneWay !== 'in' && w.oneWay !== 'out') {
      errors.push(`wall (${w.q},${w.r}): oneWay must be "in" or "out"`);
    }
  }
  for (const l of board.lasers ?? []) {
    if (!onBoard('laser', l.pos)) continue;
    if (!isFacing(l.facing)) errors.push('laser: facing must be 0–5');
    if (!Number.isInteger(l.strength) || l.strength < 1) errors.push('laser: strength must be ≥ 1');
  }
  for (const p of board.pushers ?? []) {
    if (!onBoard('pusher', p.pos)) continue;
    if (!isFacing(p.facing)) errors.push('pusher: facing must be 0–5');
    if (badRegisters(p.registers)) errors.push('pusher: needs registers from 1–5');
  }
  for (const c of board.crushers ?? []) {
    if (onBoard('crusher', c.pos) && badRegisters(c.registers)) {
      errors.push('crusher: needs registers from 1–5');
    }
  }
  for (const f of board.flamers ?? []) {
    if (onBoard('flamer', f.pos) && badRegisters(f.registers)) {
      errors.push('flamer: needs registers from 1–5');
    }
  }
  for (const f of board.flags ?? []) {
    if (!onBoard('flag', f.pos)) continue;
    const kind = tileAt(board, f.pos)!.kind;
    if (NO_FLAG_KINDS.has(kind) || kind === 'checkpoint') {
      errors.push(`flag ${f.n} can't stand on a ${kind}`);
    }
    flags.push(f.n);
  }

  if (spawns.length < MIN_SPAWNS) errors.push(`needs at least ${MIN_SPAWNS} spawns`);
  if (spawns.length > MAX_SPAWNS) errors.push(`at most ${MAX_SPAWNS} spawns`);
  errors.push(...numberingErrors('spawn', spawns));
  if (flags.length === 0) errors.push('needs at least one flag');
  errors.push(...numberingErrors('flag', flags));
  for (const [color, count] of portals) {
    if (count !== 2) errors.push(`${color} portals must come in a pair (found ${count})`);
  }

  return { errors, warnings };
}
