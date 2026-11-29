import { describe, expect, it } from 'vitest';
import type { Facing, HexBoardDef } from '../types';
import type { RacerId } from '../racers';
import { createGame } from '../setup';
import { axialBoard, card, eventsOf, makeState, racer, racerOf, run } from './helpers';
import type { TurnResult } from '../execute';

const board = () => axialBoard(10, 10);

/** Racers fire at the end of every register; these are the shots fired BY one. */
const shotsBy = (result: TurnResult, player: string) =>
  eventsOf(result.events, 'laser-fired').filter(
    (e) => e.source === 'racer' && e.shooter === player,
  );

/** Damage events carrying a `source` (racer traits / environment), not blowgun hits. */
const sourced = (result: TurnResult, source: string) =>
  eventsOf(result.events, 'damage').filter((e) => e.source === source);

/** Player order in which register 1's cards were revealed. */
const revealOrder = (result: TurnResult) =>
  eventsOf(result.events, 'card-revealed')
    .filter((e) => e.register === 1)
    .map((e) => e.player);

/**
 * Two racers face each other on row 5 with one empty hex (3,5) between them
 * and both play a Move 1. Whoever acts FIRST steps into (3,5); whoever acts
 * second steps into it too, shoving the first back — so the LAST actor ends on
 * (3,5), which makes the acting order visible in the final positions.
 */
function headOn(
  aSpecies: RacerId | undefined,
  aCardPriority: number,
  bSpecies: RacerId | undefined,
  bCardPriority: number,
  startPlayerIndex = 0,
  bType: 'move1' | 'move2' = 'move1',
): TurnResult {
  const s = makeState(board(), [
    racer('a', 2, 5, 2, aSpecies ? { species: aSpecies } : {}),
    racer('b', 4, 5, 5, bSpecies ? { species: bSpecies } : {}),
  ]);
  s.startPlayerIndex = startPlayerIndex;
  return run(s, {
    a: [card('move1', aCardPriority)],
    b: [card(bType, bCardPriority)],
  });
}

describe('Otter', () => {
  const startInWater = (species?: RacerId) => {
    const b = board();
    b.cells['2,5'] = { kind: 'water' };
    const s = makeState(b, [racer('a', 2, 5, 2, species ? { species } : {})]);
    return run(s, { a: [card('move3', 800)] });
  };

  it('a card begun in water moves its full value (swimmer)', () => {
    const r = startInWater('otter');
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(3);
  });

  it('control: a plain racer begun in water moves one hex less', () => {
    const r = startInWater();
    expect(racerOf(r, 'a').pos).toEqual({ q: 4, r: 5 });
    expect(eventsOf(r.events, 'racer-moved')).toHaveLength(2);
  });

  // Belt at (2,5) carries east onto a belt at (3,5) pointing another way.
  const beltBend = (destDir: Facing, species?: RacerId) => {
    const b = board();
    b.cells['2,5'] = { kind: 'conveyor', dir: 2, express: false };
    b.cells['3,5'] = { kind: 'conveyor', dir: destDir, express: false };
    const s = makeState(b, [racer('a', 2, 5, 2, species ? { species } : {})]);
    return run(s, {});
  };

  it.each([
    [3, '60 degree'],
    [4, '120 degree'],
  ] as [Facing, string][])('a %i-facing belt bend (%s) does not turn a swimmer', (destDir) => {
    const r = beltBend(destDir, 'otter');
    expect(eventsOf(r.events, 'conveyor-rotated')).toEqual([]);
    expect(racerOf(r, 'a').facing).toBe(2);
    // it was still carried
    expect(eventsOf(r.events, 'conveyor-moved')[0]).toMatchObject({
      from: { q: 2, r: 5 },
      to: { q: 3, r: 5 },
    });
  });

  it.each([
    [3, '60 degree'],
    [4, '120 degree'],
  ] as [Facing, string][])('control: a plain racer is turned by a %i-facing belt bend (%s)', (destDir) => {
    const r = beltBend(destDir);
    const rotated = eventsOf(r.events, 'conveyor-rotated');
    expect(rotated).toHaveLength(1);
    expect(rotated[0]).toMatchObject({ player: 'a', from: 2, to: destDir });
    expect(racerOf(r, 'a').facing).toBe(destDir);
  });

  const shootAt = (distance: number, species?: RacerId) => {
    const s = makeState(board(), [
      racer('a', 0, 5, 2, species ? { species } : {}),
      racer('b', distance, 5, 2), // faces away, so it shoots nothing
    ]);
    return run(s, {});
  };

  it('blowgun hits a target 3 hexes away', () => {
    const r = shootAt(3, 'otter');
    const shots = shotsBy(r, 'a');
    expect(shots).toHaveLength(5);
    expect(shots[0].hit).toBe('b');
    expect(shots[0].path).toEqual([
      { q: 1, r: 5 },
      { q: 2, r: 5 },
      { q: 3, r: 5 },
    ]);
    expect(eventsOf(r.events, 'damage').filter((e) => e.player === 'b')[0].amount).toBe(1);
  });

  it('blowgun misses a target 4 hexes away (path stops at 3 hexes)', () => {
    const r = shootAt(4, 'otter');
    const shots = shotsBy(r, 'a');
    expect(shots).toHaveLength(5);
    for (const shot of shots) {
      expect(shot.hit).toBeUndefined();
      expect(shot.path).toEqual([
        { q: 1, r: 5 },
        { q: 2, r: 5 },
        { q: 3, r: 5 },
      ]);
    }
    expect(eventsOf(r.events, 'damage')).toEqual([]);
  });

  it('control: a plain racer hits a target 4 hexes away', () => {
    const r = shootAt(4);
    const shots = shotsBy(r, 'a');
    expect(shots[0].hit).toBe('b');
    expect(shots[0].path).toHaveLength(4);
    expect(eventsOf(r.events, 'damage').length).toBeGreaterThan(0);
  });
});

