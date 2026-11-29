import { describe, expect, it } from 'vitest';
import type { Facing, GameState, Hex } from '../types';
import { setTile } from '../board';
import { FACING_VECTORS, FACINGS } from '../hex';
import { axialBoard, card, eventsOf, makeState, prog, racer, racerOf, run } from './helpers';

/** Pull cards out of the shared draw pile so planted/programmed cards keep the deck at 84. */
function takeFromDeck(s: GameState, ...ids: string[]) {
  return ids.map((id) => {
    const i = s.deck.drawPile.findIndex((c) => c.id === id);
    if (i === -1) throw new Error(`${id} not in draw pile`);
    return s.deck.drawPile.splice(i, 1)[0];
  });
}

function totalCards(s: GameState): number {
  const held = s.racers.reduce((n, r) => n + r.lockedRegisters.filter((c) => c !== null).length, 0);
  const inHands = Object.values(s.hands).reduce((n, h) => n + h.length, 0);
  return s.deck.drawPile.length + s.deck.discardPile.length + inHands + held;
}

const CENTER: Hex = { q: 5, r: 5 };
/** The hex `k` steps from the centre of an 11x11 axial board in facing `f`. */
const at = (f: Facing, k: number): Hex => ({
  q: CENTER.q + FACING_VECTORS[f].q * k,
  r: CENTER.r + FACING_VECTORS[f].r * k,
});

