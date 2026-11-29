import { beforeEach, describe, expect, it } from 'vitest';
import type { Facing, Hex, HexBoardDef, HexTileDef } from '../engine';
import { emptySlab, hexKey, slabHex, step } from '../engine';
import {
  FIXTURE_TOOLS,
  TILE_TOOLS,
  clearTestPlay,
  frameOf,
  holesOf,
  inFrame,
  requestTestPlay,
  testPlayRequested,
  useHexEditorStore,
} from './hexEditorStore';
import type { HexToolId } from './hexEditorStore';

const store = useHexEditorStore;
const st = () => store.getState();
const P: Hex = slabHex(2, 2); // an interior cell of the 8x6 slab
const Q: Hex = slabHex(4, 3);
const R: Hex = slabHex(5, 1);
const cellAt = (pos: Hex) => st().board.cells[hexKey(pos)];
const historyLen = () => st().history.length;

function reset(): void {
  st().endStroke();
  st().newBoard(8, 6);
  const { board, frame } = st();
  store.setState({
    activeTool: 'pit',
    facing: 0,
    cw: true,
    turns: 1,
    express: false,
    waterCurrent: false,
    portalColor: 'red',
    registers: [1, 3, 5],
    wallOneWay: null,
    history: [{ board, frame }],
    historyIndex: 0,
  });
  clearTestPlay();
}

/** Install a hand-built board as the draft, then restart history from it. */
function install(mutate: (b: HexBoardDef) => void): void {
  const b = emptySlab('Test', 8, 6);
  mutate(b);
  st().loadDraft(b);
  const { board, frame } = st();
  store.setState({ history: [{ board, frame }], historyIndex: 0 });
}

function paint(tool: HexToolId, pos: Hex = P): void {
  st().setTool(tool);
  st().paintCell(pos);
}

beforeEach(reset);

describe('frame helpers', () => {
  it('frameOf bounds a slab, holesOf is empty, inFrame tests the rectangle', () => {
    const slab = emptySlab('s', 8, 6);
    const frame = frameOf(slab);
    expect(frame).toEqual({ minCol: 0, maxCol: 7, minRow: 0, maxRow: 5 });
    expect(holesOf(slab, frame)).toEqual([]);
    expect(inFrame(frame, slabHex(7, 5))).toBe(true);
    expect(inFrame(frame, slabHex(8, 0))).toBe(false);
    expect(inFrame(frame, slabHex(0, 6))).toBe(false);
    expect(frameOf({ name: 'x', cells: {}, walls: [] })).toEqual({
      minCol: 0,
      maxCol: 0,
      minRow: 0,
      maxRow: 0,
    });
  });

  it('a deleted cell is the one hole of its frame', () => {
    const slab = emptySlab('s', 8, 6);
    delete slab.cells[hexKey(P)];
    const frame = frameOf(slab);
    expect(frame).toEqual({ minCol: 0, maxCol: 7, minRow: 0, maxRow: 5 });
    expect(holesOf(slab, frame)).toEqual([P]);
  });

  it('uses floor division for negative q', () => {
    const board: HexBoardDef = {
      name: 'neg',
      cells: { '-3,5': { kind: 'floor' }, '-2,0': { kind: 'floor' } },
      walls: [],
    };
    const frame = frameOf(board);
    // -3,5 -> col -3, row 5 + floor(-1.5) = 3; -2,0 -> col -2, row -1
    expect(frame).toEqual({ minCol: -3, maxCol: -2, minRow: -1, maxRow: 3 });
    expect(inFrame(frame, { q: -3, r: 5 })).toBe(true);
    const holes = holesOf(board, frame);
    expect(holes).toHaveLength(8);
    expect(holes.some((h) => h.q === -3 && h.r === 5)).toBe(false);
    expect(holes[0]).toEqual({ q: -3, r: 1 }); // sorted by q then r; col -3 row -1
    expect(slabHex(-3, 3)).toEqual({ q: -3, r: 5 });
  });

  it('tool sets have 16 tile tools and 5 fixture tools', () => {
    expect(TILE_TOOLS.size).toBe(16);
    expect(FIXTURE_TOOLS.size).toBe(5);
  });
});

