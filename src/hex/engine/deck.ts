import type { Card, CardType, Deck, GameState, PlayerId, Program } from './types';
import type { Rng } from '../../engine/rng';
import { shuffle } from '../../engine/rng';
import { DEFAULT_STATS, handSizeOf, isLockedAt, lockedCountAt } from './racers';

/**
 * The 84-card deck shared by all players, on the classic priority ladder
 * (all priorities unique):
 *   About-Face    6 × (10..60   step 10)
 *   Left turns   18 × (70..410  step 20)  — Soft 12 + Hard 6
 *   Right turns  18 × (80..420  step 20)  — Soft 12 + Hard 6
 *   Back Up       6 × (430..480 step 10)
 *   Move 1       18 × (490..660 step 10)
 *   Move 2       12 × (670..780 step 10)
 *   Move 3        6 × (790..840 step 10)
 * Each side's 18 turn slots run soft, soft, hard, so both kinds are spread
 * evenly over the priority range.
 */
const LADDER: { type: CardType; count: number; start: number; step: number }[] = [
  { type: 'aboutFace', count: 6, start: 10, step: 10 },
  { type: 'backUp', count: 6, start: 430, step: 10 },
  { type: 'move1', count: 18, start: 490, step: 10 },
  { type: 'move2', count: 12, start: 670, step: 10 },
  { type: 'move3', count: 6, start: 790, step: 10 },
];

const TURNS_PER_SIDE = 18;

/** Build the full 84-card deck in deterministic (unshuffled) order. */
export function buildDeck(): Card[] {
  const cards: Card[] = [];
  const add = (type: CardType, priority: number) =>
    cards.push({ id: `${type}-${priority}`, type, priority });
  for (const spec of LADDER) {
    for (let i = 0; i < spec.count; i++) add(spec.type, spec.start + i * spec.step);
  }
  for (let i = 0; i < TURNS_PER_SIDE; i++) {
    const hard = i % 3 === 2;
    add(hard ? 'hardLeft' : 'softLeft', 70 + i * 20);
    add(hard ? 'hardRight' : 'softRight', 80 + i * 20);
  }
  return cards.sort((a, b) => a.priority - b.priority);
}

// The three below are the PLAIN racer's numbers. A racer of the roster can
// lock earlier or hold a different hand: with a RacerState in reach, use
// `lockedCount` / `isLocked` / `handSizeOf` from racers.ts instead.

/** Registers locked at a damage level (locks fill from register 5 downward). */
export function lockedRegisterCount(damage: number): number {
  return lockedCountAt(damage, DEFAULT_STATS.lockFrom);
}

/** Is 1-based register r locked at this damage level? */
export function isRegisterLocked(damage: number, register: number): boolean {
  return isLockedAt(damage, register, DEFAULT_STATS.lockFrom);
}

/** Hand size at a damage level: 9 − damage, floor 0. */
export function handSize(damage: number): number {
  return Math.max(0, DEFAULT_STATS.handSize - damage);
}

/** Draw n cards, reshuffling the discard pile into the draw pile if needed. */
export function drawCards(deck: Deck, n: number, rng: Rng): Card[] {
  const drawn: Card[] = [];
  while (drawn.length < n) {
    if (deck.drawPile.length === 0) {
      if (deck.discardPile.length === 0) break; // rest of deck is locked/held
      deck.drawPile = shuffle(deck.discardPile, rng);
      deck.discardPile = [];
    }
    drawn.push(deck.drawPile.shift()!);
  }
  return drawn;
}

/**
 * Deal every operating player a fresh hand of (hand size − damage) cards from the
 * shared deck, in seat order. A powered-down racer holds no cards.
 * Mutates `state` — callers own cloning.
 */
export function dealHands(state: GameState, rng: Rng): void {
  for (const racer of state.racers) {
    if (racer.eliminated) continue;
    if (racer.poweredDown) {
      state.hands[racer.player] = [];
      continue;
    }
    state.hands[racer.player] = drawCards(state.deck, handSizeOf(racer), rng);
  }
}

/**
 * Timer-expired / "fill for me" program: every unlocked, still-empty register
 * gets a random card from the hand, no card used twice. Locked registers stay
 * null (`lockFrom` is the racer's stat). Pure: same inputs + same rng seed →
 * same program.
 */
export function autoFillProgram(
  hand: readonly Card[],
  damage: number,
  partial: Program,
  rng: Rng,
  lockFrom: number = DEFAULT_STATS.lockFrom,
): Program {
  const program: Program = [];
  for (let r = 1; r <= 5; r++) {
    program.push(isLockedAt(damage, r, lockFrom) ? null : (partial[r - 1] ?? null));
  }
  const used = new Set(program.flatMap((c) => (c ? [c.id] : [])));
  const pool = shuffle(
    hand.filter((c) => !used.has(c.id)),
    rng,
  );
  for (let i = 0; i < 5; i++) {
    if (program[i] === null && !isLockedAt(damage, i + 1, lockFrom) && pool.length > 0) {
      program[i] = pool.shift()!;
    }
  }
  return program;
}

export function discardHand(state: GameState, player: PlayerId): void {
  const hand = state.hands[player];
  if (hand && hand.length > 0) {
    state.deck.discardPile.push(...hand);
  }
  state.hands[player] = [];
}
