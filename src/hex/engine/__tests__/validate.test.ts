import { describe, expect, it } from 'vitest';
import type { HexBoardDef, HexTileDef } from '../types';
import { setTile } from '../board';
import { FACINGS, hexKey, step } from '../hex';
import { FIRST_MEADOW, HEX_BOARDS } from '../boards';
import { validateBoard, walkable } from '../validate';
import { axialBoard } from './helpers';

const DASH = '–'; // the en dash validate.ts uses in "0–5" / "1–5"

/** Minimal playable board: 2 spawns, 1 flag. */
function playable(): HexBoardDef {
  const b = axialBoard(6, 6);
  setTile(b, { q: 1, r: 5 }, { kind: 'spawn', n: 1 });
  setTile(b, { q: 3, r: 5 }, { kind: 'spawn', n: 2 });
  setTile(b, { q: 4, r: 1 }, { kind: 'checkpoint', n: 1 });
  return b;
}

const errorsOf = (b: HexBoardDef) => validateBoard(b).errors;

describe('validateBoard: playable boards', () => {
  it('passes FIRST_MEADOW and every shipped hex board with no errors or warnings', () => {
    expect(HEX_BOARDS.length).toBeGreaterThan(0);
    expect(HEX_BOARDS).toContain(FIRST_MEADOW);
    for (const board of HEX_BOARDS) {
      expect(validateBoard(board), board.name).toEqual({ errors: [], warnings: [] });
    }
  });

  it('passes a minimal hand-built board', () => {
    expect(validateBoard(playable())).toEqual({ errors: [], warnings: [] });
  });

  it('passes a board using every tile kind and every optional element', () => {
    const b = playable();
    const tiles: HexTileDef[] = [
      { kind: 'pit' },
      { kind: 'trapdoor', registers: [2, 4] },
      { kind: 'radiation' },
      { kind: 'waste' },
      { kind: 'portal', color: 'red' },
      { kind: 'portal', color: 'red' },
      { kind: 'teleporter' },
      { kind: 'repulsor' },
      { kind: 'conveyor', dir: 3, express: true },
      { kind: 'oil' },
      { kind: 'water', current: 2 },
      { kind: 'water' },
      { kind: 'whirlpool', cw: true, turns: 2 },
      { kind: 'gear', cw: false },
      { kind: 'wrench' },
    ];
    tiles.forEach((t, i) => setTile(b, { q: i % 6, r: 2 + Math.floor(i / 6) }, t));
    b.walls = [{ q: 0, r: 0, side: 3, oneWay: 'out' }, { q: 1, r: 0, side: 0 }];
    b.lasers = [{ pos: { q: 5, r: 0 }, facing: 3, strength: 2 }];
    b.pushers = [{ pos: { q: 5, r: 1 }, facing: 5, registers: [1, 3] }];
    b.crushers = [{ pos: { q: 4, r: 0 }, registers: [5] }];
    b.flamers = [{ pos: { q: 3, r: 0 }, registers: [2] }];
    b.flags = [{ pos: { q: 0, r: 1 }, n: 2 }];
    expect(validateBoard(b)).toEqual({ errors: [], warnings: [] });
  });
});

describe('validateBoard: cells and tiles', () => {
  it('rejects a board with no cells', () => {
    expect(errorsOf({ name: 'x', cells: {}, walls: [] })).toEqual(['board has no cells']);
  });

  it.each(['a,b', '1.5,2', '01,2', '1;2', '1,2,3'])('rejects the malformed cell key "%s"', (key) => {
    const b = playable();
    b.cells[key] = { kind: 'floor' };
    expect(errorsOf(b)).toContain(`cell key "${key}" is not "q,r"`);
  });

  it('rejects an unknown or non-object tile', () => {
    const b = playable();
    b.cells['2,2'] = { kind: 'volcano' } as unknown as HexTileDef;
    b.cells['3,2'] = null as unknown as HexTileDef;
    const errors = errorsOf(b);
    expect(errors).toContain('tile (2,2) is not a valid tile');
    expect(errors).toContain('tile (3,2) is not a valid tile');
  });

  it.each([
    [{ kind: 'trapdoor', registers: [] }, `tile (2,2): trap-door needs registers from 1${DASH}5`],
    [{ kind: 'trapdoor', registers: [0, 1] }, `tile (2,2): trap-door needs registers from 1${DASH}5`],
    [{ kind: 'trapdoor', registers: [6] }, `tile (2,2): trap-door needs registers from 1${DASH}5`],
    [{ kind: 'trapdoor', registers: [1.5] }, `tile (2,2): trap-door needs registers from 1${DASH}5`],
    [{ kind: 'trapdoor' }, `tile (2,2): trap-door needs registers from 1${DASH}5`],
    [{ kind: 'portal', color: 'pink' }, 'tile (2,2): portal needs a color'],
    [{ kind: 'conveyor', dir: 6, express: false }, `tile (2,2): belt needs a facing 0${DASH}5 and an express flag`],
    [{ kind: 'conveyor', dir: 1.5, express: false }, `tile (2,2): belt needs a facing 0${DASH}5 and an express flag`],
    [{ kind: 'conveyor', dir: 2 }, `tile (2,2): belt needs a facing 0${DASH}5 and an express flag`],
    [{ kind: 'water', current: 7 }, `tile (2,2): water current must be a facing 0${DASH}5`],
    [{ kind: 'gear', cw: 'yes' }, 'tile (2,2): gear needs a spin (cw true/false) and turns 1 or 2'],
    [{ kind: 'gear', cw: true, turns: 3 }, 'tile (2,2): gear needs a spin (cw true/false) and turns 1 or 2'],
    [{ kind: 'whirlpool', cw: true, turns: 0 }, 'tile (2,2): whirlpool needs a spin (cw true/false) and turns 1 or 2'],
    [{ kind: 'checkpoint', n: 1.5 }, 'tile (2,2): checkpoint needs an integer number'],
    [{ kind: 'spawn', n: 'one' }, 'tile (2,2): spawn needs an integer number'],
  ] as [object, string][])('rejects malformed tile %j', (tile, message) => {
    const b = playable();
    b.cells['2,2'] = tile as HexTileDef;
    expect(errorsOf(b)).toContain(message);
  });
});