describe('board lasers', () => {
  it('hits the first racer in the beam path once per register', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    const s = makeState(b, [racer('a', 3, 5, 0)]);
    const r = run(s); // idles, gets hit 5 times
    expect(racerOf(r, 'a').damage).toBe(5);
    const shots = eventsOf(r.events, 'laser-fired');
    expect(shots.filter((e) => e.source === 'board' && e.hit === 'a')).toHaveLength(5);
    expect(shots[0].path).toEqual([
      { q: 0, r: 5 },
      { q: 1, r: 5 },
      { q: 2, r: 5 },
      { q: 3, r: 5 },
    ]);
    expect(shots[0]).toMatchObject({
      source: 'board',
      origin: { q: 0, r: 5 },
      facing: 2,
      strength: 1,
      hit: 'a',
    });
  });

  it.each(FACINGS)('fires along facing %i; the beam includes its own cell', (f) => {
    const b = axialBoard(11, 11);
    b.lasers = [{ pos: CENTER, facing: f, strength: 1 }];
    // The target faces away along the beam so its own laser hits nothing.
    const s = makeState(b, [racer('a', at(f, 3).q, at(f, 3).r, f)]);
    const r = run(s);
    const shot = eventsOf(r.events, 'laser-fired').find((e) => e.source === 'board')!;
    expect(shot.path).toEqual([at(f, 0), at(f, 1), at(f, 2), at(f, 3)]);
    expect(shot).toMatchObject({ origin: CENTER, facing: f, hit: 'a' });
    expect(racerOf(r, 'a').damage).toBe(5);
  });

  it.each(FACINGS)('facing %i runs to the board edge when nothing is in the way', (f) => {
    const b = axialBoard(11, 11);
    b.lasers = [{ pos: CENTER, facing: f, strength: 1 }];
    const r = run(makeState(b, [racer('a', 0, 0, 3)]));
    const shots = eventsOf(r.events, 'laser-fired').filter((e) => e.source === 'board');
    expect(shots).toHaveLength(5);
    // From the centre every one of the six directions reaches the rim after 5 steps.
    expect(shots[0].path).toEqual([0, 1, 2, 3, 4, 5].map((k) => at(f, k)));
    expect(shots[0].hit).toBeUndefined();
    expect(racerOf(r, 'a').damage).toBe(0);
  });

  it('hits a racer standing on the emitter hex itself', () => {
    const b = axialBoard(6, 6);
    b.lasers = [{ pos: { q: 2, r: 2 }, facing: 2, strength: 1 }];
    const r = run(makeState(b, [racer('a', 2, 2, 0)]));
    const shot = eventsOf(r.events, 'laser-fired')[0];
    expect(shot.path).toEqual([{ q: 2, r: 2 }]);
    expect(shot.hit).toBe('a');
    expect(racerOf(r, 'a').damage).toBe(5);
  });

  it('flies over pits', () => {
    const b = axialBoard(6, 6);
    setTile(b, { q: 2, r: 1 }, { kind: 'pit' });
    b.lasers = [{ pos: { q: 0, r: 1 }, facing: 2, strength: 1 }];
    const r = run(makeState(b, [racer('a', 4, 1, 0)]));
    expect(eventsOf(r.events, 'laser-fired')[0].path).toHaveLength(5);
    expect(racerOf(r, 'a').damage).toBe(5);
  });

  it('is blocked by a wall on the emitter side of an edge', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    b.walls = [{ q: 1, r: 5, side: 2 }];
    const r = run(makeState(b, [racer('a', 3, 5, 0)]));
    expect(racerOf(r, 'a').damage).toBe(0);
    expect(eventsOf(r.events, 'laser-fired')[0].path).toEqual([
      { q: 0, r: 5 },
      { q: 1, r: 5 },
    ]);
  });

  it('is blocked by a wall recorded on the far cell of the same edge', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    b.walls = [{ q: 2, r: 5, side: 5 }]; // west edge of (2,5) == east edge of (1,5)
    const r = run(makeState(b, [racer('a', 3, 5, 0)]));
    expect(racerOf(r, 'a').damage).toBe(0);
    expect(eventsOf(r.events, 'laser-fired')[0].path).toEqual([
      { q: 0, r: 5 },
      { q: 1, r: 5 },
    ]);
  });

  it('a wall on a different edge of the beam hexes does not block it', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    b.walls = [
      { q: 1, r: 5, side: 0 },
      { q: 1, r: 5, side: 3 },
      { q: 2, r: 5, side: 1 },
      { q: 2, r: 5, side: 4 },
    ];
    const r = run(makeState(b, [racer('a', 3, 5, 0)]));
    expect(racerOf(r, 'a').damage).toBe(5);
  });

  describe('one-way walls', () => {
    const laserRow = () => {
      const b = axialBoard(10, 10);
      b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
      return b;
    };

    it("an 'out' wall on the beam's exit side blocks it", () => {
      const b = laserRow();
      b.walls = [{ q: 1, r: 5, side: 2, oneWay: 'out' }];
      const r = run(makeState(b, [racer('a', 3, 5, 0)]));
      expect(racerOf(r, 'a').damage).toBe(0);
    });

    it("an 'in' wall on the far cell's entry side blocks it", () => {
      const b = laserRow();
      b.walls = [{ q: 2, r: 5, side: 5, oneWay: 'in' }];
      const r = run(makeState(b, [racer('a', 3, 5, 0)]));
      expect(racerOf(r, 'a').damage).toBe(0);
    });

    it("an 'in' wall on the emitter's side of the edge lets the beam pass", () => {
      const b = laserRow();
      b.walls = [{ q: 1, r: 5, side: 2, oneWay: 'in' }]; // blocks only entering (1,5) from (2,5)
      const r = run(makeState(b, [racer('a', 3, 5, 0)]));
      expect(racerOf(r, 'a').damage).toBe(5);
    });

    it("an 'out' wall on the far cell's entry side lets the beam pass", () => {
      const b = laserRow();
      b.walls = [{ q: 2, r: 5, side: 5, oneWay: 'out' }]; // blocks only leaving (2,5) westward
      const r = run(makeState(b, [racer('a', 3, 5, 0)]));
      expect(racerOf(r, 'a').damage).toBe(5);
    });
  });

  it('the first racer shields racers behind it', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    const r = run(makeState(b, [racer('a', 2, 5, 0), racer('b', 4, 5, 0)]));
    expect(racerOf(r, 'a').damage).toBe(5);
    expect(racerOf(r, 'b').damage).toBe(0);
  });

  it('two board lasers on one racer stack their damage in the same register', () => {
    const b = axialBoard(10, 10);
    b.lasers = [
      { pos: { q: 0, r: 5 }, facing: 2, strength: 1 },
      { pos: { q: 5, r: 0 }, facing: 3, strength: 1 },
    ];
    const r = run(makeState(b, [racer('a', 5, 5, 0)]));
    // 2 per register: 2, 4, 6, 8, then 10 on register 5 destroys it.
    expect(eventsOf(r.events, 'damage').map((e) => e.total)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(eventsOf(r.events, 'racer-destroyed')).toMatchObject([{ player: 'a', at: { q: 5, r: 5 } }]);
  });
});