describe('Mole', () => {
  const intoPit = (species?: RacerId) => {
    const b = board();
    b.cells['3,5'] = { kind: 'pit' };
    const s = makeState(b, [racer('a', 2, 5, 2, species ? { species } : {})]);
    return run(s, { a: [card('move1', 500)] });
  };

  it('falling in a pit costs no life, and it respawns at its archive with 2 damage', () => {
    const r = intoPit('mole');
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'a', cause: 'pit', at: { q: 3, r: 5 } },
    ]);
    expect(eventsOf(r.events, 'life-lost')).toEqual([]);
    expect(eventsOf(r.events, 'racer-respawned')).toEqual([
      { type: 'racer-respawned', player: 'a', pos: { q: 2, r: 5 }, facing: 0 },
    ]);
    const a = racerOf(r, 'a');
    expect(a.lives).toBe(3);
    expect(a.damage).toBe(2);
    expect(a.destroyed).toBe(false);
    expect(a.pos).toEqual({ q: 2, r: 5 });
  });

  it('control: a plain racer loses a life in the same pit', () => {
    const r = intoPit();
    expect(eventsOf(r.events, 'racer-fell')).toHaveLength(1);
    expect(eventsOf(r.events, 'life-lost')).toEqual([
      { type: 'life-lost', player: 'a', remaining: 2 },
    ]);
    expect(racerOf(r, 'a').lives).toBe(2);
    expect(eventsOf(r.events, 'racer-respawned')).toHaveLength(1);
    expect(racerOf(r, 'a').damage).toBe(2);
  });

  it('falling off the board edge still costs a life', () => {
    const s = makeState(board(), [racer('a', 9, 5, 2, { species: 'mole' })]);
    const r = run(s, { a: [card('move1', 500)] });
    expect(eventsOf(r.events, 'racer-fell')).toEqual([
      { type: 'racer-fell', player: 'a', cause: 'edge', at: { q: 9, r: 5 } },
    ]);
    expect(eventsOf(r.events, 'life-lost')).toEqual([
      { type: 'life-lost', player: 'a', remaining: 2 },
    ]);
    expect(racerOf(r, 'a').lives).toBe(2);
  });

  const shootAt = (distance: number, species?: RacerId) => {
    const s = makeState(board(), [
      racer('a', 0, 5, 2, species ? { species } : {}),
      racer('b', distance, 5, 2), // faces away
    ]);
    return run(s, {});
  };

  it('blowgun hits the adjacent hex', () => {
    const r = shootAt(1, 'mole');
    const shots = shotsBy(r, 'a');
    expect(shots[0].hit).toBe('b');
    expect(shots[0].path).toEqual([{ q: 1, r: 5 }]);
    expect(eventsOf(r.events, 'damage').filter((e) => e.player === 'b')).not.toHaveLength(0);
  });

  it('blowgun does not hit a target 2 hexes away', () => {
    const r = shootAt(2, 'mole');
    for (const shot of shotsBy(r, 'a')) {
      expect(shot.hit).toBeUndefined();
      expect(shot.path).toEqual([{ q: 1, r: 5 }]);
    }
    expect(eventsOf(r.events, 'damage')).toEqual([]);
  });

  it('control: a plain racer hits a target 2 hexes away', () => {
    const r = shootAt(2);
    expect(shotsBy(r, 'a')[0].hit).toBe('b');
    expect(eventsOf(r.events, 'damage').length).toBeGreaterThan(0);
  });
});