describe('validateBoard: walls, lasers, pushers, crushers, flamers', () => {
  it('rejects a wall off the board', () => {
    const b = playable();
    b.walls = [{ q: 9, r: 9, side: 0 }];
    expect(errorsOf(b)).toContain('wall (9,9) is off the board');
  });

  it('rejects a wall with a bad side', () => {
    const b = playable();
    b.walls = [{ q: 2, r: 2, side: 6 as never }];
    expect(errorsOf(b)).toContain(`wall (2,2): side must be 0${DASH}5`);
  });

  it('rejects a wall with a bad oneWay value', () => {
    const b = playable();
    b.walls = [{ q: 2, r: 2, side: 1, oneWay: 'both' as never }];
    expect(errorsOf(b)).toContain('wall (2,2): oneWay must be "in" or "out"');
  });

  it('accepts one-way walls of both kinds', () => {
    const b = playable();
    b.walls = [
      { q: 2, r: 2, side: 1, oneWay: 'in' },
      { q: 2, r: 3, side: 4, oneWay: 'out' },
    ];
    expect(errorsOf(b)).toEqual([]);
  });

  it('rejects a laser off the board', () => {
    const b = playable();
    b.lasers = [{ pos: { q: -1, r: 0 }, facing: 2, strength: 1 }];
    expect(errorsOf(b)).toContain('laser is off the board');
  });

  it('rejects a laser with a bad facing', () => {
    const b = playable();
    b.lasers = [{ pos: { q: 2, r: 2 }, facing: 7 as never, strength: 1 }];
    expect(errorsOf(b)).toContain(`laser: facing must be 0${DASH}5`);
  });

  it.each([0, -1, 1.5])('rejects laser strength %s', (strength) => {
    const b = playable();
    b.lasers = [{ pos: { q: 2, r: 2 }, facing: 2, strength }];
    expect(errorsOf(b)).toContain('laser: strength must be ≥ 1');
  });

  it('rejects a pusher off the board, with a bad facing, or with bad registers', () => {
    const off = playable();
    off.pushers = [{ pos: { q: 8, r: 0 }, facing: 2, registers: [1] }];
    expect(errorsOf(off)).toContain('pusher is off the board');

    const facing = playable();
    facing.pushers = [{ pos: { q: 2, r: 2 }, facing: 6 as never, registers: [1] }];
    expect(errorsOf(facing)).toContain(`pusher: facing must be 0${DASH}5`);

    for (const registers of [[], [0, 1], [1, 6], [1.5]]) {
      const b = playable();
      b.pushers = [{ pos: { q: 2, r: 2 }, facing: 2, registers }];
      expect(errorsOf(b), JSON.stringify(registers)).toContain(
        `pusher: needs registers from 1${DASH}5`,
      );
    }
  });

  it('rejects a crusher off the board or with bad registers', () => {
    const off = playable();
    off.crushers = [{ pos: { q: 8, r: 0 }, registers: [1] }];
    expect(errorsOf(off)).toContain('crusher is off the board');

    const regs = playable();
    regs.crushers = [{ pos: { q: 2, r: 2 }, registers: [] }];
    expect(errorsOf(regs)).toContain(`crusher: needs registers from 1${DASH}5`);
  });

  it('rejects a flamer off the board or with bad registers', () => {
    const off = playable();
    off.flamers = [{ pos: { q: 8, r: 0 }, registers: [1] }];
    expect(errorsOf(off)).toContain('flamer is off the board');

    const regs = playable();
    regs.flamers = [{ pos: { q: 2, r: 2 }, registers: [9] }];
    expect(errorsOf(regs)).toContain(`flamer: needs registers from 1${DASH}5`);
  });
});