describe('paintCell tile tools', () => {
  beforeEach(() => {
    st().setFacing(2);
    st().setExpress(true);
    st().setPortalColor('blue');
    st().setCw(false);
    st().toggleRegister(1);
    st().toggleRegister(5);
    st().toggleRegister(2);
  });

  const cases: [HexToolId, HexTileDef][] = [
    ['floor', { kind: 'floor' }],
    ['pit', { kind: 'pit' }],
    ['trapdoor', { kind: 'trapdoor', registers: [2, 3] }],
    ['radiation', { kind: 'radiation' }],
    ['waste', { kind: 'waste' }],
    ['portal', { kind: 'portal', color: 'blue' }],
    ['teleporter', { kind: 'teleporter' }],
    ['repulsor', { kind: 'repulsor' }],
    ['conveyor', { kind: 'conveyor', dir: 2, express: true }],
    ['oil', { kind: 'oil' }],
    ['water', { kind: 'water' }],
    ['whirlpool', { kind: 'whirlpool', cw: false }],
    ['gear', { kind: 'gear', cw: false }],
    ['checkpoint', { kind: 'checkpoint', n: 1 }],
    ['spawn', { kind: 'spawn', n: 1 }],
    ['wrench', { kind: 'wrench' }],
  ];

  it.each(cases)('%s paints the exact tile', (tool, expected) => {
    paint('wrench'); // start from something different so floor/dedupe cases still paint
    paint(tool);
    expect(cellAt(P)).toStrictEqual(expected);
  });

  it('gear and whirlpool carry turns only when 2', () => {
    st().setTurns(2);
    paint('gear');
    expect(cellAt(P)).toStrictEqual({ kind: 'gear', cw: false, turns: 2 });
    paint('whirlpool');
    expect(cellAt(P)).toStrictEqual({ kind: 'whirlpool', cw: false, turns: 2 });
    st().setTurns(1);
    paint('gear');
    expect('turns' in (cellAt(P) as object)).toBe(false);
  });

  it('water has a current only when asked', () => {
    st().setWaterCurrent(true);
    paint('water');
    expect(cellAt(P)).toStrictEqual({ kind: 'water', current: 2 });
    st().setWaterCurrent(false);
    paint('water');
    expect(cellAt(P)).toStrictEqual({ kind: 'water' });
  });

  it('trapdoor copies the registers rather than sharing the array', () => {
    paint('trapdoor');
    st().toggleRegister(4);
    expect(cellAt(P)).toStrictEqual({ kind: 'trapdoor', registers: [2, 3] });
  });

  it('fixture and wall tools do nothing in paintCell', () => {
    const len = historyLen();
    for (const tool of ['laser', 'pusher', 'crusher', 'flamer', 'flag', 'wall'] as const) paint(tool);
    expect(historyLen()).toBe(len);
    expect(cellAt(P)).toStrictEqual({ kind: 'floor' });
  });
});

describe('spawn and checkpoint numbering', () => {
  it('auto-numbers 1, 2, 3 across cells', () => {
    paint('spawn', P);
    paint('spawn', Q);
    paint('spawn', R);
    expect([P, Q, R].map((h) => cellAt(h))).toStrictEqual([
      { kind: 'spawn', n: 1 },
      { kind: 'spawn', n: 2 },
      { kind: 'spawn', n: 3 },
    ]);
    paint('checkpoint', slabHex(1, 1));
    paint('checkpoint', slabHex(1, 2));
    expect(cellAt(slabHex(1, 1))).toStrictEqual({ kind: 'checkpoint', n: 1 });
    expect(cellAt(slabHex(1, 2))).toStrictEqual({ kind: 'checkpoint', n: 2 });
  });

  it('painting over the same kind keeps the number and adds no history', () => {
    paint('spawn', P);
    paint('spawn', Q);
    const len = historyLen();
    paint('spawn', P);
    paint('spawn', Q);
    expect(historyLen()).toBe(len);
    expect(cellAt(P)).toStrictEqual({ kind: 'spawn', n: 1 });
    expect(cellAt(Q)).toStrictEqual({ kind: 'spawn', n: 2 });
  });

  it('checkpoint numbering skips numbers used by flag overlays', () => {
    st().setTool('flag');
    st().toggleFixture(P); // flag 1
    st().toggleFixture(Q); // flag 2
    paint('checkpoint', R);
    expect(cellAt(R)).toStrictEqual({ kind: 'checkpoint', n: 3 });
  });
});