describe('racer lasers', () => {
  it('a racer shoots the first racer it faces, 1 damage per register', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [racer('a', 2, 5, 2), racer('b', 5, 5, 0)]);
    const r = run(s);
    expect(racerOf(r, 'b').damage).toBe(5);
    expect(racerOf(r, 'a').damage).toBe(0); // b faces north, never hits a
    const shot = eventsOf(r.events, 'laser-fired').find((e) => e.source === 'racer');
    expect(shot).toMatchObject({
      shooter: 'a',
      hit: 'b',
      origin: { q: 2, r: 5 },
      facing: 2,
      strength: 1,
    });
    expect(shot?.path).toEqual([
      { q: 3, r: 5 },
      { q: 4, r: 5 },
      { q: 5, r: 5 },
    ]);
  });

  it.each(FACINGS)('fires along facing %i and excludes its own hex', (f) => {
    const b = axialBoard(11, 11);
    // b faces the same way as a, so only a's beam connects.
    const s = makeState(b, [racer('a', CENTER.q, CENTER.r, f), racer('b', at(f, 2).q, at(f, 2).r, f)]);
    const r = run(s);
    const shot = eventsOf(r.events, 'laser-fired').find((e) => e.shooter === 'a')!;
    expect(shot.path).toEqual([at(f, 1), at(f, 2)]);
    expect(shot).toMatchObject({ source: 'racer', origin: CENTER, facing: f, hit: 'b', strength: 1 });
    expect(racerOf(r, 'b').damage).toBe(5);
    expect(racerOf(r, 'a').damage).toBe(0);
  });

  it('runs to the board edge when it faces nothing', () => {
    const b = axialBoard(4, 4);
    const r = run(makeState(b, [racer('a', 1, 1, 2)]));
    const shot = eventsOf(r.events, 'laser-fired')[0];
    expect(shot.path).toEqual([
      { q: 2, r: 1 },
      { q: 3, r: 1 },
    ]);
    expect(shot.hit).toBeUndefined();
  });

  it('the first racer shields the one behind it', () => {
    const b = axialBoard(10, 10);
    const r = run(makeState(b, [racer('a', 1, 5, 2), racer('b', 3, 5, 0), racer('c', 5, 5, 0)]));
    expect(racerOf(r, 'b').damage).toBe(5);
    expect(racerOf(r, 'c').damage).toBe(0);
  });

  it('cannot shoot through a wall directly in front of the shooter', () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 2, r: 5, side: 2 }];
    const r = run(makeState(b, [racer('a', 2, 5, 2), racer('b', 5, 5, 0)]));
    expect(racerOf(r, 'b').damage).toBe(0);
  });

  it('is blocked by a wall recorded on the far cell, in a diagonal direction', () => {
    const b = axialBoard(10, 10);
    // a fires facing 1 (+1,-1) from (2,5); wall on the SW edge (side 4) of (3,4).
    b.walls = [{ q: 3, r: 4, side: 4 }];
    const r = run(makeState(b, [racer('a', 2, 5, 1), racer('b', 4, 3, 0)]));
    expect(racerOf(r, 'b').damage).toBe(0);
    const shot = eventsOf(r.events, 'laser-fired').find((e) => e.shooter === 'a')!;
    expect(shot.path).toEqual([]);
  });

  it("a one-way 'out' wall blocks a shot leaving its cell; 'in' does not", () => {
    const blocked = axialBoard(10, 10);
    blocked.walls = [{ q: 2, r: 5, side: 2, oneWay: 'out' }];
    const r1 = run(makeState(blocked, [racer('a', 2, 5, 2), racer('b', 5, 5, 0)]));
    expect(racerOf(r1, 'b').damage).toBe(0);

    const open = axialBoard(10, 10);
    open.walls = [{ q: 2, r: 5, side: 2, oneWay: 'in' }];
    const r2 = run(makeState(open, [racer('a', 2, 5, 2), racer('b', 5, 5, 0)]));
    expect(racerOf(r2, 'b').damage).toBe(5);
  });

  it("a one-way 'in' wall on the target's cell blocks the shot entering it", () => {
    const b = axialBoard(10, 10);
    b.walls = [{ q: 5, r: 5, side: 5, oneWay: 'in' }];
    const r = run(makeState(b, [racer('a', 2, 5, 2), racer('b', 5, 5, 0)]));
    expect(racerOf(r, 'b').damage).toBe(0);
    expect(eventsOf(r.events, 'laser-fired').find((e) => e.shooter === 'a')!.path).toEqual([
      { q: 3, r: 5 },
      { q: 4, r: 5 },
    ]);
  });
});

