// One adapter per game, so the multiplayer server (convex/games.ts) never asks
// "which game is this" inline. Everything the game lifecycle needs from a rules
// engine goes through a `KindOps`; classic Drone Derby and Hedgerow Hustle each
// supply one. Pure — no DOM, no IO, no Date, no Math.random — because the
// server runs it authoritatively and the tests replay it.
//
// The engines keep their own precise types. This file is the one place they
// are erased: states, boards and cards cross it as the loose `Any*` shapes
// below, which hold only the fields the lifecycle reads.

import * as classic from '../engine';
import * as hex from '../hex/engine';
import type { RacerId } from '../hex/engine';
import { assignByRank } from './rankAssign';
import { colourIndex, COLOUR_IDS } from './robotColours';

export type GameKind = 'classic' | 'hex';

/** Absent on every game created before the hex fork, so absent = classic. */
export function kindOf(game: { gameKind?: GameKind }): GameKind {
  return game.gameKind ?? 'classic';
}

export interface AnyCard {
  id: string;
  type: string;
  priority: number;
}

export type AnyProgram = (AnyCard | null)[];

/** A robot or a racer: the fields both engines name the same way. */
export interface AnyActor {
  player: string;
  damage: number;
  eliminated: boolean;
  species?: string;
  /** Just respawned: picks a re-entry facing this turn (#8409 reads it server-side). */
  justRespawned?: boolean;
}

/** The part of a GameState the lifecycle touches; the rest rides along opaquely. */
export interface AnyState {
  deck: { drawPile: AnyCard[]; discardPile: AnyCard[] };
  hands: Record<string, AnyCard[]>;
  winner: string | null;
}

export interface AnyChoices {
  /** Classic: 'N' | 'E' | 'S' | 'W'. Hex: 0–5. Checked by `validFacing` first. */
  respawnFacing?: Record<string, unknown>;
  powerDown?: string[];
}

export interface KindOps {
  kind: GameKind;
  /** Shown as the push-notification title. */
  title: string;
  /** What a player drives, for message text: "robot" / "racer". */
  piece: string;
  /** The board a game plays on: its stored snapshot, else the game's default. */
  resolveBoard(snapshot: unknown): unknown;
  boardName(board: unknown): string;
  /** Seats on a board: one per spawn, capped at MAX_PLAYERS. */
  maxSeats(board: unknown): number;
  /**
   * What a player ranks and is dealt one of (#8411): classic robot colours,
   * Hedgerow Hustle racers. Always at least MAX_PLAYERS long.
   */
  pool: readonly string[];
  /** `picks[i]` is seat i's dealt pool item (colour or racer); absent = the default look. */
  createState(board: unknown, names: string[], seed: number, picks?: readonly string[]): AnyState;
  /** Seat order. */
  actors(state: AnyState): AnyActor[];
  /** Is 1-based register r locked for this actor right now? */
  isLocked(actor: AnyActor, register: number): boolean;
  /** Timer-expired program: random cards from the hand in every open register. */
  autoFill(hand: readonly AnyCard[], actor: AnyActor, rng: classic.Rng): AnyProgram;
  execute(
    state: AnyState,
    programs: Record<string, AnyProgram>,
    seed: number,
    choices?: AnyChoices,
  ): { state: AnyState; events: unknown[] };
  isGameOver(state: AnyState): boolean;
  validFacing(facing: unknown): boolean;
}

export const MAX_PLAYERS = 6;

const EMPTY_PROGRAM: AnyProgram = [null, null, null, null, null];

// The casts below are the erasure boundary described at the top: each op hands
// its own engine the precise type back. `as never` is used where the value is
// only passed through.

const classicOps: KindOps = {
  kind: 'classic',
  title: 'Drone Derby',
  piece: 'robot',
  resolveBoard: (snapshot) => (snapshot as classic.BoardDef | undefined) ?? classic.provingGrounds(),
  boardName: (board) => (board as classic.BoardDef).name,
  maxSeats(board) {
    let spawns = 0;
    for (const row of (board as classic.BoardDef).tiles) {
      for (const t of row) if (t.kind === 'spawn') spawns++;
    }
    return Math.min(MAX_PLAYERS, spawns);
  },
  pool: COLOUR_IDS,
  createState: (board, names, seed, picks) =>
    classic.createGame(
      board as classic.BoardDef,
      names,
      seed,
      picks?.map((id) => {
        const i = colourIndex(id);
        if (i < 0) throw new Error(`Unknown robot colour "${id}"`);
        return i;
      }),
    ) as unknown as AnyState,
  actors: (state) => (state as unknown as classic.GameState).robots,
  isLocked: (actor, register) => classic.isRegisterLocked(actor.damage, register),
  autoFill: (hand, actor, rng) =>
    classic.autoFillProgram(
      hand as readonly classic.Card[],
      actor.damage,
      EMPTY_PROGRAM as classic.Program,
      rng,
    ),
  execute: (state, programs, seed, choices) =>
    classic.executeTurn(
      state as unknown as classic.GameState,
      programs as Record<string, classic.Program>,
      seed,
      choices as classic.TurnChoices | undefined,
    ) as unknown as { state: AnyState; events: unknown[] },
  isGameOver: (state) => classic.isGameOver(state as unknown as classic.GameState),
  validFacing: (f) => f === 'N' || f === 'E' || f === 'S' || f === 'W',
};

