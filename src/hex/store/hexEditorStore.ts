// Hex course-editor state: the draft board and its editing frame, active tool,
// snapshot undo/redo, and live validation. The draft auto-saves to
// localStorage (debounced), mirroring the classic editor store.

import { create } from 'zustand';
import type { BoardValidation, Facing, Hex, HexBoardDef, HexTileDef, PortalColor } from '../engine';
import { emptySlab, hexKey, inBounds, opposite, rotate, sameHex, slabHex, step, validateBoard } from '../engine';

export type HexTileTool =
  | 'floor'
  | 'pit'
  | 'trapdoor'
  | 'radiation'
  | 'waste'
  | 'portal'
  | 'teleporter'
  | 'repulsor'
  | 'conveyor'
  | 'oil'
  | 'water'
  | 'whirlpool'
  | 'gear'
  | 'checkpoint'
  | 'spawn'
  | 'wrench';
export type HexFixtureTool = 'laser' | 'pusher' | 'crusher' | 'flamer' | 'flag';
export type HexToolId = HexTileTool | HexFixtureTool | 'wall' | 'eraseHex';

export const TILE_TOOLS: ReadonlySet<HexToolId> = new Set<HexToolId>([
  'floor', 'pit', 'trapdoor', 'radiation', 'waste', 'portal', 'teleporter', 'repulsor',
  'conveyor', 'oil', 'water', 'whirlpool', 'gear', 'checkpoint', 'spawn', 'wrench',
]);
export const FIXTURE_TOOLS: ReadonlySet<HexToolId> = new Set<HexToolId>([
  'laser', 'pusher', 'crusher', 'flamer', 'flag',
]);

export const MIN_SLAB = 6;
export const MAX_SLAB = 16;
export const HEX_DRAFT_KEY = 'hedgerow.editorDraft';
const HISTORY_CAP = 50;
const SAVE_DEBOUNCE_MS = 400;

/** The odd-q offset rectangle the editor draws: col = q, row = r + floor(q/2). Inclusive bounds. */
export interface HexFrame {
  minCol: number;
  maxCol: number;
  minRow: number;
  maxRow: number;
}

interface Snapshot {
  board: HexBoardDef;
  frame: HexFrame;
}

/** Bounding rectangle of the board's cells in offset coords; an empty board gives all zeros. */
export function frameOf(board: HexBoardDef): HexFrame {
  let frame: HexFrame | null = null;
  for (const key of Object.keys(board.cells)) {
    const [q, r] = key.split(',').map(Number);
    const col = q;
    const row = r + Math.floor(q / 2);
    frame = frame
      ? {
          minCol: Math.min(frame.minCol, col),
          maxCol: Math.max(frame.maxCol, col),
          minRow: Math.min(frame.minRow, row),
          maxRow: Math.max(frame.maxRow, row),
        }
      : { minCol: col, maxCol: col, minRow: row, maxRow: row };
  }
  return frame ?? { minCol: 0, maxCol: 0, minRow: 0, maxRow: 0 };
}

/** Every hex inside the frame with no cell, sorted by q then r. */
export function holesOf(board: HexBoardDef, frame: HexFrame): Hex[] {
  const holes: Hex[] = [];
  for (let col = frame.minCol; col <= frame.maxCol; col++) {
    for (let row = frame.minRow; row <= frame.maxRow; row++) {
      const hex = slabHex(col, row);
      if (!inBounds(board, hex)) holes.push(hex);
    }
  }
  return holes.sort((a, b) => a.q - b.q || a.r - b.r);
}