describe('validateBoard: flags', () => {
  it('rejects a flag overlay off the board', () => {
    const b = playable();
    b.flags = [{ pos: { q: 9, r: 9 }, n: 2 }];
    expect(errorsOf(b)).toContain('flag is off the board');
  });

  it.each([
    ['pit', { kind: 'pit' }],
    ['trapdoor', { kind: 'trapdoor', registers: [1] }],
    ['spawn', { kind: 'spawn', n: 3 }],
    ['checkpoint', { kind: 'checkpoint', n: 5 }],
  ] as [string, HexTileDef][])('rejects a flag overlay standing on a %s', (kind, tile) => {
    const b = playable();
    setTile(b, { q: 2, r: 2 }, tile);
    b.flags = [{ pos: { q: 2, r: 2 }, n: 2 }];
    expect(errorsOf(b)).toContain(`flag 2 can't stand on a ${kind}`);
  });

  it('accepts a flag overlay on a belt, gear or wrench', () => {
    const b = playable();
    setTile(b, { q: 2, r: 2 }, { kind: 'conveyor', dir: 0, express: false });
    setTile(b, { q: 3, r: 2 }, { kind: 'gear', cw: true });
    setTile(b, { q: 4, r: 2 }, { kind: 'wrench' });
    b.flags = [
      { pos: { q: 2, r: 2 }, n: 2 },
      { pos: { q: 3, r: 2 }, n: 3 },
      { pos: { q: 4, r: 2 }, n: 4 },
    ];
    expect(errorsOf(b)).toEqual([]);
  });

  it('needs at least one flag', () => {
    const b = playable();
    setTile(b, { q: 4, r: 1 }, { kind: 'floor' });
    expect(errorsOf(b)).toContain('needs at least one flag');
  });

  it('rejects a flag numbering gap', () => {
    const b = playable();
    setTile(b, { q: 4, r: 1 }, { kind: 'checkpoint', n: 2 });
    expect(errorsOf(b)).toContain('missing flag number 1 (must run 1..1)');
  });

  it('rejects a duplicate flag number, whether tile or overlay', () => {
    const tiles = playable();
    setTile(tiles, { q: 5, r: 1 }, { kind: 'checkpoint', n: 1 });
    expect(errorsOf(tiles)).toContain('duplicate flag number 1');

    const overlay = playable();
    overlay.flags = [{ pos: { q: 2, r: 2 }, n: 1 }];
    expect(errorsOf(overlay)).toContain('duplicate flag number 1');
  });
});

describe('validateBoard: spawns and portals', () => {
  it('rejects fewer than 2 spawns', () => {
    const b = playable();
    setTile(b, { q: 3, r: 5 }, { kind: 'floor' });
    expect(errorsOf(b)).toContain('needs at least 2 spawns');
  });

  it('allows 6 spawns but rejects 7', () => {
    const b = playable();
    [
      { q: 0, r: 4 },
      { q: 2, r: 5 },
      { q: 4, r: 5 },
      { q: 5, r: 5 },
    ].forEach((pos, i) => setTile(b, pos, { kind: 'spawn', n: i + 3 }));
    expect(errorsOf(b)).toEqual([]);
    setTile(b, { q: 0, r: 5 }, { kind: 'spawn', n: 7 });
    expect(errorsOf(b)).toContain('at most 6 spawns');
  });

  it('rejects non-contiguous spawn numbering', () => {
    const b = playable();
    setTile(b, { q: 3, r: 5 }, { kind: 'spawn', n: 3 }); // spawns 1, 3
    expect(errorsOf(b)).toContain('missing spawn number 2 (must run 1..2)');
  });

  it('rejects a duplicate spawn number', () => {
    const b = playable();
    setTile(b, { q: 3, r: 5 }, { kind: 'spawn', n: 1 });
    expect(errorsOf(b)).toContain('duplicate spawn number 1');
    expect(errorsOf(b)).toContain('missing spawn number 2 (must run 1..2)');
  });

  it('rejects an unpaired portal, or three of one colour', () => {
    const lone = playable();
    setTile(lone, { q: 2, r: 2 }, { kind: 'portal', color: 'blue' });
    expect(errorsOf(lone)).toContain('blue portals must come in a pair (found 1)');

    const three = playable();
    setTile(three, { q: 2, r: 2 }, { kind: 'portal', color: 'green' });
    setTile(three, { q: 3, r: 2 }, { kind: 'portal', color: 'green' });
    setTile(three, { q: 4, r: 2 }, { kind: 'portal', color: 'green' });
    expect(errorsOf(three)).toContain('green portals must come in a pair (found 3)');
  });

  it('accepts two pairs of different colours', () => {
    const b = playable();
    setTile(b, { q: 0, r: 2 }, { kind: 'portal', color: 'blue' });
    setTile(b, { q: 1, r: 2 }, { kind: 'portal', color: 'blue' });
    setTile(b, { q: 2, r: 2 }, { kind: 'portal', color: 'orange' });
    setTile(b, { q: 3, r: 2 }, { kind: 'portal', color: 'orange' });
    expect(errorsOf(b)).toEqual([]);
  });
});

