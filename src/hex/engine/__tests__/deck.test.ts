import { describe, expect, it } from 'vitest';
import {
  buildDeck,
  dealHands,
  discardHand,
  drawCards,
  handSize,
  isRegisterLocked,
  lockedRegisterCount,
} from '../deck';
import { createGame } from '../setup';
import { executeTurn } from '../execute';
import { FIRST_MEADOW } from '../boards';
import { createRng, shuffle } from '../../../engine/rng';
import type { Card, CardType, GameState, PlayerId, Program } from '../types';
import { axialBoard, makeState, naiveProgram, racer } from './helpers';

const range = (start: number, end: number, step: number): number[] => {
  const out: number[] = [];
  for (let p = start; p <= end; p += step) out.push(p);
  return out;
};

describe('deck composition', () => {
  const deck = buildDeck();
  const ofType = (type: CardType) => deck.filter((c) => c.type === type);

  it('builds 84 cards with unique ids and priorities 10..840 step 10', () => {
    expect(deck).toHaveLength(84);
    expect(new Set(deck.map((c) => c.id)).size).toBe(84);
    expect(deck.map((c) => c.priority)).toEqual(range(10, 840, 10));
  });

  it('is returned sorted ascending by priority', () => {
    const priorities = deck.map((c) => c.priority);
    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
  });

  it('ids read type-priority', () => {
    for (const c of deck) expect(c.id).toBe(`${c.type}-${c.priority}`);
  });

  it('has the right count of each card type', () => {
    expect(ofType('aboutFace')).toHaveLength(6);
    expect(ofType('softLeft')).toHaveLength(12);
    expect(ofType('hardLeft')).toHaveLength(6);
    expect(ofType('softRight')).toHaveLength(12);
    expect(ofType('hardRight')).toHaveLength(6);
    expect(ofType('backUp')).toHaveLength(6);
    expect(ofType('move1')).toHaveLength(18);
    expect(ofType('move2')).toHaveLength(12);
    expect(ofType('move3')).toHaveLength(6);
  });

  it('puts every type on its priority band', () => {
    expect(ofType('aboutFace').map((c) => c.priority)).toEqual(range(10, 60, 10));
    expect(ofType('backUp').map((c) => c.priority)).toEqual(range(430, 480, 10));
    expect(ofType('move1').map((c) => c.priority)).toEqual(range(490, 660, 10));
    expect(ofType('move2').map((c) => c.priority)).toEqual(range(670, 780, 10));
    expect(ofType('move3').map((c) => c.priority)).toEqual(range(790, 840, 10));
  });

  it('interleaves left turns on 70, 90 .. 410 as soft, soft, hard', () => {
    const lefts = deck.filter((c) => c.type === 'softLeft' || c.type === 'hardLeft');
    expect(lefts.map((c) => c.priority)).toEqual(range(70, 410, 20));
    expect(lefts.map((c) => c.type)).toEqual(
      Array.from({ length: 18 }, (_, i) => (i % 3 === 2 ? 'hardLeft' : 'softLeft')),
    );
    expect(ofType('hardLeft').map((c) => c.priority)).toEqual([110, 170, 230, 290, 350, 410]);
  });

  it('interleaves right turns on 80, 100 .. 420 as soft, soft, hard', () => {
    const rights = deck.filter((c) => c.type === 'softRight' || c.type === 'hardRight');
    expect(rights.map((c) => c.priority)).toEqual(range(80, 420, 20));
    expect(rights.map((c) => c.type)).toEqual(
      Array.from({ length: 18 }, (_, i) => (i % 3 === 2 ? 'hardRight' : 'softRight')),
    );
    expect(ofType('hardRight').map((c) => c.priority)).toEqual([120, 180, 240, 300, 360, 420]);
  });

  it('left and right priorities never collide and alternate left, right up the ladder', () => {
    const turns = deck.filter((c) => /Left|Right/.test(c.type));
    expect(turns).toHaveLength(36);
    turns.forEach((c, i) => {
      expect(c.type.endsWith(i % 2 === 0 ? 'Left' : 'Right'), `${c.id} at slot ${i}`).toBe(true);
    });
  });

  it('is a fresh array each call (callers may mutate it)', () => {
    const a = buildDeck();
    a.pop();
    expect(buildDeck()).toHaveLength(84);
  });
});