export function inFrame(frame: HexFrame, pos: Hex): boolean {
  const row = pos.r + Math.floor(pos.q / 2);
  return pos.q >= frame.minCol && pos.q <= frame.maxCol && row >= frame.minRow && row <= frame.maxRow;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function freshBoard(): HexBoardDef {
  return emptySlab('Untitled Course', 12, 10);
}

function clampSlab(n: number): number {
  return Math.max(MIN_SLAB, Math.min(MAX_SLAB, Math.round(n)));
}

/** Lowest positive number not used by the board's spawn tiles, or its checkpoint tiles and flag overlays. */
function nextFreeNumber(board: HexBoardDef, kind: 'checkpoint' | 'spawn'): number {
  const used = new Set<number>();
  for (const t of Object.values(board.cells)) {
    if (t.kind === kind) used.add(t.n);
  }
  if (kind === 'checkpoint') for (const f of board.flags ?? []) used.add(f.n);
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

const sameList = (a: number[], b: number[]) => JSON.stringify(a) === JSON.stringify(b);

/** Remove every laser/pusher/crusher/flamer/flag overlay standing on `pos`; true if any went. */
function stripFixtures(draft: HexBoardDef, pos: Hex): boolean {
  let changed = false;
  for (const key of ['lasers', 'pushers', 'crushers', 'flamers', 'flags'] as const) {
    const list = draft[key] as { pos: Hex }[] | undefined;
    if (!list) continue;
    const kept = list.filter((d) => !sameHex(d.pos, pos));
    if (kept.length !== list.length) {
      (draft[key] as { pos: Hex }[]) = kept;
      changed = true;
    }
  }
  return changed;
}

/** Index of a wall on the edge (pos, side) in either cell's representation, or -1. */
function edgeWallIndex(board: HexBoardDef, pos: Hex, side: Facing): number {
  const nb = step(pos, side);
  const back = opposite(side);
  return board.walls.findIndex(
    (w) =>
      (w.q === pos.q && w.r === pos.r && w.side === side) ||
      (w.q === nb.q && w.r === nb.r && w.side === back),
  );
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

function persistDraft(board: HexBoardDef, frame: HexFrame): void {
  if (typeof localStorage === 'undefined') return; // node test runs
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(HEX_DRAFT_KEY, JSON.stringify({ board, frame }));
    } catch {
      // Storage full/blocked — the in-memory draft still works.
    }
  }, SAVE_DEBOUNCE_MS);
}

function loadDraftFromStorage(): Snapshot | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(HEX_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { board?: HexBoardDef; frame?: Partial<HexFrame> };
    const board = parsed.board;
    // Trust the shape only; semantic errors are fine in a draft.
    if (
      !board ||
      typeof board !== 'object' ||
      typeof board.name !== 'string' ||
      !board.cells ||
      typeof board.cells !== 'object' ||
      !Array.isArray(board.walls)
    ) {
      return null;
    }
    const f = parsed.frame;
    const frame =
      f &&
      Number.isFinite(f.minCol) &&
      Number.isFinite(f.maxCol) &&
      Number.isFinite(f.minRow) &&
      Number.isFinite(f.maxRow)
        ? (f as HexFrame)
        : frameOf(board);
    return { board, frame };
  } catch {
    return null;
  }
}

/** Editor "Test play" sets this; the hot-seat setup reads it once to preselect the draft. */
let testPlayFlag = false;
export function requestTestPlay(): void {
  testPlayFlag = true;
}
/** Peek, does NOT clear (safe inside a React useState initialiser, which StrictMode runs twice). */
export function testPlayRequested(): boolean {
  return testPlayFlag;
}
/** The hot-seat calls this from a useEffect. */
export function clearTestPlay(): void {
  testPlayFlag = false;
}

interface HexEditorStore {
  board: HexBoardDef;
  /** The offset rectangle the editor draws; cells missing inside it are holes. */
  frame: HexFrame;
  activeTool: HexToolId;
  /** Belts, water current, lasers, pushers. */
  facing: Facing;
  /** Gears + whirlpools. */
  cw: boolean;
  turns: 1 | 2;
  express: boolean;
  /** Water tool paints a current in `facing` when true. */
  waterCurrent: boolean;
  portalColor: PortalColor;
  /** Schedule for trap-doors, pushers, crushers, flamers: sorted, 1..5, never empty. */
  registers: number[];
  /** Wall tool variant: null = solid; 'out'/'in' = one-way relative to the clicked cell. */
  wallOneWay: 'in' | 'out' | null;
  validation: BoardValidation;
  /** Snapshot history; history[historyIndex] is the current board + frame. */
  history: Snapshot[];
  historyIndex: number;