describe('Hedgehog', () => {
  /** a (plain) at (2,5) shoves X at (3,5) with a Move 1; X faces away. */
  const shove = (target?: RacerId, type: 'move1' | 'move3' = 'move1') => {
    const s = makeState(board(), [
      racer('a', 2, 5, 2),
      racer('b', 3, 5, 2, target ? { species: target } : {}),
    ]);
    return run(s, { a: [card(type, 700)] });
  };

  it('a racer that shoves it takes 1 damage with source spines', () => {
    const r = shove('hedgehog');
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
    expect(sourced(r, 'spines')).toEqual([
      { type: 'damage', player: 'a', amount: 1, total: 1, source: 'spines' },
    ]);
    // a took nothing else: the hedgehog's blowgun points away
    expect(eventsOf(r.events, 'damage').filter((e) => e.player === 'a')).toHaveLength(1);
  });

  it('control: shoving a plain racer costs the shover nothing', () => {
    const r = shove();
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
    expect(sourced(r, 'spines')).toEqual([]);
    expect(eventsOf(r.events, 'damage').filter((e) => e.player === 'a')).toEqual([]);
  });

  it('pricks once per card even when a Move 3 pushes it 3 hexes', () => {
    const r = shove('hedgehog', 'move3');
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 6, r: 5 });
    expect(eventsOf(r.events, 'racer-moved').filter((e) => e.player === 'b')).toHaveLength(3);
    expect(sourced(r, 'spines')).toEqual([
      { type: 'damage', player: 'a', amount: 1, total: 1, source: 'spines' },
    ]);
  });

  it('in a chain A -> B -> Hedgehog, B (pressed against it) takes the damage, not A', () => {
    const s = makeState(board(), [
      racer('a', 1, 5, 2),
      racer('b', 2, 5, 2),
      racer('h', 3, 5, 2, { species: 'hedgehog' }),
    ]);
    const r = run(s, { a: [card('move1', 700)] });
    expect(racerOf(r, 'a').pos).toEqual({ q: 2, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'h').pos).toEqual({ q: 4, r: 5 });
    expect(sourced(r, 'spines')).toEqual([
      { type: 'damage', player: 'b', amount: 1, total: 1, source: 'spines' },
    ]);
  });

  it('its card acts as if 100 lower: hedgehog 600 loses to plain 550', () => {
    const r = headOn(undefined, 550, 'hedgehog', 600);
    expect(revealOrder(r)).toEqual(['a', 'b']);
    // a acted first (to 3,5); the hedgehog then shoved it back and took 3,5
    expect(racerOf(r, 'a').pos).toEqual({ q: 2, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 3, r: 5 });
  });

  it('card-revealed still shows the printed priority (600)', () => {
    const r = headOn(undefined, 550, 'hedgehog', 600);
    const revealed = eventsOf(r.events, 'card-revealed').filter((e) => e.player === 'b');
    expect(revealed[0].card).toEqual({ id: 'move1-600', type: 'move1', priority: 600 });
  });

  it('control: a plain racer with priority 600 acts before plain 550', () => {
    const r = headOn(undefined, 550, undefined, 600);
    expect(revealOrder(r)).toEqual(['b', 'a']);
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
  });
});