describe('register locking and hand size', () => {
  it('lockedRegisterCount grows from damage 5 and caps at 5', () => {
    expect([0, 1, 4, 5, 6, 7, 8, 9, 10, 12].map(lockedRegisterCount)).toEqual([
      0, 0, 0, 1, 2, 3, 4, 5, 5, 5,
    ]);
  });

  it('locks registers from 5 downward as damage climbs past 4', () => {
    expect(isRegisterLocked(4, 5)).toBe(false);
    expect(isRegisterLocked(5, 5)).toBe(true);
    expect(isRegisterLocked(5, 4)).toBe(false);
    expect(isRegisterLocked(6, 4)).toBe(true);
    expect(isRegisterLocked(6, 3)).toBe(false);
    expect(isRegisterLocked(8, 1)).toBe(false); // damage 8 locks registers 2-5
    expect(isRegisterLocked(8, 2)).toBe(true);
    expect(isRegisterLocked(9, 1)).toBe(true);
  });

  it('isRegisterLocked agrees with lockedRegisterCount at every damage level', () => {
    for (let damage = 0; damage <= 10; damage++) {
      const locked = [1, 2, 3, 4, 5].filter((r) => isRegisterLocked(damage, r));
      expect(locked, `damage ${damage}`).toHaveLength(lockedRegisterCount(damage));
      // always the top end of the track
      locked.forEach((r, i) => expect(r).toBe(5 - locked.length + 1 + i));
    }
  });

  it('hand size is 9 - damage, floor 0', () => {
    expect(handSize(0)).toBe(9);
    expect(handSize(4)).toBe(5);
    expect(handSize(9)).toBe(0);
    expect(handSize(10)).toBe(0);
    expect(handSize(15)).toBe(0);
  });
});

describe('dealing', () => {
  it('createGame deals 9 cards to every player from one shared deck', () => {
    const g = createGame(FIRST_MEADOW, ['alice', 'bob'], 42);
    expect(g.hands.alice).toHaveLength(9);
    expect(g.hands.bob).toHaveLength(9);
    expect(g.deck.drawPile).toHaveLength(84 - 18);
    expect(g.deck.discardPile).toHaveLength(0);
    const ids = [...g.deck.drawPile, ...g.hands.alice, ...g.hands.bob].map((c) => c.id);
    expect(new Set(ids).size).toBe(84);
  });

  it('damaged racers draw smaller hands (9 - damage)', () => {
    const s = makeState(axialBoard(5, 5), [racer('a', 2, 2, 0, { damage: 6 })]);
    dealHands(s, createRng(1));
    expect(s.hands.a).toHaveLength(3);
  });

  it('a powered-down racer is dealt nothing and an eliminated one is skipped', () => {
    const s = makeState(axialBoard(5, 5), [
      racer('a', 0, 0, 0, { poweredDown: true }),
      racer('b', 2, 2, 0, { eliminated: true }),
      racer('c', 4, 4, 0),
    ]);
    s.hands.a = [buildDeck()[0]]; // stale card must be cleared
    s.hands.b = [];
    dealHands(s, createRng(1));
    expect(s.hands.a).toEqual([]);
    expect(s.hands.b).toEqual([]);
    expect(s.hands.c).toHaveLength(9);
    expect(s.deck.drawPile).toHaveLength(75);
  });

  it('hands are dealt in seat order off the top of the draw pile', () => {
    const s = makeState(axialBoard(5, 5), [racer('a', 0, 0, 0), racer('b', 4, 4, 0)]);
    const top = s.deck.drawPile.slice(0, 18);
    dealHands(s, createRng(1));
    expect(s.hands.a).toEqual(top.slice(0, 9));
    expect(s.hands.b).toEqual(top.slice(9, 18));
  });

  it('discardHand moves a hand to the shared discard pile', () => {
    const s = makeState(axialBoard(5, 5), [racer('a', 0, 0, 0)]);
    dealHands(s, createRng(1));
    const hand = s.hands.a;
    discardHand(s, 'a');
    expect(s.hands.a).toEqual([]);
    expect(s.deck.discardPile).toEqual(hand);
    discardHand(s, 'a'); // an empty hand is a no-op
    expect(s.deck.discardPile).toEqual(hand);
  });

  it('is deterministic: same seed gives identical shuffles and hands', () => {
    const a = createGame(FIRST_MEADOW, ['p1', 'p2'], 1234);
    const b = createGame(FIRST_MEADOW, ['p1', 'p2'], 1234);
    expect(a).toEqual(b);
    const c = createGame(FIRST_MEADOW, ['p1', 'p2'], 1235);
    expect(c.hands.p1).not.toEqual(a.hands.p1);
  });
});