describe('walkable', () => {
  it('reaches every cell of an open board', () => {
    const b = axialBoard(4, 4);
    expect(walkable(b, { q: 0, r: 0 }).size).toBe(16);
  });

  it('stops at pits, trap-doors and walls, and never leaves the board', () => {
    const b = axialBoard(5, 5);
    const centre = { q: 2, r: 2 };
    // Ring the centre: four pits, one trap-door, one wall.
    FACINGS.slice(0, 4).forEach((f) => setTile(b, step(centre, f), { kind: 'pit' }));
    setTile(b, step(centre, 4), { kind: 'trapdoor', registers: [1] });
    b.walls.push({ ...centre, side: 5 });
    expect([...walkable(b, centre)]).toEqual([hexKey(centre)]);
    expect(walkable(b, { q: 0, r: 0 }).has(hexKey(centre))).toBe(false);
  });

  it('honours one-way walls in their blocking direction only', () => {
    const b = axialBoard(2, 1); // (0,0) and (1,0): (1,0) is facing 2 of (0,0)
    b.walls.push({ q: 0, r: 0, side: 2, oneWay: 'out' });
    expect(walkable(b, { q: 0, r: 0 }).has('1,0')).toBe(false);
    expect(walkable(b, { q: 1, r: 0 }).has('0,0')).toBe(true);
  });
});

describe('validateBoard: play warnings', () => {
  it('warns about a flag a spawn cannot walk to, once per spawn', () => {
    const b = playable();
    const flag = { q: 4, r: 1 };
    for (const f of FACINGS) setTile(b, step(flag, f), { kind: 'pit' });
    const { errors, warnings } = validateBoard(b);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([
      "flag 1 can't be reached on foot from spawn 1",
      "flag 1 can't be reached on foot from spawn 2",
    ]);
  });

  it('warns about a flag overlay walled off from one spawn only', () => {
    const b = playable();
    setTile(b, { q: 0, r: 0 }, { kind: 'conveyor', dir: 0, express: false });
    b.flags = [{ pos: { q: 0, r: 0 }, n: 2 }];
    // Wall every edge of the overlay cell that leads onto the board.
    for (const f of FACINGS) b.walls.push({ q: 0, r: 0, side: f });
    const warnings = validateBoard(b).warnings;
    expect(warnings).toContain("flag 2 can't be reached on foot from spawn 1");
    expect(warnings).toContain("flag 2 can't be reached on foot from spawn 2");
    expect(warnings.some((w) => w.startsWith('flag 1'))).toBe(false);
  });

  it('warns about each device not standing on floor', () => {
    const b = playable();
    setTile(b, { q: 0, r: 1 }, { kind: 'conveyor', dir: 2, express: false });
    setTile(b, { q: 0, r: 2 }, { kind: 'oil' });
    setTile(b, { q: 0, r: 3 }, { kind: 'gear', cw: true });
    setTile(b, { q: 0, r: 4 }, { kind: 'wrench' });
    b.lasers = [{ pos: { q: 0, r: 1 }, facing: 2, strength: 1 }];
    b.pushers = [{ pos: { q: 0, r: 2 }, facing: 2, registers: [1] }];
    b.crushers = [{ pos: { q: 0, r: 3 }, registers: [2] }];
    b.flamers = [{ pos: { q: 0, r: 4 }, registers: [3] }, { pos: { q: 5, r: 5 }, registers: [3] }];
    expect(validateBoard(b)).toEqual({
      errors: [],
      warnings: [
        'laser (0,1) stands on conveyor, not floor',
        'pusher (0,2) stands on oil, not floor',
        'crusher (0,3) stands on gear, not floor',
        'flamer (0,4) stands on wrench, not floor',
      ],
    });
  });

  it('skips play warnings while the board has errors', () => {
    const b = playable();
    for (const f of FACINGS) setTile(b, step({ q: 4, r: 1 }, f), { kind: 'pit' });
    setTile(b, { q: 3, r: 5 }, { kind: 'floor' }); // drop spawn 2: an error
    expect(validateBoard(b).errors.length).toBeGreaterThan(0);
    expect(validateBoard(b).warnings).toEqual([]);
  });
});