describe('Fox', () => {
  it('priority 500 acts before a plain 540', () => {
    const r = headOn(undefined, 540, 'fox', 500);
    expect(revealOrder(r)).toEqual(['b', 'a']);
    // fox first (to 3,5), then a shoves it back and takes 3,5
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
  });

  it('priority 500 acts after a plain 560', () => {
    const r = headOn(undefined, 560, 'fox', 500);
    expect(revealOrder(r)).toEqual(['a', 'b']);
    expect(racerOf(r, 'a').pos).toEqual({ q: 2, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 3, r: 5 });
  });

  it('control: a plain 500 acts after a plain 540', () => {
    const r = headOn(undefined, 540, undefined, 500);
    expect(revealOrder(r)).toEqual(['a', 'b']);
    expect(racerOf(r, 'a').pos).toEqual({ q: 2, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 3, r: 5 });
  });

  it('wins a tie (fox 500 vs plain 550) even in seat 1 with startPlayerIndex 0', () => {
    const r = headOn(undefined, 550, 'fox', 500, 0);
    expect(revealOrder(r)).toEqual(['b', 'a']);
    expect(racerOf(r, 'a').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'b').pos).toEqual({ q: 4, r: 5 });
  });

  it('control: a plain racer in seat 1 loses the same tie to seat order', () => {
    // b plays Move 2 at 550 so its card id differs from a's; priorities tie.
    const r = headOn(undefined, 550, undefined, 550, 0, 'move2');
    expect(revealOrder(r)).toEqual(['a', 'b']);
  });

  const onTile = (tile: HexBoardDef['cells'][string], species?: RacerId) => {
    const b = board();
    b.cells['2,5'] = tile;
    b.cells['8,8'] = { kind: 'checkpoint', n: 2 }; // keeps the game from ending on flag 1
    const s = makeState(
      b,
      [
        racer('a', 2, 5, 2, {
          damage: 3,
          archive: { q: 1, r: 1 },
          ...(species ? { species } : {}),
        }),
      ],
    );
    return run(s, {});
  };

  it('ending the turn on a wrench heals nothing but still moves the archive', () => {
    const r = onTile({ kind: 'wrench' }, 'fox');
    expect(eventsOf(r.events, 'repair')).toEqual([]);
    expect(racerOf(r, 'a').damage).toBe(3);
    expect(racerOf(r, 'a').archive).toEqual({ q: 2, r: 5 });
  });

  it('control: a plain racer on a wrench heals 1 and moves its archive', () => {
    const r = onTile({ kind: 'wrench' });
    expect(eventsOf(r.events, 'repair')).toEqual([
      { type: 'repair', player: 'a', amount: 1, total: 2 },
    ]);
    expect(racerOf(r, 'a').damage).toBe(2);
    expect(racerOf(r, 'a').archive).toEqual({ q: 2, r: 5 });
  });

  it('a checkpoint heals it 1 as normal', () => {
    const r = onTile({ kind: 'checkpoint', n: 1 }, 'fox');
    expect(eventsOf(r.events, 'repair')).toEqual([
      { type: 'repair', player: 'a', amount: 1, total: 2 },
    ]);
    expect(racerOf(r, 'a').damage).toBe(2);
    expect(racerOf(r, 'a').archive).toEqual({ q: 2, r: 5 });
  });
});

describe('Shrew', () => {
  const shootAt = (species?: RacerId) => {
    const s = makeState(board(), [
      racer('a', 0, 5, 2, species ? { species } : {}),
      racer('b', 3, 5, 2), // faces away
    ]);
    return run(s, {});
  };

  it('its blowgun hit has strength 2 and deals a damage event of amount 2', () => {
    const r = shootAt('shrew');
    const shots = shotsBy(r, 'a');
    expect(shots[0].strength).toBe(2);
    expect(shots[0].hit).toBe('b');
    const hits = eventsOf(r.events, 'damage').filter((e) => e.player === 'b');
    expect(hits[0]).toEqual({ type: 'damage', player: 'b', amount: 2, total: 2 });
  });

  it('control: a plain racer shoots strength 1 for a damage event of amount 1', () => {
    const r = shootAt();
    expect(shotsBy(r, 'a')[0].strength).toBe(1);
    const hits = eventsOf(r.events, 'damage').filter((e) => e.player === 'b');
    expect(hits[0]).toEqual({ type: 'damage', player: 'b', amount: 1, total: 1 });
  });

  it('createGame gives a shrew 2 lives and plain racers 3', () => {
    const b = axialBoard(5, 5);
    b.cells['0,0'] = { kind: 'spawn', n: 1 };
    b.cells['1,0'] = { kind: 'spawn', n: 2 };
    const g = createGame(b, ['a', 'b'], 1, ['shrew', undefined]);
    expect(g.racers.find((x) => x.player === 'a')!.lives).toBe(2);
    expect(g.racers.find((x) => x.player === 'b')!.lives).toBe(3);
  });
});