describe('eraseHex and holes', () => {
  function furnished(): void {
    install((b) => {
      const { q, r } = P;
      b.walls = [
        { q, r, side: 0 },
        { q: Q.q, r: Q.r, side: 0 },
      ];
      b.lasers = [
        { pos: P, facing: 0, strength: 1 },
        { pos: Q, facing: 0, strength: 1 },
      ];
      b.pushers = [{ pos: P, facing: 1, registers: [1] }];
      b.crushers = [{ pos: P, registers: [2] }];
      b.flamers = [{ pos: P, registers: [3] }];
      b.flags = [{ pos: P, n: 1 }];
    });
  }

  it('removes the cell and everything standing on it', () => {
    furnished();
    paint('eraseHex', P);
    const b = st().board;
    expect(hexKey(P) in b.cells).toBe(false);
    expect(b.walls).toEqual([{ q: Q.q, r: Q.r, side: 0 }]);
    expect(b.lasers).toEqual([{ pos: Q, facing: 0, strength: 1 }]);
    expect(b.pushers).toEqual([]);
    expect(b.crushers).toEqual([]);
    expect(b.flamers).toEqual([]);
    expect(b.flags).toEqual([]);
    expect(holesOf(b, st().frame)).toEqual([P]);
  });

  it('is a no-op on a hole, and a tile tool brings the cell back', () => {
    paint('eraseHex', P);
    const len = historyLen();
    paint('eraseHex', P);
    expect(historyLen()).toBe(len);
    paint('pit', P);
    expect(cellAt(P)).toStrictEqual({ kind: 'pit' });
    expect(holesOf(st().board, st().frame)).toEqual([]);
  });

  it('painting outside the frame does nothing', () => {
    const len = historyLen();
    const keys = Object.keys(st().board.cells).length;
    paint('pit', slabHex(20, 20));
    expect(historyLen()).toBe(len);
    expect(Object.keys(st().board.cells)).toHaveLength(keys);
  });
});

describe('toggleFixture', () => {
  it('laser is keyed by pos and facing', () => {
    st().setTool('laser');
    st().toggleFixture(P);
    st().setFacing(3);
    st().toggleFixture(P);
    expect(st().board.lasers).toEqual([
      { pos: P, facing: 0, strength: 1 },
      { pos: P, facing: 3, strength: 1 },
    ]);
    st().setFacing(0);
    st().toggleFixture(P);
    expect(st().board.lasers).toEqual([{ pos: P, facing: 3, strength: 1 }]);
  });

  it('pusher removes on same, replaces on different registers or facing', () => {
    st().setTool('pusher');
    st().setFacing(1);
    st().toggleFixture(P);
    expect(st().board.pushers).toEqual([{ pos: P, facing: 1, registers: [1, 3, 5] }]);
    st().toggleFixture(P);
    expect(st().board.pushers).toEqual([]);
    st().toggleFixture(P);
    st().toggleRegister(3);
    st().toggleFixture(P);
    expect(st().board.pushers).toEqual([{ pos: P, facing: 1, registers: [1, 5] }]);
    st().setFacing(4);
    st().toggleFixture(P);
    expect(st().board.pushers).toEqual([{ pos: P, facing: 4, registers: [1, 5] }]);
  });

  it.each(['crusher', 'flamer'] as const)('%s removes on same registers, replaces on different', (tool) => {
    const key = tool === 'crusher' ? 'crushers' : 'flamers';
    st().setTool(tool);
    st().toggleFixture(P);
    expect(st().board[key]).toEqual([{ pos: P, registers: [1, 3, 5] }]);
    st().toggleRegister(1);
    st().toggleFixture(P);
    expect(st().board[key]).toEqual([{ pos: P, registers: [3, 5] }]);
    st().toggleFixture(P);
    expect(st().board[key]).toEqual([]);
  });

  it('flag overlays take the next free number and toggle off', () => {
    st().setTool('flag');
    st().toggleFixture(P);
    st().toggleFixture(Q);
    expect(st().board.flags).toEqual([
      { pos: P, n: 1 },
      { pos: Q, n: 2 },
    ]);
    st().toggleFixture(P);
    st().toggleFixture(R);
    expect(st().board.flags).toEqual([
      { pos: Q, n: 2 },
      { pos: R, n: 1 },
    ]);
  });

  it('is a no-op on a hole and for non-fixture tools', () => {
    paint('eraseHex', P);
    const len = historyLen();
    for (const tool of ['laser', 'pusher', 'crusher', 'flamer', 'flag'] as const) {
      st().setTool(tool);
      st().toggleFixture(P);
    }
    st().setTool('pit');
    st().toggleFixture(Q);
    expect(historyLen()).toBe(len);
  });
});