describe('damage, locked registers, destruction', () => {
  it('locks registers from 5 downward with the card programmed this turn', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 5 }];
    const s = makeState(b, [racer('a', 5, 5, 0)]);
    const [step1, moveCard] = takeFromDeck(s, 'move1-490', 'move3-800');
    // reg 1: idle in the beam -> 5 damage -> register 5 locks holding move3.
    // reg 2: step north out of the beam row. reg 5: the locked move3 executes.
    const r = run(s, { a: prog(null, step1, null, null, moveCard) });
    expect(eventsOf(r.events, 'register-locked')).toEqual([
      { type: 'register-locked', player: 'a', register: 5, card: moveCard },
    ]);
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 1 }); // (5,4) + move3 north
    expect(racerOf(r, 'a').damage).toBe(5);
    expect(racerOf(r, 'a').lockedRegisters[4]).toMatchObject({ id: 'move3-800' });
    expect(r.state.deck.discardPile.some((c) => c.id === 'move3-800')).toBe(false);
    expect(totalCards(r.state)).toBe(84);
  });

  it('each further point of damage locks the next register down, with that slot\'s card', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    const s = makeState(b, [racer('a', 5, 5, 0, { damage: 4 })]);
    // Turn cards keep the racer on its square, inside the beam, all turn.
    const cards = takeFromDeck(s, 'softRight-80', 'softRight-100', 'hardRight-120', 'softRight-140', 'softRight-160');
    const r = run(s, { a: prog(...cards) });
    // Hits land at the end of registers 1..5: 5,6,7,8,9 -> locks 5,4,3,2,1.
    expect(eventsOf(r.events, 'register-locked')).toEqual([
      { type: 'register-locked', player: 'a', register: 5, card: cards[4] },
      { type: 'register-locked', player: 'a', register: 4, card: cards[3] },
      { type: 'register-locked', player: 'a', register: 3, card: cards[2] },
      { type: 'register-locked', player: 'a', register: 2, card: cards[1] },
      { type: 'register-locked', player: 'a', register: 1, card: cards[0] },
    ]);
    expect(racerOf(r, 'a').damage).toBe(9);
    expect(racerOf(r, 'a').lockedRegisters).toEqual(cards);
    expect(r.state.hands['a']).toEqual([]); // 9 - 9
    expect(totalCards(r.state)).toBe(84);
  });

  it('a previously locked card executes instead of the program slot', () => {
    const b = axialBoard(10, 10);
    const s = makeState(b, [
      racer('a', 5, 5, 0, {
        damage: 5,
        lockedRegisters: [null, null, null, null, card('move1', 500)],
      }),
    ]);
    takeFromDeck(s, 'move1-500');
    const r = run(s); // program slots all null; locked reg 5 still fires
    expect(racerOf(r, 'a').pos).toEqual({ q: 5, r: 4 });
    expect(eventsOf(r.events, 'card-revealed')).toMatchObject([
      { player: 'a', register: 5, card: { id: 'move1-500' } },
    ]);
    // still damaged, so the card stays locked (not discarded)
    expect(racerOf(r, 'a').lockedRegisters[4]).toMatchObject({ id: 'move1-500' });
    expect(totalCards(r.state)).toBe(84);
  });

  it('damage 5 leaves a 4-card hand next turn', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    const r = run(makeState(b, [racer('a', 3, 5, 0)]));
    expect(racerOf(r, 'a').damage).toBe(5);
    expect(r.state.hands['a']).toHaveLength(4);
  });

  it('a strength-3 laser: damage totals 3, 6, 9, then destruction on register 4', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 3 }];
    const r = run(makeState(b, [racer('a', 5, 5, 0)]));
    expect(eventsOf(r.events, 'damage')).toEqual([
      { type: 'damage', player: 'a', amount: 3, total: 3 },
      { type: 'damage', player: 'a', amount: 3, total: 6 },
      { type: 'damage', player: 'a', amount: 3, total: 9 },
      { type: 'damage', player: 'a', amount: 3, total: 10 }, // clamped at 10
    ]);
    // 6 locks registers 5 and 4; 9 locks 3, 2 and 1 (all empty: the racer idled).
    expect(eventsOf(r.events, 'register-locked').map((e) => [e.register, e.card])).toEqual([
      [5, null],
      [4, null],
      [3, null],
      [2, null],
      [1, null],
    ]);
    expect(eventsOf(r.events, 'racer-destroyed')).toHaveLength(1);
    const shots = eventsOf(r.events, 'laser-fired').filter((e) => e.source === 'board');
    expect(shots.filter((e) => e.hit === 'a')).toHaveLength(4);
    expect(shots[0].strength).toBe(3);
  });

  it('10 damage destroys the racer; it respawns with 2 damage, clean registers and a 7-card hand', () => {
    const b = axialBoard(10, 10);
    b.lasers = [{ pos: { q: 0, r: 5 }, facing: 2, strength: 1 }];
    const s = makeState(b, [
      // damage 9 -> all registers locked; 1-4 locked empty, register 5 still
      // holds a card that must be wiped (to the discard) by destruction
      racer('a', 3, 5, 0, {
        damage: 9,
        lockedRegisters: [null, null, null, null, card('move1', 490)],
      }),
    ]);
    takeFromDeck(s, 'move1-490');
    const r = run(s);
    expect(eventsOf(r.events, 'racer-destroyed')).toEqual([
      { type: 'racer-destroyed', player: 'a', at: { q: 3, r: 5 } },
    ]);
    expect(eventsOf(r.events, 'life-lost')).toEqual([
      { type: 'life-lost', player: 'a', remaining: 2 },
    ]);
    expect(eventsOf(r.events, 'racer-respawned')).toEqual([
      { type: 'racer-respawned', player: 'a', pos: { q: 3, r: 5 }, facing: 0 },
    ]);
    const a = racerOf(r, 'a');
    expect(a.damage).toBe(2);
    expect(a.lives).toBe(2);
    expect(a.destroyed).toBe(false);
    expect(a.pos).toEqual({ q: 3, r: 5 }); // archive
    expect(a.lockedRegisters).toEqual([null, null, null, null, null]);
    expect(r.state.hands['a']).toHaveLength(7);
    expect(r.state.deck.discardPile.some((c) => c.id === 'move1-490')).toBe(true);
    expect(totalCards(r.state)).toBe(84);
  });
});