/** Hex courses a game can be created on, by key. The first is the default. */
export const HEX_COURSES: Readonly<Record<string, hex.HexBoardDef>> = Object.fromEntries(
  hex.HEX_BOARDS.map((b) => [b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), b]),
);
export const DEFAULT_HEX_COURSE = Object.keys(HEX_COURSES)[0];

const hexOps: KindOps = {
  kind: 'hex',
  title: 'Hedgerow Hustle',
  piece: 'racer',
  resolveBoard: (snapshot) =>
    (snapshot as hex.HexBoardDef | undefined) ?? HEX_COURSES[DEFAULT_HEX_COURSE],
  boardName: (board) => (board as hex.HexBoardDef).name,
  maxSeats(board) {
    const cells = Object.values((board as hex.HexBoardDef).cells);
    return Math.min(MAX_PLAYERS, cells.filter((t) => t.kind === 'spawn').length);
  },
  pool: hex.RACER_IDS,
  createState: (board, names, seed, picks) =>
    hex.createGame(
      board as hex.HexBoardDef,
      names,
      seed,
      picks as readonly RacerId[] | undefined,
    ) as unknown as AnyState,
  actors: (state) => (state as unknown as hex.GameState).racers,
  isLocked: (actor, register) => hex.isLocked(actor as hex.RacerState, register),
  autoFill: (hand, actor, rng) =>
    hex.autoFillProgram(
      hand as readonly hex.Card[],
      actor.damage,
      EMPTY_PROGRAM as hex.Program,
      rng,
      hex.statsOf(actor as hex.RacerState).lockFrom,
    ),
  execute: (state, programs, seed, choices) =>
    hex.executeTurn(
      state as unknown as hex.GameState,
      programs as Record<string, hex.Program>,
      seed,
      choices as hex.TurnChoices | undefined,
    ) as unknown as { state: AnyState; events: unknown[] },
  isGameOver: (state) => hex.isGameOver(state as unknown as hex.GameState),
  validFacing: (f) => typeof f === 'number' && Number.isInteger(f) && f >= 0 && f <= 5,
};

const OPS: Record<GameKind, KindOps> = { classic: classicOps, hex: hexOps };

export function opsFor(game: { gameKind?: GameKind }): KindOps {
  return OPS[kindOf(game)];
}

export function isRacerId(id: unknown): id is RacerId {
  return typeof id === 'string' && (hex.RACER_IDS as readonly string[]).includes(id);
}

/** The parts of a players row the deal reads (#8411). */
export interface PickSeat {
  /** Favourite colours / racers, best first. */
  ranks?: readonly string[] | null;
  /** Hedgerow Hustle: the racer dealt (or, in an old lobby, picked). */
  species?: string | null;
  /** Classic: the robot colour dealt. */
  colour?: string | null;
}

/** What this seat was dealt in a game of this kind, if anything. */
export function dealtPick(kind: GameKind, seat: PickSeat): string | undefined {
  return (kind === 'hex' ? seat.species : seat.colour) ?? undefined;
}

/** A ranking as sent by a phone, made safe to store: known ids only, no repeats. */
export function cleanRanks(kind: GameKind, ranks: readonly string[]): string[] {
  const pool = OPS[kind].pool;
  return [...new Set(ranks)].filter((r) => pool.includes(r));
}

/** What one seat shows in the lobby and the player lists (#8411). */
export interface SeatLook {
  /** Robot colour id (classic) or racer id (hex); null = a classic game from before #8411. */
  pick: string | null;
  /** Swatch colour index: the dealt robot colour in classic, the seat in hex. */
  colour: number;
}

/**
 * Lobby: the deal as it would fall if the game started now (seeded, so it is
 * exactly what Start will deal). Started: what was dealt.
 */
export function seatLooks(
  kind: GameKind,
  status: 'lobby' | 'active' | 'finished',
  seats: readonly PickSeat[],
  seed: number,
): SeatLook[] {
  const picks: (string | undefined)[] =
    status === 'lobby'
      ? dealPicks(kind, seats.slice(0, OPS[kind].pool.length), seed, false)
      : seats.map((s) => dealtPick(kind, s));
  return seats.map((_, seat) => {
    const pick = picks[seat] ?? null;
    const i = kind === 'classic' ? colourIndex(pick) : -1;
    return { pick, colour: i >= 0 ? i : seat };
  });
}

/**
 * Deal each seat a robot colour (classic) or racer (hex) from its ranking, in
 * seat order (#8411): seeded, so join order never matters and the lobby can
 * preview the exact deal. `keepDealt` is the late join after the start
 * (#8400): everyone keeps what they were dealt and only the newcomer chooses.
 * A hex lobby from before rankings holds a single `species` pick; it counts
 * as that player's first choice.
 */
export function dealPicks(
  kind: GameKind,
  seats: readonly PickSeat[],
  seed: number,
  keepDealt: boolean,
): string[] {
  return assignByRank(
    seats.map((s) => {
      const dealt = dealtPick(kind, s);
      return {
        fixed: keepDealt ? dealt : undefined,
        ranks: s.ranks ?? (dealt ? [dealt] : []),
      };
    }),
    OPS[kind].pool,
    seed,
  );
}