describe('drawCards', () => {
  it('draws from the top of the draw pile in order', () => {
    const cards = buildDeck();
    const deck = { drawPile: cards.slice(), discardPile: [] as Card[] };
    expect(drawCards(deck, 3, createRng(1))).toEqual(cards.slice(0, 3));
    expect(deck.drawPile).toHaveLength(81);
  });

  it('reshuffles the discard pile when the draw pile runs dry', () => {
    const cards = buildDeck();
    const deck = { drawPile: cards.slice(0, 2), discardPile: cards.slice(2, 12) };
    const drawn = drawCards(deck, 5, createRng(7));
    expect(drawn).toHaveLength(5);
    expect(deck.drawPile).toHaveLength(7);
    expect(deck.discardPile).toHaveLength(0);
    // the two leftovers come first, then the top of the seeded reshuffle
    const reshuffled = shuffle(cards.slice(2, 12), createRng(7));
    expect(drawn).toEqual([cards[0], cards[1], ...reshuffled.slice(0, 3)]);
    expect(deck.drawPile).toEqual(reshuffled.slice(3));
  });

  it('stops drawing gracefully when the whole deck is exhausted', () => {
    const deck = { drawPile: buildDeck().slice(0, 3), discardPile: [] as Card[] };
    const drawn = drawCards(deck, 9, createRng(7));
    expect(drawn).toHaveLength(3);
    expect(deck.drawPile).toHaveLength(0);
  });

  it('draws nothing when asked for nothing, leaving the discard pile alone', () => {
    const cards = buildDeck();
    const deck = { drawPile: [] as Card[], discardPile: cards.slice(0, 4) };
    expect(drawCards(deck, 0, createRng(1))).toEqual([]);
    expect(deck.discardPile).toHaveLength(4);
  });
});

describe('shared-deck scarcity', () => {
  // Six players draw 54 of 84 cards per full deal, so the second deal must
  // run the draw pile dry and fold everyone's discards back in.
  const PLAYERS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];

  function playTurns(turns: number): GameState[] {
    // A big empty board keeps everyone alive and apart.
    const state = makeState(
      axialBoard(14, 14),
      PLAYERS.map((p, i) => racer(p, i * 2, 6, 0)),
    );
    dealHands(state, createRng(9));
    const states: GameState[] = [];
    let s = state;
    for (let t = 0; t < turns; t++) {
      const programs: Record<PlayerId, Program> = {};
      for (const r of s.racers) {
        if (!r.eliminated) programs[r.player] = naiveProgram(s, r.player);
      }
      s = executeTurn(s, programs, 100 + t).state;
      states.push(s);
    }
    return states;
  }

  function allIds(s: GameState): string[] {
    return [
      ...s.deck.drawPile.map((c) => c.id),
      ...s.deck.discardPile.map((c) => c.id),
      ...Object.values(s.hands)
        .flat()
        .map((c) => c.id),
      ...s.racers.flatMap((r) => r.lockedRegisters.filter((c) => c !== null).map((c) => c!.id)),
    ];
  }

  it('reshuffles the shared discard pile into the second deal', () => {
    const [afterTurn1] = playTurns(1);
    // Turn 1's end-of-turn deal needed ~54 cards with only 30 in the draw
    // pile, so the discard pile was reshuffled in and emptied.
    expect(afterTurn1.deck.discardPile).toHaveLength(0);
    expect(afterTurn1.deck.drawPile.length).toBeGreaterThan(0);
    const ids = allIds(afterTurn1);
    expect(ids).toHaveLength(84);
    expect(new Set(ids).size).toBe(84);
  });

  it('stays deterministic and conserves cards across reshuffling turns', () => {
    const a = playTurns(4);
    const b = playTurns(4);
    expect(a).toEqual(b);
    for (const s of a) {
      const ids = allIds(s);
      expect(ids).toHaveLength(84);
      expect(new Set(ids).size).toBe(84);
    }
  });
});