  setTool: (tool: HexToolId) => void;
  setFacing: (facing: Facing) => void;
  rotateFacing: (sixths: number) => void;
  setCw: (cw: boolean) => void;
  setTurns: (turns: 1 | 2) => void;
  setExpress: (express: boolean) => void;
  setWaterCurrent: (on: boolean) => void;
  setPortalColor: (color: PortalColor) => void;
  toggleRegister: (n: number) => void;
  setWallOneWay: (oneWay: 'in' | 'out' | null) => void;
  setName: (name: string) => void;

  /** Apply the active tile tool (or eraseHex) at `pos`; no-op for fixture/wall tools. */
  paintCell: (pos: Hex) => void;
  /** Click action for the active fixture tool: add, remove or replace. */
  toggleFixture: (pos: Hex) => void;
  /**
   * Add/remove a wall on the given cell edge (both edge representations).
   * `oneWay` is relative to the clicked cell; same variant removes, a
   * different variant replaces.
   */
  toggleWall: (pos: Hex, side: Facing, oneWay?: 'in' | 'out' | null) => void;
  /** Remove every wall on the given cell edge. */
  eraseEdge: (pos: Hex, side: Facing) => void;
  /** Right-click erase: tile back to floor and fixtures gone; walls stay. */
  eraseCell: (pos: Hex) => void;
  newBoard: (cols: number, rows: number) => void;
  loadDraft: (board: HexBoardDef) => void;

  /** Group the paints of one drag into a single undo step. */
  beginStroke: () => void;
  endStroke: () => void;
  undo: () => void;
  redo: () => void;
}