describe('walls', () => {
  const side: Facing = 0;
  const N = step(P, side);

  it('adds, then removes from either representation', () => {
    st().toggleWall(P, side);
    expect(st().board.walls).toEqual([{ q: P.q, r: P.r, side }]);
    st().toggleWall(N, 3); // neighbour's matching side
    expect(st().board.walls).toEqual([]);
    st().toggleWall(N, 3);
    expect(st().board.walls).toEqual([{ q: N.q, r: N.r, side: 3 }]);
    st().toggleWall(P, side);
    expect(st().board.walls).toEqual([]);
  });

  it('one-way: adds the key only when set, replaces on a different variant', () => {
    st().toggleWall(P, side, 'out');
    expect(st().board.walls).toEqual([{ q: P.q, r: P.r, side, oneWay: 'out' }]);
    st().toggleWall(P, side, 'in'); // different variant: replace
    expect(st().board.walls).toEqual([{ q: P.q, r: P.r, side, oneWay: 'in' }]);
    st().toggleWall(P, side); // solid replaces one-way
    expect(st().board.walls).toStrictEqual([{ q: P.q, r: P.r, side }]);
  });

  it('flips in/out when the stored wall is on the neighbour', () => {
    st().toggleWall(P, side, 'out'); // out of P == into N
    st().toggleWall(N, 3, 'in'); // same variant seen from N: removes
    expect(st().board.walls).toEqual([]);

    st().toggleWall(P, side); // solid, then ask for one-way from N
    st().toggleWall(N, 3, 'out');
    expect(st().board.walls).toEqual([{ q: N.q, r: N.r, side: 3, oneWay: 'out' }]);
    st().toggleWall(P, side, 'in'); // N's 'out' is 'in' seen from P: removes
    expect(st().board.walls).toEqual([]);
    st().toggleWall(N, 3, 'out');
    st().toggleWall(P, side, 'out'); // differs: replace, normalised onto P
    expect(st().board.walls).toEqual([{ q: P.q, r: P.r, side, oneWay: 'out' }]);
  });

  it('is a no-op on a hole', () => {
    paint('eraseHex', P);
    const len = historyLen();
    st().toggleWall(P, side);
    expect(historyLen()).toBe(len);
  });

  it('eraseEdge removes both representations and skips empty edges', () => {
    install((b) => {
      b.walls = [
        { q: P.q, r: P.r, side },
        { q: N.q, r: N.r, side: 3 },
        { q: P.q, r: P.r, side: 1 },
      ];
    });
    st().eraseEdge(N, 3);
    expect(st().board.walls).toEqual([{ q: P.q, r: P.r, side: 1 }]);
    const len = historyLen();
    st().eraseEdge(P, side);
    expect(historyLen()).toBe(len);
  });
});

describe('eraseCell', () => {
  it('resets to floor and strips fixtures but keeps walls', () => {
    install((b) => {
      b.cells[hexKey(P)] = { kind: 'gear', cw: true };
      b.walls = [{ q: P.q, r: P.r, side: 2 }];
      b.lasers = [{ pos: P, facing: 0, strength: 1 }];
      b.pushers = [{ pos: P, facing: 0, registers: [1] }];
      b.crushers = [{ pos: P, registers: [1] }];
      b.flamers = [{ pos: P, registers: [1] }];
      b.flags = [{ pos: P, n: 1 }];
    });
    st().eraseCell(P);
    const b = st().board;
    expect(cellAt(P)).toStrictEqual({ kind: 'floor' });
    expect(b.walls).toEqual([{ q: P.q, r: P.r, side: 2 }]);
    for (const list of [b.lasers, b.pushers, b.crushers, b.flamers, b.flags]) expect(list).toEqual([]);
  });

  it('commits nothing on a plain floor cell or a hole', () => {
    const len = historyLen();
    st().eraseCell(P);
    expect(historyLen()).toBe(len);
    paint('eraseHex', P);
    const len2 = historyLen();
    st().eraseCell(P);
    expect(historyLen()).toBe(len2);
  });
});