describe('Stoat', () => {
  /** s at (1,5) with Move 1/3 shoving victims on (2,5), (3,5)...; all face east. */
  const bully = (type: 'move1' | 'move3', victims: number, species?: RacerId) => {
    const racers = [racer('s', 1, 5, 2, species ? { species } : {})];
    for (let i = 0; i < victims; i++) racers.push(racer(`v${i + 1}`, 2 + i, 5, 2));
    return run(makeState(board(), racers), { s: [card(type, 700)] });
  };

  it('a racer it shoves takes 1 damage with source bully', () => {
    const r = bully('move1', 1, 'stoat');
    expect(racerOf(r, 's').pos).toEqual({ q: 2, r: 5 });
    expect(racerOf(r, 'v1').pos).toEqual({ q: 3, r: 5 });
    expect(sourced(r, 'bully')).toEqual([
      { type: 'damage', player: 'v1', amount: 1, total: 1, source: 'bully' },
    ]);
  });

  it('control: a plain racer shoving causes no bully damage', () => {
    const r = bully('move1', 1);
    expect(racerOf(r, 'v1').pos).toEqual({ q: 3, r: 5 });
    expect(sourced(r, 'bully')).toEqual([]);
  });

  it('a Move 3 pushing a victim three hexes deals only 1 bully damage', () => {
    const r = bully('move3', 1, 'stoat');
    expect(racerOf(r, 's').pos).toEqual({ q: 4, r: 5 });
    expect(racerOf(r, 'v1').pos).toEqual({ q: 5, r: 5 });
    expect(eventsOf(r.events, 'racer-moved').filter((e) => e.player === 'v1')).toHaveLength(3);
    expect(sourced(r, 'bully')).toEqual([
      { type: 'damage', player: 'v1', amount: 1, total: 1, source: 'bully' },
    ]);
  });

  it('a chain of two victims: each takes 1', () => {
    const r = bully('move1', 2, 'stoat');
    expect(racerOf(r, 'v1').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'v2').pos).toEqual({ q: 4, r: 5 });
    const hurt = sourced(r, 'bully');
    expect(hurt).toHaveLength(2);
    expect(hurt.map((e) => e.player).sort()).toEqual(['v1', 'v2']);
    for (const e of hurt) expect(e).toMatchObject({ amount: 1, total: 1, source: 'bully' });
  });

  it('pushed into someone by another racer (middle of a chain): no bully damage', () => {
    const s = makeState(board(), [
      racer('p', 1, 5, 2),
      racer('s', 2, 5, 2, { species: 'stoat' }),
      racer('v', 3, 5, 2),
    ]);
    const r = run(s, { p: [card('move1', 700)] });
    expect(racerOf(r, 'p').pos).toEqual({ q: 2, r: 5 });
    expect(racerOf(r, 's').pos).toEqual({ q: 3, r: 5 });
    expect(racerOf(r, 'v').pos).toEqual({ q: 4, r: 5 });
    expect(sourced(r, 'bully')).toEqual([]);
  });

  /** A racer on (5,5) at damage 7 takes laser hits from (5,0); a Move 1 on register 2 steps out of the beam. */
  const laserHit = (strength: number, species?: RacerId) => {
    const b = board();
    b.lasers = [{ pos: { q: 5, r: 0 }, facing: 3, strength }];
    const s = makeState(b, [racer('a', 5, 5, 2, { damage: 7, ...(species ? { species } : {}) })]);
    return run(s, { a: [null, card('move1', 500)] });
  };

  it('is destroyed at 8 damage (racer-destroyed and life-lost)', () => {
    const r = laserHit(1, 'stoat');
    expect(eventsOf(r.events, 'damage')).toEqual([{ type: 'damage', player: 'a', amount: 1, total: 8 }]);
    expect(eventsOf(r.events, 'racer-destroyed')).toEqual([
      { type: 'racer-destroyed', player: 'a', at: { q: 5, r: 5 } },
    ]);
    expect(eventsOf(r.events, 'life-lost')).toEqual([
      { type: 'life-lost', player: 'a', remaining: 2 },
    ]);
  });

  it('control: a plain racer at 8 damage survives', () => {
    const r = laserHit(1);
    expect(eventsOf(r.events, 'damage')).toEqual([{ type: 'damage', player: 'a', amount: 1, total: 8 }]);
    expect(eventsOf(r.events, 'racer-destroyed')).toEqual([]);
    expect(eventsOf(r.events, 'life-lost')).toEqual([]);
    const a = racerOf(r, 'a');
    expect(a.damage).toBe(8);
    expect(a.lives).toBe(3);
    expect(a.pos).toEqual({ q: 6, r: 5 }); // stepped out of the beam on register 2
  });

  it('damage never exceeds 8: a strength-3 hit at 7 totals 8', () => {
    const r = laserHit(3, 'stoat');
    expect(eventsOf(r.events, 'damage')).toEqual([{ type: 'damage', player: 'a', amount: 3, total: 8 }]);
    expect(eventsOf(r.events, 'racer-destroyed')).toHaveLength(1);
  });

  it('control: the same hit on a plain racer totals 10', () => {
    const r = laserHit(3);
    expect(eventsOf(r.events, 'damage')).toEqual([{ type: 'damage', player: 'a', amount: 3, total: 10 }]);
    expect(eventsOf(r.events, 'racer-destroyed')).toHaveLength(1);
  });
});
