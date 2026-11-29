import type {
  Card,
  CardType,
  Facing,
  GameState,
  HexBoardDef,
  PlayerId,
  Program,
  RacerState,
} from '../types';
import type { HexEvent, HexEventLog } from '../events';
import type { TurnChoices, TurnResult } from '../execute';
import { executeTurn } from '../execute';
import { buildDeck } from '../deck';
import { isLocked } from '../racers';
import { hexKey } from '../hex';

export function card(type: CardType, priority: number): Card {
  return { id: `${type}-${priority}`, type, priority };
}

/** A racer at axial (q, r). Facing 0 = up the board. */
export function racer(
  player: PlayerId,
  q: number,
  r: number,
  facing: Facing = 0,
  overrides: Partial<RacerState> = {},
): RacerState {
  return {
    player,
    pos: { q, r },
    facing,
    damage: 0,
    lives: 3,
    checkpoints: 0,
    archive: { q, r },
    lockedRegisters: [null, null, null, null, null],
    destroyed: false,
    eliminated: false,
    ...overrides,
  };
}

/**
 * All-floor parallelogram in AXIAL coordinates: q in 0..w-1, r in 0..h-1.
 * Tests use this instead of a slab so every facing is a straight axial line
 * (facing 2 = +q, facing 3 = +r) and positions read directly.
 */
export function axialBoard(w: number, h: number): HexBoardDef {
  const cells: HexBoardDef['cells'] = {};
  for (let q = 0; q < w; q++) {
    for (let r = 0; r < h; r++) cells[hexKey({ q, r })] = { kind: 'floor' };
  }
  return { name: 'test', cells, walls: [] };
}

export function makeState(board: HexBoardDef, racers: RacerState[]): GameState {
  return {
    board,
    racers,
    deck: { drawPile: buildDeck(), discardPile: [] },
    hands: Object.fromEntries(racers.map((r) => [r.player, []])),
    turn: 1,
    startPlayerIndex: 0,
    winner: null,
  };
}

/** Pad a partial program to the required 5 slots with idle (null) registers. */
export function prog(...cards: (Card | null)[]): Program {
  const p = cards.slice(0, 5);
  while (p.length < 5) p.push(null);
  return p;
}

/**
 * Run one turn of a hand-built scenario. Programs may be partial (padded
 * with nulls); players not mentioned idle all turn. Programmed cards are
 * injected into hands so executeTurn's hand validation passes.
 */
export function run(
  state: GameState,
  programs: Record<PlayerId, (Card | null)[]> = {},
  seed = 1,
  choices?: TurnChoices,
): TurnResult {
  const full: Record<PlayerId, Program> = {};
  for (const r of state.racers) {
    if (r.eliminated) continue;
    const p = prog(...(programs[r.player] ?? []));
    state.hands[r.player] = p.filter((c): c is Card => c !== null);
    full[r.player] = p;
  }
  return executeTurn(state, full, seed, choices);
}

/** Program the first hand cards into the unlocked slots, in dealt order. */
export function naiveProgram(state: GameState, player: PlayerId): Program {
  const racerState = state.racers.find((r) => r.player === player);
  if (!racerState) throw new Error(`no racer for ${player}`);
  const hand = state.hands[player].slice();
  const p: Program = [];
  for (let r = 1; r <= 5; r++) {
    p.push(isLocked(racerState, r) ? null : (hand.shift() ?? null));
  }
  return p;
}

export function eventsOf<T extends HexEvent['type']>(
  events: HexEventLog,
  type: T,
): Extract<HexEvent, { type: T }>[] {
  return events.filter((e): e is Extract<HexEvent, { type: T }> => e.type === type);
}

export function racerOf(result: TurnResult, player: PlayerId): RacerState {
  const r = result.state.racers.find((x) => x.player === player);
  if (!r) throw new Error(`no racer for ${player}`);
  return r;
}