describe('option setters', () => {
  it('toggleRegister keeps the schedule sorted and never empties it', () => {
    st().toggleRegister(2);
    expect(st().registers).toEqual([1, 2, 3, 5]);
    st().toggleRegister(1);
    st().toggleRegister(3);
    st().toggleRegister(2);
    expect(st().registers).toEqual([5]);
    st().toggleRegister(5);
    expect(st().registers).toEqual([5]);
    st().toggleRegister(4);
    expect(st().registers).toEqual([4, 5]);
  });

  it('rotateFacing wraps both ways', () => {
    st().setFacing(0);
    st().rotateFacing(-1);
    expect(st().facing).toBe(5);
    st().rotateFacing(1);
    expect(st().facing).toBe(0);
    st().rotateFacing(8);
    expect(st().facing).toBe(2);
  });

  it('setName renames in place without a history entry', () => {
    const len = historyLen();
    st().setName('Renamed');
    expect(st().board.name).toBe('Renamed');
    expect(st().history[st().historyIndex].board.name).toBe('Renamed');
    expect(historyLen()).toBe(len);
  });

  it('newBoard clamps the size and loadDraft clones with its own frame', () => {
    st().newBoard(2, 99);
    expect(st().frame).toEqual({ minCol: 0, maxCol: 5, minRow: 0, maxRow: 15 });
    const src = emptySlab('src', 7, 7);
    st().loadDraft(src);
    expect(st().board).toEqual(src);
    expect(st().board).not.toBe(src);
    expect(st().frame).toEqual({ minCol: 0, maxCol: 6, minRow: 0, maxRow: 6 });
  });
});

describe('history', () => {
  it('undo/redo restore the board AND the frame', () => {
    const before = st().board;
    st().newBoard(10, 7);
    expect(st().frame.maxCol).toBe(9);
    st().undo();
    expect(st().frame).toEqual({ minCol: 0, maxCol: 7, minRow: 0, maxRow: 5 });
    expect(st().board).toBe(before);
    st().redo();
    expect(st().frame).toEqual({ minCol: 0, maxCol: 9, minRow: 0, maxRow: 6 });
    expect(Object.keys(st().board.cells)).toHaveLength(70);
  });

  it('a drag stroke of three paints is one undo step', () => {
    st().beginStroke();
    paint('pit', P);
    paint('pit', Q);
    paint('pit', R);
    st().endStroke();
    expect(st().historyIndex).toBe(1);
    expect(cellAt(R)).toStrictEqual({ kind: 'pit' });
    st().undo();
    expect([P, Q, R].map((h) => cellAt(h).kind)).toEqual(['floor', 'floor', 'floor']);
    st().redo();
    expect([P, Q, R].map((h) => cellAt(h).kind)).toEqual(['pit', 'pit', 'pit']);
  });

  it('caps history at 50', () => {
    for (let i = 0; i < 60; i++) paint(i % 2 === 0 ? 'pit' : 'floor', P);
    expect(historyLen()).toBe(50);
    expect(st().historyIndex).toBe(49);
    for (let i = 0; i < 100; i++) st().undo();
    expect(st().historyIndex).toBe(0);
  });

  it('a new edit after undo discards the redo branch', () => {
    paint('pit', P);
    st().undo();
    paint('waste', Q);
    expect(historyLen()).toBe(2);
    st().redo();
    expect(cellAt(P)).toStrictEqual({ kind: 'floor' });
  });
});

describe('validation', () => {
  it('tracks the board', () => {
    expect(st().validation.errors.length).toBeGreaterThan(0);
    paint('spawn', P);
    paint('spawn', Q);
    expect(st().validation.errors.length).toBeGreaterThan(0);
    st().setTool('flag');
    st().toggleFixture(R);
    expect(st().validation.errors).toEqual([]);
    st().undo();
    expect(st().validation.errors.length).toBeGreaterThan(0);
  });
});

describe('test-play handshake', () => {
  it('peeks without clearing until clearTestPlay', () => {
    expect(testPlayRequested()).toBe(false);
    requestTestPlay();
    expect(testPlayRequested()).toBe(true);
    expect(testPlayRequested()).toBe(true);
    clearTestPlay();
    expect(testPlayRequested()).toBe(false);
  });
});

describe('undo in the middle of a drag', () => {
  beforeEach(reset);

  it('keeps the snapshot it restored; the rest of the drag is a new step', () => {
    paint('pit', P); // S1: before the drag
    st().beginStroke();
    paint('oil', Q); // S2: the drag so far
    st().undo(); // back to S1, drag still open
    paint('oil', R); // the drag goes on
    st().endStroke();
    expect(cellAt(R)).toEqual({ kind: 'oil' });
    st().undo();
    expect(cellAt(R)).toEqual({ kind: 'floor' });
    expect(cellAt(P)).toEqual({ kind: 'pit' }); // S1 survived
  });
});