export const useHexEditorStore = create<HexEditorStore>((set, get) => {
  const stored = loadDraftFromStorage();
  const initial: Snapshot = stored ?? { board: freshBoard(), frame: frameOf(freshBoard()) };

  let inStroke = false;
  let strokeDirty = false;

  /** Install a new board snapshot: history push (or in-stroke replace),
      revalidate, persist. The frame stays unless one is given. */
  function commit(board: HexBoardDef, frame: HexFrame = get().frame): void {
    const { history, historyIndex } = get();
    const snap: Snapshot = { board, frame };
    let nextHistory: Snapshot[];
    let nextIndex: number;
    if (inStroke && strokeDirty) {
      // Later paints of the same drag replace the stroke's snapshot.
      nextHistory = [...history.slice(0, historyIndex), snap];
      nextIndex = historyIndex;
    } else {
      nextHistory = [...history.slice(0, historyIndex + 1), snap];
      if (nextHistory.length > HISTORY_CAP) nextHistory = nextHistory.slice(1);
      nextIndex = nextHistory.length - 1;
      strokeDirty = inStroke;
    }
    set({
      board,
      frame,
      history: nextHistory,
      historyIndex: nextIndex,
      validation: validateBoard(board),
    });
    persistDraft(board, frame);
  }

  /** Clone the board, let `mutate` change it, and commit if it did. */
  function update(mutate: (draft: HexBoardDef) => boolean | void): void {
    const draft = clone(get().board);
    if (mutate(draft) === false) return;
    commit(draft);
  }

  function restore(index: number): void {
    // An undo mid-drag must not let the drag's next paint overwrite the
    // snapshot just restored: the rest of the drag becomes a fresh step.
    strokeDirty = false;
    const { board, frame } = get().history[index];
    set({ board, frame, historyIndex: index, validation: validateBoard(board) });
    persistDraft(board, frame);
  }

  return {
    board: initial.board,
    frame: initial.frame,
    activeTool: 'pit',
    facing: 0,
    cw: true,
    turns: 1,
    express: false,
    waterCurrent: false,
    portalColor: 'red',
    registers: [1, 3, 5],
    wallOneWay: null,
    validation: validateBoard(initial.board),
    history: [initial],
    historyIndex: 0,

    setTool: (activeTool) => set({ activeTool }),
    setFacing: (facing) => set({ facing }),
    rotateFacing: (sixths) => set({ facing: rotate(get().facing, sixths) }),
    setCw: (cw) => set({ cw }),
    setTurns: (turns) => set({ turns }),
    setExpress: (express) => set({ express }),
    setWaterCurrent: (waterCurrent) => set({ waterCurrent }),
    setPortalColor: (portalColor) => set({ portalColor }),
    setWallOneWay: (wallOneWay) => set({ wallOneWay }),

    toggleRegister: (n) => {
      const { registers } = get();
      if (registers.includes(n)) {
        if (registers.length === 1) return; // a schedule is never empty
        set({ registers: registers.filter((r) => r !== n) });
      } else {
        set({ registers: [...registers, n].sort((a, b) => a - b) });
      }
    },

    setName: (name) => {
      // Renaming shouldn't spam undo history: mutate in place.
      const { history, historyIndex, frame } = get();
      const board = { ...get().board, name };
      const nextHistory = history.slice();
      nextHistory[historyIndex] = { board, frame };
      set({ board, history: nextHistory });
      persistDraft(board, frame);
    },

    paintCell: (pos) => {
      const { activeTool, facing, cw, turns, express, waterCurrent, portalColor, registers, board, frame } =
        get();
      if (activeTool === 'eraseHex') {
        update((draft) => {
          const key = hexKey(pos);
          if (!(key in draft.cells)) return false;
          delete draft.cells[key];
          draft.walls = draft.walls.filter((w) => !(w.q === pos.q && w.r === pos.r));
          stripFixtures(draft, pos);
        });
        return;
      }
      if (!TILE_TOOLS.has(activeTool)) return; // fixtures and walls place via their toggles
      if (!inBounds(board, pos) && !inFrame(frame, pos)) return;

      let tile: HexTileDef;
      switch (activeTool as HexTileTool) {
        case 'floor':
          tile = { kind: 'floor' };
          break;
        case 'pit':
          tile = { kind: 'pit' };
          break;
        case 'trapdoor':
          tile = { kind: 'trapdoor', registers: [...registers] };
          break;
        case 'radiation':
          tile = { kind: 'radiation' };
          break;
        case 'waste':
          tile = { kind: 'waste' };
          break;
        case 'portal':
          tile = { kind: 'portal', color: portalColor };
          break;
        case 'teleporter':
          tile = { kind: 'teleporter' };
          break;
        case 'repulsor':
          tile = { kind: 'repulsor' };
          break;
        case 'conveyor':
          tile = { kind: 'conveyor', dir: facing, express };
          break;
        case 'oil':
          tile = { kind: 'oil' };
          break;
        case 'water':
          tile = waterCurrent ? { kind: 'water', current: facing } : { kind: 'water' };
          break;
        case 'whirlpool':
          tile = turns === 2 ? { kind: 'whirlpool', cw, turns: 2 } : { kind: 'whirlpool', cw };
          break;
        case 'gear':
          tile = turns === 2 ? { kind: 'gear', cw, turns: 2 } : { kind: 'gear', cw };
          break;
        case 'checkpoint':
          tile = { kind: 'checkpoint', n: nextFreeNumber(board, 'checkpoint') };
          break;
        case 'spawn':
          tile = { kind: 'spawn', n: nextFreeNumber(board, 'spawn') };
          break;
        case 'wrench':
          tile = { kind: 'wrench' };
          break;
      }
      const key = hexKey(pos);
      update((draft) => {
        const old = draft.cells[key];
        if (JSON.stringify(old) === JSON.stringify(tile)) return false;
        // Drag-painting checkpoints/spawns would stamp the same number
        // across cells; painting over the same kind keeps its number.
        if ((tile.kind === 'checkpoint' || tile.kind === 'spawn') && old?.kind === tile.kind) {
          return false;
        }
        draft.cells[key] = tile;
      });
    },

    toggleFixture: (pos) => {
      const { activeTool, facing, registers } = get();
      if (!FIXTURE_TOOLS.has(activeTool) || !inBounds(get().board, pos)) return;
      update((draft) => {
        switch (activeTool) {
          case 'laser': {
            const lasers = (draft.lasers ??= []);
            const i = lasers.findIndex((l) => sameHex(l.pos, pos) && l.facing === facing);
            if (i >= 0) lasers.splice(i, 1);
            else lasers.push({ pos: { ...pos }, facing, strength: 1 });
            return;
          }
          case 'pusher': {
            const pushers = (draft.pushers ??= []);
            const i = pushers.findIndex((p) => sameHex(p.pos, pos));
            const next = { pos: { ...pos }, facing, registers: [...registers] };
            if (i < 0) pushers.push(next);
            else if (pushers[i].facing === facing && sameList(pushers[i].registers, registers)) {
              pushers.splice(i, 1);
            } else pushers[i] = next;
            return;
          }
          case 'crusher':
          case 'flamer': {
            const list = activeTool === 'crusher' ? (draft.crushers ??= []) : (draft.flamers ??= []);
            const i = list.findIndex((c) => sameHex(c.pos, pos));
            const next = { pos: { ...pos }, registers: [...registers] };
            if (i < 0) list.push(next);
            else if (sameList(list[i].registers, registers)) list.splice(i, 1);
            else list[i] = next;
            return;
          }
          case 'flag': {
            const flags = (draft.flags ??= []);
            const i = flags.findIndex((f) => sameHex(f.pos, pos));
            if (i >= 0) flags.splice(i, 1);
            else flags.push({ pos: { ...pos }, n: nextFreeNumber(draft, 'checkpoint') });
            return;
          }
          default:
            return false;
        }
      });
    },

    toggleWall: (pos, side, oneWay = null) => {
      if (!inBounds(get().board, pos)) return;
      const wall = (): { q: number; r: number; side: Facing; oneWay?: 'in' | 'out' } =>
        oneWay ? { q: pos.q, r: pos.r, side, oneWay } : { q: pos.q, r: pos.r, side };
      update((draft) => {
        const i = edgeWallIndex(draft, pos, side);
        if (i < 0) {
          draft.walls.push(wall());
          return;
        }
        // The stored wall may sit on the neighbour's representation, in which
        // case its oneWay meaning flips relative to the clicked cell.
        const w = draft.walls[i];
        const storedOnClicked = w.q === pos.q && w.r === pos.r && w.side === side;
        const effective = !w.oneWay ? null : storedOnClicked ? w.oneWay : w.oneWay === 'in' ? 'out' : 'in';
        draft.walls.splice(i, 1);
        if (effective !== oneWay) draft.walls.push(wall()); // different variant: replace
      });
    },

    eraseEdge: (pos, side) =>
      update((draft) => {
        let changed = false;
        for (let i = edgeWallIndex(draft, pos, side); i >= 0; i = edgeWallIndex(draft, pos, side)) {
          draft.walls.splice(i, 1);
          changed = true;
        }
        return changed;
      }),

    eraseCell: (pos) =>
      update((draft) => {
        const key = hexKey(pos);
        const old = draft.cells[key];
        if (!old) return false;
        let changed = false;
        if (old.kind !== 'floor') {
          draft.cells[key] = { kind: 'floor' };
          changed = true;
        }
        return stripFixtures(draft, pos) || changed;
      }),

    newBoard: (cols, rows) => {
      const c = clampSlab(cols);
      const r = clampSlab(rows);
      commit(emptySlab('Untitled Course', c, r), { minCol: 0, maxCol: c - 1, minRow: 0, maxRow: r - 1 });
    },

    loadDraft: (board) => {
      const next = clone(board);
      commit(next, frameOf(next));
    },

    beginStroke: () => {
      inStroke = true;
      strokeDirty = false;
    },
    endStroke: () => {
      inStroke = false;
      strokeDirty = false;
    },

    undo: () => {
      const { historyIndex } = get();
      if (historyIndex > 0) restore(historyIndex - 1);
    },
    redo: () => {
      const { history, historyIndex } = get();
      if (historyIndex < history.length - 1) restore(historyIndex + 1);
    },
  };
});
