// Multiplayer game lifecycle. The pure engines in ../src/engine (Drone Derby)
// and ../src/hex/engine (Hedgerow Hustle) run here verbatim (Convex bundles
// them); the server is authoritative — clients only ever see sanitized state
// (own hand, emptied deck) and the public EventLog.
//
// Which game a row is never gets asked inline: everything rules-shaped goes
// through `opsFor(game)` (../src/online/gameKinds.ts). A game with no
// `gameKind` is classic Drone Derby.

import { v } from 'convex/values';
import { internalMutation, mutation, query } from './_generated/server';
import type { MutationCtx, QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { internal } from './_generated/api';
import { getAuthUserId } from '@convex-dev/auth/server';
import { clientStampValidator, logFlow, requireUserId } from './helpers';
import type { ClientStamp } from './helpers';
import {
  applyFlagPlacements,
  BUILTIN_BOARDS,
  buildGridBoard,
  createRng,
  provingGrounds,
  MAX_COMPOSED_SIZE,
  validateBoard,
} from '../src/engine';
import type { BoardDef, GameState, PlayerId } from '../src/engine';
import { validateBoard as validateHexBoard } from '../src/hex/engine';
import {
  cleanRanks,
  dealPicks,
  DEFAULT_HEX_COURSE,
  HEX_COURSES,
  kindOf,
  opsFor,
  seatLooks,
} from '../src/online/gameKinds';
import type { AnyProgram, AnyState, KindOps } from '../src/online/gameKinds';
import { boardKindOf, checkSavedBoard } from '../src/online/boardKinds';
import { freeDefaultName } from '../src/online/playerNames';
import { sanitizeState, viewerRole } from '../src/online/viewer';
import { rematchGame, rematchSeats } from '../src/online/rematch';
import { lateJoinRefusal, rejoinRefusal } from '../src/online/seats';
import { unseenTurns } from '../src/online/resultHold';

const MIN_PLAYERS = 2;
const BOARD_NAME = 'Proving Grounds';
const NUDGE_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const TAUNT_MAX_LENGTH = 60;
/** Turn-timer bounds; absent games.turnTimerMs = untimed (the default). */
const MIN_TURN_TIMER_MS = 30 * 1000;
const MAX_TURN_TIMER_MS = 7 * 24 * 60 * 60 * 1000;

const cardValidator = v.object({
  id: v.string(),
  type: v.union(
    v.literal('move1'),
    v.literal('move2'),
    v.literal('move3'),
    v.literal('backUp'),
    v.literal('turnLeft'),
    v.literal('turnRight'),
    v.literal('uTurn'),
    // Hedgerow Hustle's turn cards. The type is never trusted anyway: the
    // program is rebuilt from the server-held hand by card id.
    v.literal('softLeft'),
    v.literal('softRight'),
    v.literal('hardLeft'),
    v.literal('hardRight'),
    v.literal('aboutFace'),
  ),
  priority: v.number(),
});
const programValidator = v.array(v.union(v.null(), cardValidator));
/** Classic compass facings, or a hex facing 0–5; each game accepts only its own. */
const respawnFacingValidator = v.union(
  v.literal('N'),
  v.literal('E'),
  v.literal('S'),
  v.literal('W'),
  v.literal(0),
  v.literal(1),
  v.literal(2),
  v.literal(3),
  v.literal(4),
  v.literal(5),
);

// ---------------------------------------------------------------------------
// Helpers

/**
 * The board this game plays on: its snapshot, else its game's default board.
 * Typed as the classic BoardDef because that is what the classic screens read;
 * a hex game's board is a HexBoardDef and its own screens cast it back.
 */
function gameBoard(game: Doc<'games'>): BoardDef {
  return opsFor(game).resolveBoard(game.board) as BoardDef;
}

/** Seats in this game — one per spawn on its board, capped at six (#7127). */
function gameSeats(game: Doc<'games'>): number {
  const ops = opsFor(game);
  return ops.maxSeats(ops.resolveBoard(game.board));
}

async function playerFor(
  ctx: QueryCtx | MutationCtx,
  gameId: Id<'games'>,
  userId: Id<'users'>,
): Promise<Doc<'players'> | null> {
  return await ctx.db
    .query('players')
    .withIndex('by_game_user', (q) => q.eq('gameId', gameId).eq('userId', userId))
    .unique();
}

async function gamePlayers(
  ctx: QueryCtx | MutationCtx,
  gameId: Id<'games'>,
): Promise<Doc<'players'>[]> {
  const players = await ctx.db
    .query('players')
    .withIndex('by_game', (q) => q.eq('gameId', gameId))
    .collect();
  return players.sort((a, b) => a.seat - b.seat);
}

/** Favourite robot colours / racers, best first, as phones send them (#8411). */
const ranksValidator = v.optional(v.array(v.string()));

/** The players-row field for a ranking sent on create/join; nothing when there is none. */
function ranksField(kind: 'classic' | 'hex', ranks: readonly string[] | undefined) {
  const clean = ranks ? cleanRanks(kind, ranks) : [];
  return clean.length > 0 ? { ranks: clean } : {};
}

/**
 * Deal every seat its robot colour (hex: racer) from the rankings (#8411) and
 * write each onto its player row: `colour` in classic, `species` in hex.
 */
async function dealAndRecord(
  ctx: MutationCtx,
  game: Doc<'games'>,
  players: Doc<'players'>[],
  keepDealt: boolean,
): Promise<string[]> {
  const kind = kindOf(game);
  const picks = dealPicks(kind, players, game.seed, keepDealt);
  for (const [i, p] of players.entries()) {
    const field = kind === 'hex' ? 'species' : 'colour';
    if (p[field] !== picks[i]) await ctx.db.patch(p._id, { [field]: picks[i] });
  }
  return picks;
}

/** What each seat shows: its projected (lobby) or dealt robot colour / racer (#8411). */
function looksFor(game: Doc<'games'>, players: Doc<'players'>[]) {
  return seatLooks(kindOf(game), game.status, players, game.seed);
}

/** A player's look and favourites for the screens (#8411). */
function lookView(look: { pick: string | null; colour: number } | undefined, p: Doc<'players'>) {
  return {
    /** Robot colour id (classic) or racer id (hex): projected in the lobby, dealt once started. */
    pick: look?.pick ?? null,
    /** Swatch / robot colour index: the dealt robot colour in classic, the seat in hex. */
    colour: look?.colour ?? p.seat,
    /** Their favourites, best first; [] = no preference. */
    ranks: p.ranks ?? [],
  };
}

/** The first turn has been played out (#8400: late joiners are refused after it). */
async function hasPlayedTurnOne(ctx: QueryCtx, game: Doc<'games'>): Promise<boolean> {
  if (game.status === 'lobby') return false;
  const row = await ctx.db
    .query('turns')
    .withIndex('by_game_turn', (q) => q.eq('gameId', game._id).eq('turn', 1))
    .first();
  return row !== null;
}

async function turnSubmissions(
  ctx: QueryCtx | MutationCtx,
  gameId: Id<'games'>,
  turn: number,
): Promise<Doc<'submissions'>[]> {
  return await ctx.db
    .query('submissions')
    .withIndex('by_game_turn', (q) => q.eq('gameId', gameId).eq('turn', turn))
    .collect();
}

/** Names of not-yet-submitted, still-alive players for the current turn. */
function waitingOnNames(
  game: Doc<'games'>,
  players: Doc<'players'>[],
  submissions: Doc<'submissions'>[],
): string[] {
  const submitted = new Set(submissions.map((s) => s.playerId));
  const actors = opsFor(game).actors(game.state as AnyState);
  return players
    .filter((p) => {
      const actor = actors.find((a) => a.player === p.name);
      return actor && !actor.eliminated && !submitted.has(p._id);
    })
    .map((p) => p.name);
}

/**
 * A typed name, trimmed; a blank one plays as its seat's "Player N" (the
 * next free one if somebody typed that), so an empty name box never blocks
 * creating or joining. The result is stored on the player row, so it stays
 * the same for the whole game.
 */
function cleanName(raw: string, seat: number, taken: readonly string[] = []): string {
  const name = raw.trim();
  if (name.length === 0) return freeDefaultName(seat, taken);
  if (name.length > 16) throw new Error('Name must be 1–16 characters');
  return name;
}

/** Collapse whitespace and cap length; undefined when nothing is left. */
function cleanTaunt(raw: string | undefined): string | undefined {
  const taunt = raw?.replace(/\s+/g, ' ').trim().slice(0, TAUNT_MAX_LENGTH);
  return taunt ? taunt : undefined;
}

/**
 * Best-effort web push to every player except the actor (convex/push.ts
 * no-ops until VAPID keys are configured). One tag per game, so a newer
 * notification replaces a stale one instead of stacking.
 */
async function notifyOthers(
  ctx: MutationCtx,
  game: Doc<'games'>,
  players: Doc<'players'>[],
  /** null = nobody acted (a timer fired) — notify everyone. */
  actorUserId: Id<'users'> | null,
  body: string,
): Promise<void> {
  const userIds = [...new Set(players.map((p) => p.userId))].filter((u) => u !== actorUserId);
  if (userIds.length === 0) return;
  await ctx.scheduler.runAfter(0, internal.push.send, {
    userIds,
    title: opsFor(game).title,
    body,
    url: `/#/game/${game._id}`,
    tag: `game-${game._id}`,
  });
}

function clampTurnTimer(ms: number | undefined): number | undefined {
  if (ms === undefined || ms <= 0) return undefined;
  return Math.min(MAX_TURN_TIMER_MS, Math.max(MIN_TURN_TIMER_MS, Math.round(ms)));
}

/**
 * Start the clock on `turn` for a timed game: stamp the deadline clients count
 * down to and schedule the timeout. Untimed games clear any old deadline.
 * Stale jobs (the turn already executed) are no-ops in turnTimeout.
 */
async function startTurnClock(ctx: MutationCtx, game: Doc<'games'>, turn: number): Promise<void> {
  if (game.turnTimerMs === undefined) {
    if (game.turnDeadline !== undefined) await ctx.db.patch(game._id, { turnDeadline: undefined });
    return;
  }
  const turnDeadline = Date.now() + game.turnTimerMs;
  await ctx.db.patch(game._id, { turnDeadline });
  await ctx.scheduler.runAt(turnDeadline, internal.games.turnTimeout, { gameId: game._id, turn });
}

/**
 * Everyone's program is in: execute the current turn authoritatively, store
 * the replay row, advance the game, restart the turn clock and notify.
 * Shared by submitProgram (last player in) and turnTimeout (clock ran out).
 * `actorUserId` is skipped by the push; null pushes to everyone.
 */
async function executeCurrentTurn(
  ctx: MutationCtx,
  game: Doc<'games'>,
  players: Doc<'players'>[],
  submissions: Doc<'submissions'>[],
  actorUserId: Id<'users'> | null,
  client?: ClientStamp,
): Promise<void> {
  const ops = opsFor(game);
  const state = game.state as AnyState;
  const turn = game.currentTurn;
  const byPlayerId = new Map(players.map((p) => [p._id, p.name]));
  const programs: Record<PlayerId, AnyProgram> = {};
  const taunts: Record<PlayerId, string> = {};
  const respawnFacings: Record<PlayerId, unknown> = {};
  const powerDown: PlayerId[] = [];
  for (const sub of submissions) {
    const name = byPlayerId.get(sub.playerId);
    if (name === undefined) continue;
    programs[name] = sub.program as AnyProgram;
    if (sub.taunt) taunts[name] = sub.taunt;
    // `!== undefined`, not truthiness: a hex facing of 0 is a real choice.
    if (sub.respawnFacing !== undefined && ops.validFacing(sub.respawnFacing)) {
      respawnFacings[name] = sub.respawnFacing;
    }
    if (sub.powerDown) powerDown.push(name);
  }

  const startedAt = Date.now();
  let result: ReturnType<KindOps['execute']>;
  try {
    result = ops.execute(state, programs, game.seed + turn, {
      respawnFacing: respawnFacings,
      powerDown,
    });
  } catch (err) {
    // An engine crash here strands the whole game on this turn — exactly
    // the event playtest telemetry exists to catch. Rethrowing would roll
    // back this whole mutation INCLUDING the telemetry row (Convex
    // mutations are transactions), so commit instead: the program stays
    // submitted, the turn stays unexecuted, and the stack survives for
    // `telemetry:digest`.
    await logFlow(
      ctx,
      'turn-error',
      {
        turn,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      },
      game._id,
      client,
    );
    return;
  }
  await logFlow(
    ctx,
    'turn-executed',
    { turn, ms: Date.now() - startedAt, playerCount: players.length },
    game._id,
    client,
  );
  await ctx.db.insert('turns', {
    gameId: game._id,
    turn,
    prevState: state,
    events: result.events,
    taunts,
    executedAt: Date.now(),
  });
  const finished = ops.isGameOver(result.state);
  await ctx.db.patch(game._id, {
    state: result.state,
    currentTurn: turn + 1,
    ...(finished ? { status: 'finished' as const, winner: result.state.winner } : {}),
  });
  if (finished) {
    await logFlow(
      ctx,
      'game-finished',
      { turns: turn, winner: result.state.winner ?? null },
      game._id,
      client,
    );
    if (game.turnDeadline !== undefined) await ctx.db.patch(game._id, { turnDeadline: undefined });
  } else {
    await startTurnClock(ctx, game, turn + 1);
  }
  await notifyOthers(
    ctx,
    game,
    players,
    actorUserId,
    // Never the winner or how it ended: the notification lands on a phone
    // while the replay is still to be watched, on the TV or here (#8414).
    finished
      ? 'Game over! Watch the final turn to see how it ended.'
      : `Turn ${turn} executed — watch the replay and program your move!`,
  );
}

// Unambiguous lowercase alphabet (no 0/o, 1/l/i) for invite codes.
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function randomInviteCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

async function uniqueInviteCode(ctx: QueryCtx): Promise<string> {
  let inviteCode = randomInviteCode();
  while (
    await ctx.db
      .query('games')
      .withIndex('by_inviteCode', (q) => q.eq('inviteCode', inviteCode))
      .unique()
  ) {
    inviteCode = randomInviteCode();
  }
  return inviteCode;
}

/** Which board a game plays on: createGame's and setGameBoard's shared args. */
const boardChoiceArgs = {
  /** Play on one of the caller's saved boards (or a published one). */
  boardId: v.optional(v.id('boards')),
  /** Play on a built-in board by BUILTIN_BOARDS key. Neither arg = Proving Grounds. */
  builtin: v.optional(v.string()),
  /**
   * Custom flag positions in flag order (tabletop rule: flags move from
   * game to game). Re-applied to the SERVER's copy of the board — the
   * client only ever sends positions, never a board.
   */
  flagPlacements: v.optional(v.array(v.object({ x: v.number(), y: v.number() }))),
  /**
   * Several boards laid side by side / stacked into one course: rows of
   * PART_BOARDS keys, northmost row first. Rebuilt here from the keys by the
   * same pure buildGridBoard the client previews with.
   */
  gridParts: v.optional(v.array(v.array(v.string()))),
  /** Hedgerow Hustle course by HEX_COURSES key; absent = the starter course. */
  hexCourse: v.optional(v.string()),
};

interface BoardChoice {
  boardId?: Id<'boards'>;
  builtin?: string;
  flagPlacements?: { x: number; y: number }[];
  gridParts?: string[][];
  hexCourse?: string;
}

/**
 * Resolve and validate a board choice into the snapshot a game stores.
 * `board` is a HexBoardDef for a hex game, a BoardDef for classic, or
 * undefined for the default Proving Grounds (stored as no snapshot).
 */
async function resolveBoardChoice(
  ctx: QueryCtx,
  userId: Id<'users'>,
  hexGame: boolean,
  args: BoardChoice,
): Promise<{ board: unknown; boardName: string }> {
  if ([args.boardId, args.builtin, args.gridParts].filter(Boolean).length > 1) {
    throw new Error('Pick one of: a built-in board, a saved board, or a combined course');
  }
  if (hexGame && (args.builtin || args.gridParts || args.flagPlacements)) {
    // Built-in classic boards, combined courses and movable flags are
    // Drone Derby's; a hex game plays a starter course or a saved one.
    throw new Error('Hedgerow Hustle plays on its own courses for now');
  }
  if (hexGame && args.boardId && args.hexCourse) {
    throw new Error('Pick one of: a starter course or a saved course');
  }
  if (!hexGame && args.hexCourse) throw new Error('That course is a Hedgerow Hustle course');

  // Snapshot the board now so later edits (of a saved board, or of a
  // built-in in a future release) can never affect this game.
  let board: BoardDef | undefined;
  // A hex game always stores its course; it is a HexBoardDef, kept apart
  // from the classic `board` so the classic paths below never see it.
  let hexBoard: unknown;
  if (hexGame && args.boardId) {
    // A saved course: the caller's own, or anyone's published one.
    const doc = await ctx.db.get(args.boardId);
    if (
      !doc ||
      boardKindOf(doc) !== 'hex' ||
      (doc.createdBy !== userId && doc.publishedAt === undefined)
    ) {
      throw new Error('Course not found');
    }
    const refusal = checkSavedBoard('hex', doc.board);
    if (refusal) throw new Error(refusal);
    hexBoard = doc.board;
  } else if (hexGame) {
    const key = args.hexCourse ?? DEFAULT_HEX_COURSE;
    if (!Object.prototype.hasOwnProperty.call(HEX_COURSES, key)) {
      throw new Error(`Unknown course "${key}"`);
    }
    const course = HEX_COURSES[key];
    const { errors } = validateHexBoard(course);
    if (errors.length > 0) throw new Error(`Course is not playable: ${errors[0]}`);
    hexBoard = course;
  } else if (args.boardId) {
    const doc = await ctx.db.get(args.boardId);
    // Playable if it's yours, or anyone's published gallery board.
    if (!doc || (doc.createdBy !== userId && doc.publishedAt === undefined)) {
      throw new Error('Board not found');
    }
    if (boardKindOf(doc) === 'hex') throw new Error('That board is a Hedgerow Hustle course');
    board = doc.board as BoardDef;
    const { errors } = validateBoard(board);
    if (errors.length > 0) throw new Error(`Board is not playable: ${errors[0]}`);
  } else if (args.builtin) {
    const entry = BUILTIN_BOARDS[args.builtin];
    if (!entry) throw new Error(`Unknown built-in board "${args.builtin}"`);
    board = entry.factory();
  } else if (args.gridParts) {
    try {
      board = buildGridBoard(args.gridParts);
    } catch (err) {
      throw new Error(
        `Bad course layout: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  if (args.flagPlacements) {
    // Applies to the server-resolved board — including the default Proving
    // Grounds path, which then stores a snapshot it otherwise wouldn't.
    let placed: BoardDef;
    try {
      placed = applyFlagPlacements(board ?? provingGrounds(), args.flagPlacements);
    } catch (err) {
      throw new Error(
        `Bad flag placement: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    // A combined course may legitimately exceed the single-board size cap.
    const { errors } = validateBoard(placed, args.gridParts ? MAX_COMPOSED_SIZE : undefined);
    if (errors.length > 0) throw new Error(`Board is not playable: ${errors[0]}`);
    board = placed;
  }

  const boardName = hexGame
    ? opsFor({ gameKind: 'hex' }).boardName(hexBoard)
    : board
      ? board.name
      : BOARD_NAME;
  return { board: hexGame ? hexBoard : board, boardName };
}

// ---------------------------------------------------------------------------
// Mutations

export const createGame = mutation({
  args: {
    name: v.string(),
    ...boardChoiceArgs,
    /** Per-turn time limit; absent/0 = untimed. Clamped to 30 s – 7 days. */
    turnTimerMs: v.optional(v.number()),
    /** Which game to play; absent = classic Drone Derby. */
    gameKind: v.optional(v.union(v.literal('classic'), v.literal('hex'))),
    /**
     * false = the creator runs the game without a seat (#8387): every seat
     * goes to joiners, and the host's screen shows the game the way the TV
     * does. Absent/true = the creator takes seat 0, as always.
     */
    hostPlays: v.optional(v.boolean()),
    /** Hard mode (#8402): no ghost move preview for anyone. */
    hardMode: v.optional(v.boolean()),
    /** The creator's favourite robot colours / racers, best first (#8411). */
    ranks: ranksValidator,
    client: clientStampValidator,
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const name = cleanName(args.name, 0);
    const hostPlays = args.hostPlays !== false;
    const hexGame = args.gameKind === 'hex';
    const chosen = await resolveBoardChoice(ctx, userId, hexGame, args);
    const boardName = chosen.boardName;
    const inviteCode = await uniqueInviteCode(ctx);

    const gameId = await ctx.db.insert('games', {
      boardName,
      seed: Math.floor(Math.random() * 1_000_000_000),
      status: 'lobby',
      inviteCode,
      createdBy: userId,
      currentTurn: 0,
      ...(hexGame ? { gameKind: 'hex' as const } : {}),
      ...(chosen.board !== undefined ? { board: chosen.board } : {}),
      ...(clampTurnTimer(args.turnTimerMs) ? { turnTimerMs: clampTurnTimer(args.turnTimerMs) } : {}),
      ...(args.hardMode ? { hardMode: true } : {}),
    });
    if (hostPlays) {
      await ctx.db.insert('players', {
        gameId,
        userId,
        name,
        seat: 0,
        lastSeenTurn: 0,
        ...ranksField(hexGame ? 'hex' : 'classic', args.ranks),
      });
    }
    await logFlow(
      ctx,
      'game-created',
      {
        boardName,
        ...(hostPlays ? {} : { hostPlays: false }),
        ...(args.hardMode ? { hardMode: true } : {}),
        ...(hexGame ? { gameKind: 'hex' } : {}),
        ...(hexGame && args.boardId ? { savedCourse: true } : {}),
        ...(args.builtin ? { builtin: args.builtin } : {}),
        ...(args.gridParts ? { gridParts: args.gridParts.map((r) => r.join('+')).join('/') } : {}),
        ...(args.flagPlacements ? { customFlags: args.flagPlacements.length } : {}),
      },
      gameId,
      args.client,
    );
    return { gameId, inviteCode };
  },
});

export const joinGame = mutation({
  args: {
    inviteCode: v.string(),
    name: v.string(),
    /** The joiner's favourite robot colours / racers, best first (#8411). */
    ranks: ranksValidator,
    client: clientStampValidator,
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db
      .query('games')
      .withIndex('by_inviteCode', (q) => q.eq('inviteCode', args.inviteCode.toLowerCase().trim()))
      .unique();
    if (!game) throw new Error('No game found for that invite code');

    // Already in the game (any status): just go there.
    const existing = await playerFor(ctx, game._id, userId);
    if (existing) return { gameId: game._id };

    const players = await gamePlayers(ctx, game._id);
    // #8400: a started game still takes players until its first turn plays.
    const turnOnePlayed = await hasPlayedTurnOne(ctx, game);
    const refusal = lateJoinRefusal({
      status: game.status,
      currentTurn: game.currentTurn,
      turnOnePlayed,
      seated: players.length,
      seats: gameSeats(game),
    });
    if (refusal) throw new Error(refusal);

    const name = cleanName(
      args.name,
      players.length,
      players.map((p) => p.name),
    );
    if (players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`The name "${name}" is taken in this game`);
    }

    await ctx.db.insert('players', {
      gameId: game._id,
      userId,
      name,
      seat: players.length,
      lastSeenTurn: 0,
      ...ranksField(kindOf(game), args.ranks),
    });
    if (game.status === 'active') await redealTurnOne(ctx, game, userId, name);
    await logFlow(
      ctx,
      'game-joined',
      { seat: players.length, ...(game.status === 'active' ? { lateJoin: true } : {}) },
      game._id,
      args.client,
    );
    return { gameId: game._id };
  },
});

/**
 * #8400: someone joined a started game before turn 1 played. Deal turn 1
 * again from the same seed with everyone in it, drop the programs already
 * sent (their cards are gone), restart the turn clock, and tell the others.
 */
async function redealTurnOne(
  ctx: MutationCtx,
  game: Doc<'games'>,
  joinerUserId: Id<'users'>,
  joinerName: string,
): Promise<void> {
  const players = await gamePlayers(ctx, game._id);
  const ops = opsFor(game);
  // Everyone keeps the robot colour / racer they were dealt; only the newcomer chooses.
  const picks = await dealAndRecord(ctx, game, players, true);
  const state = ops.createState(
    ops.resolveBoard(game.board),
    players.map((p) => p.name),
    game.seed,
    picks,
  );
  for (const sub of await turnSubmissions(ctx, game._id, 1)) await ctx.db.delete(sub._id);
  await ctx.db.patch(game._id, {
    state,
    lateJoiners: [...(game.lateJoiners ?? []), joinerName],
  });
  await startTurnClock(ctx, game, 1);
  await notifyOthers(
    ctx,
    game,
    players,
    joinerUserId,
    `${joinerName} joined, so turn 1 was dealt again. Pick your cards again.`,
  );
}

export const startGame = mutation({
  args: { gameId: v.id('games'), client: clientStampValidator },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game) throw new Error('Game not found');
    if (game.createdBy !== userId) throw new Error('Only the host can start the game');
    if (game.status !== 'lobby') throw new Error('Game already started');

    const players = await gamePlayers(ctx, game._id);
    if (players.length < MIN_PLAYERS) throw new Error('Need at least 2 players');
    const ops = opsFor(game);
    const board = ops.resolveBoard(game.board);
    if (players.length > ops.maxSeats(board)) {
      throw new Error(`${game.boardName} only fits ${ops.maxSeats(board)} players`);
    }

    // #8411: everyone gets their best-ranked robot colour (hex: racer) still
    // free, choosing in a seeded order so join order never matters; anyone who
    // ranked nothing draws from what is left. Written back so every screen
    // shows who is who.
    const picks = await dealAndRecord(ctx, game, players, false);

    const state = ops.createState(
      board,
      players.map((p) => p.name),
      game.seed,
      picks,
    );
    await ctx.db.patch(game._id, { status: 'active', currentTurn: 1, state });
    await startTurnClock(ctx, game, 1);
    await logFlow(
      ctx,
      'game-started',
      { playerCount: players.length, boardName: game.boardName },
      game._id,
      args.client,
    );
    await notifyOthers(ctx, game, players, userId, 'Game on — program your first turn!');
  },
});

/**
 * "Play again" (#8397): open a fresh lobby for everyone who played a finished
 * game, same host, same board (which the host can still change there). By
 * invite code and with no sign-in, like every TV call, because the TV is
 * where the button usually gets pressed. Only ever acts on a finished game,
 * and a second press (TV and a phone at once) returns the same new lobby.
 */
export const playAgain = mutation({
  args: { inviteCode: v.string(), client: clientStampValidator },
  handler: async (ctx, args) => {
    const game = await gameByCode(ctx, args.inviteCode);
    if (!game) throw new Error('No game found for that invite code');
    if (game.nextGameId) {
      const next = await ctx.db.get(game.nextGameId);
      if (next) return { gameId: next._id, inviteCode: next.inviteCode };
    }
    if (game.status !== 'finished') throw new Error('This game is not over yet');

    const players = await gamePlayers(ctx, game._id);
    const inviteCode = await uniqueInviteCode(ctx);
    const gameId = await ctx.db.insert('games', {
      ...rematchGame(game),
      seed: Math.floor(Math.random() * 1_000_000_000),
      inviteCode,
    });
    for (const seat of rematchSeats(players)) {
      await ctx.db.insert('players', { gameId, ...seat });
    }
    await ctx.db.patch(game._id, { nextGameId: gameId });
    const next = (await ctx.db.get(gameId))!;
    await logFlow(ctx, 'game-rematch', { from: game._id, playerCount: players.length }, gameId, args.client);
    await notifyOthers(
      ctx,
      next,
      players,
      await getAuthUserId(ctx),
      'Rematch! Everyone is in the new lobby.',
    );
    return { gameId, inviteCode };
  },
});

/**
 * The host picks another board in the game lobby (#8397): the rematch keeps
 * the last game's board until they do. Same game kind; a board with fewer
 * seats than players already seated is refused.
 */
export const setGameBoard = mutation({
  args: { gameId: v.id('games'), ...boardChoiceArgs, client: clientStampValidator },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game) throw new Error('Game not found');
    if (game.createdBy !== userId) throw new Error('Only the host can change the board');
    if (game.status !== 'lobby') throw new Error('The board can only change before the game starts');
    const hexGame = kindOf(game) === 'hex';
    const chosen = await resolveBoardChoice(ctx, userId, hexGame, args);
    const ops = opsFor(game);
    const seats = ops.maxSeats(ops.resolveBoard(chosen.board));
    const seated = (await gamePlayers(ctx, game._id)).length;
    if (seated > seats) {
      throw new Error(`${chosen.boardName} fits ${seats} players and ${seated} are seated`);
    }
    // undefined clears the snapshot: the default Proving Grounds stores none.
    await ctx.db.patch(game._id, { board: chosen.board, boardName: chosen.boardName });
    await logFlow(ctx, 'board-changed', { boardName: chosen.boardName }, game._id, args.client);
  },
});

/**
 * Leave a game lobby (no `seat`), or, as the host, clear someone else's seat
 * (#8397: a rematch seats everyone, including whoever went home). Seats are
 * packed again 0..n-1 so the seat order stays gap-free for startGame.
 */
export const leaveLobby = mutation({
  args: { gameId: v.id('games'), seat: v.optional(v.number()), client: clientStampValidator },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game) throw new Error('Game not found');
    if (game.status !== 'lobby') throw new Error('Seats only change before the game starts');
    const players = await gamePlayers(ctx, game._id);
    const leaving =
      args.seat === undefined
        ? players.find((p) => p.userId === userId)
        : players.find((p) => p.seat === args.seat);
    if (!leaving) throw new Error('Nobody is in that seat');
    if (leaving.userId !== userId && game.createdBy !== userId) {
      throw new Error('Only the host can clear someone else’s seat');
    }
    await ctx.db.delete(leaving._id);
    const rest = players.filter((p) => p._id !== leaving._id);
    for (const [seat, p] of rest.entries()) {
      if (p.seat !== seat) await ctx.db.patch(p._id, { seat });
    }
    await logFlow(
      ctx,
      'lobby-left',
      { byHost: leaving.userId !== userId, seat: leaving.seat },
      game._id,
      args.client,
    );
  },
});

/**
 * #8401: move a seat of a game under way to this device, Jackbox-style. For a
 * player whose phone dropped and who comes back on another device (or a
 * cleared browser, which is a new anonymous user). The seat's programs, cards
 * and history stay with the seat; only the device changes. The device it left
 * can take it back the same way.
 */
export const rejoinGame = mutation({
  args: { inviteCode: v.string(), seat: v.number(), client: clientStampValidator },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await gameByCode(ctx, args.inviteCode);
    if (!game) throw new Error('No game found for that invite code');
    const players = await gamePlayers(ctx, game._id);
    const target = players.find((p) => p.seat === args.seat);
    const refusal = rejoinRefusal({
      status: game.status,
      callerSeated: players.some((p) => p.userId === userId),
      seatTaken: target !== undefined,
    });
    if (refusal) throw new Error(refusal);
    await ctx.db.patch(target!._id, { userId, movedFrom: target!.userId });
    await logFlow(ctx, 'seat-rejoined', { seat: args.seat }, game._id, args.client);
    return { gameId: game._id };
  },
});

/**
 * For a device that is no longer in a game: did its seat move to another
 * device (#8401)? Then which, so it can offer to take it back. null = no.
 */
export const seatMoved = query({
  args: { gameId: v.id('games') },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const game = await ctx.db.get(args.gameId);
    if (!game || game.status !== 'active') return null;
    const seat = (await gamePlayers(ctx, game._id)).find((p) => p.movedFrom === userId);
    return seat ? { name: seat.name, seat: seat.seat, inviteCode: game.inviteCode } : null;
  },
});

/** Hard mode on or off (#8402): host only, before the start, like the turn timer. */
export const setHardMode = mutation({
  args: { gameId: v.id('games'), hardMode: v.boolean(), client: clientStampValidator },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game) throw new Error('Game not found');
    if (game.createdBy !== userId) throw new Error('Only the host can change hard mode');
    if (game.status !== 'lobby') throw new Error('Hard mode can only change before the game starts');
    await ctx.db.patch(game._id, { hardMode: args.hardMode || undefined });
    await logFlow(ctx, 'hard-mode-set', { hardMode: args.hardMode }, game._id, args.client);
  },
});

/**
 * A player re-ranks their favourite robot colours (hex: racers) in the lobby
 * (#8411). Nothing is held: the start deals everyone their best pick still
 * free, so two players may rank the same favourite and join order never
 * decides who gets it. Empty = no preference (draws whatever is left).
 */
export const setRanks = mutation({
  args: { gameId: v.id('games'), ranks: v.array(v.string()) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game) throw new Error('Game not found');
    if (game.status !== 'lobby') throw new Error('Favourites are set before the game starts');
    const me = await playerFor(ctx, game._id, userId);
    if (!me) throw new Error('You are not in this game');
    const ranks = cleanRanks(kindOf(game), args.ranks);
    // An old lobby's single racer pick is superseded by the ranking.
    await ctx.db.patch(me._id, { ranks, species: undefined });
  },
});

/**
 * A just-respawned robot's player tapped a re-entry facing (#8409): park it on
 * their seat so the TV turns the robot now, not after submit. Display only —
 * submitProgram's respawnFacing is what the engine uses. Stale turns and
 * robots that did not just respawn are ignored, never an error: this is
 * fire-and-forget from the phone and must never block a submission.
 */
export const pickRespawnFacing = mutation({
  args: {
    gameId: v.id('games'),
    facing: respawnFacingValidator,
    expectedTurn: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game || game.status !== 'active' || !game.state) return { stored: false as const };
    if (args.expectedTurn !== game.currentTurn) return { stored: false as const };
    const me = await playerFor(ctx, game._id, userId);
    if (!me) throw new Error('You are not in this game');
    const ops = opsFor(game);
    if (!ops.validFacing(args.facing)) throw new Error('That facing does not exist in this game');
    const robot = ops.actors(game.state as AnyState).find((r) => r.player === me.name);
    if (!robot?.justRespawned) return { stored: false as const };
    const prior = me.pendingFacing;
    if (prior && prior.turn === game.currentTurn && prior.facing === args.facing) {
      return { stored: true as const };
    }
    await ctx.db.patch(me._id, { pendingFacing: { turn: game.currentTurn, facing: args.facing } });
    return { stored: true as const };
  },
});

export const submitProgram = mutation({
  args: {
    gameId: v.id('games'),
    program: programValidator,
    /** Optional speech-bubble line shown over the robot in the replay. */
    taunt: v.optional(v.string()),
    /**
     * Re-entry facing for a just-respawned robot (default N when absent).
     * The engine ignores it for players whose robot didn't just respawn,
     * so the validator is the only server-side check needed.
     */
    respawnFacing: v.optional(respawnFacingValidator),
    /**
     * Announce a power-down for next turn — or stay down, from a powered-down
     * robot's one-tap turn. The engine gates it on the robot's state.
     */
    powerDown: v.optional(v.boolean()),
    /**
     * The turn the client built this program for. Convex retries a mutation
     * that loses an OCC race, and the retry re-runs against whatever state is
     * current — which after a concurrent execute is turn T+1 with a brand new
     * hand, so the card ids no longer validate. Reporting `stale` lets the
     * client drop the submission instead of surfacing a bogus card error.
     */
    expectedTurn: v.optional(v.number()),
    client: clientStampValidator,
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game || game.status !== 'active' || !game.state) {
      if (args.expectedTurn !== undefined && game && game.status === 'finished') {
        return { stale: true as const };
      }
      throw new Error('Game is not accepting programs');
    }
    const me = await playerFor(ctx, game._id, userId);
    if (!me) throw new Error('You are not in this game');

    if (args.expectedTurn !== undefined && args.expectedTurn !== game.currentTurn) {
      return { stale: true as const };
    }

    const ops = opsFor(game);
    const state = game.state as AnyState;
    const robot = ops.actors(state).find((r) => r.player === me.name);
    if (!robot || robot.eliminated) throw new Error(`Your ${ops.piece} is out of the game`);
    if (args.respawnFacing !== undefined && !ops.validFacing(args.respawnFacing)) {
      throw new Error('That facing does not exist in this game');
    }

    // Rebuild the program from the server-held hand: the client only chooses
    // WHICH cards go where; card contents come from our copy. Locked slots
    // are forced to null (the engine plays the locked card regardless).
    if (args.program.length !== 5) throw new Error('Program must have 5 registers');
    const hand = state.hands[me.name] ?? [];
    const used = new Set<string>();
    const program: AnyProgram = args.program.map((slot, i) => {
      if (ops.isLocked(robot, i + 1) || slot === null) return null;
      const card = hand.find((c) => c.id === slot.id);
      if (!card) throw new Error(`Card ${slot.id} is not in your hand`);
      if (used.has(card.id)) throw new Error(`Card ${slot.id} used twice`);
      used.add(card.id);
      return card;
    });

    const turn = game.currentTurn;
    const taunt = cleanTaunt(args.taunt);
    const prior = await ctx.db
      .query('submissions')
      .withIndex('by_game_turn_player', (q) =>
        q.eq('gameId', game._id).eq('turn', turn).eq('playerId', me._id),
      )
      .unique();
    if (prior) {
      await ctx.db.patch(prior._id, {
        program,
        taunt,
        respawnFacing: args.respawnFacing,
        powerDown: args.powerDown,
      });
    } else {
      await ctx.db.insert('submissions', {
        gameId: game._id,
        turn,
        playerId: me._id,
        program,
        taunt,
        respawnFacing: args.respawnFacing,
        powerDown: args.powerDown,
      });
    }

    await logFlow(ctx, 'program-submitted', { turn }, game._id, args.client);

    // Last active player in? Execute the turn authoritatively.
    const players = await gamePlayers(ctx, game._id);
    const submissions = await turnSubmissions(ctx, game._id, turn);
    if (waitingOnNames(game, players, submissions).length > 0) return { stale: false as const };

    await executeCurrentTurn(ctx, game, players, submissions, userId, args.client);
    return { stale: false as const };
  },
});

/**
 * The turn clock ran out (scheduled by startTurnClock). Official rule: every
 * player still programming gets their empty registers filled with random
 * cards from their hand, then the turn executes. A job for a turn that
 * already executed — or a game that ended — does nothing.
 */
export const turnTimeout = internalMutation({
  args: { gameId: v.id('games'), turn: v.number() },
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.gameId);
    if (!game || game.status !== 'active' || !game.state || game.currentTurn !== args.turn) return;
    // A clock restarted for the same turn (a late joiner, #8400) leaves the
    // old timer behind; it fires before the new deadline and does nothing.
    if (game.turnDeadline !== undefined && Date.now() < game.turnDeadline) return;
    const ops = opsFor(game);
    const state = game.state as AnyState;
    const players = await gamePlayers(ctx, game._id);
    const waiting = waitingOnNames(game, players, await turnSubmissions(ctx, game._id, args.turn));
    if (waiting.length === 0) return;

    const actors = ops.actors(state);
    for (const p of players.filter((pl) => waiting.includes(pl.name))) {
      const robot = actors.find((r) => r.player === p.name)!;
      // Seeded per (game, turn, seat) so a timed-out turn stays reproducible.
      const rng = createRng(game.seed + args.turn * 7919 + p.seat);
      const program = ops.autoFill(state.hands[p.name] ?? [], robot, rng);
      await ctx.db.insert('submissions', {
        gameId: game._id,
        turn: args.turn,
        playerId: p._id,
        program,
      });
    }
    await logFlow(ctx, 'turn-timeout', { turn: args.turn, autoFilled: waiting.length }, game._id);
    const timedOut = players.filter((p) => waiting.includes(p.name));
    await ctx.scheduler.runAfter(0, internal.push.send, {
      userIds: [...new Set(timedOut.map((p) => p.userId))],
      title: ops.title,
      body: `Time's up on turn ${args.turn} — your ${ops.piece} ran a random program.`,
      url: `/#/game/${game._id}`,
      tag: `game-${game._id}`,
    });
    await executeCurrentTurn(
      ctx,
      game,
      players,
      await turnSubmissions(ctx, game._id, args.turn),
      null,
    );
  },
});

/** Host sets the per-turn time limit while still in the lobby (0/absent = untimed). */
export const setTurnTimer = mutation({
  args: { gameId: v.id('games'), turnTimerMs: v.optional(v.number()), client: clientStampValidator },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game) throw new Error('Game not found');
    if (game.createdBy !== userId) throw new Error('Only the host can set the turn timer');
    if (game.status !== 'lobby') throw new Error('The turn timer can only change before the game starts');
    const turnTimerMs = clampTurnTimer(args.turnTimerMs);
    await ctx.db.patch(game._id, { turnTimerMs });
    await logFlow(ctx, 'turn-timer-set', { turnTimerMs: turnTimerMs ?? null }, game._id, args.client);
  },
});

export const markTurnSeen = mutation({
  args: { gameId: v.id('games'), turn: v.number() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game) throw new Error('Game not found');
    const me = await playerFor(ctx, game._id, userId);
    if (!me) throw new Error('You are not in this game');
    const seen = Math.min(Math.max(me.lastSeenTurn, args.turn), game.currentTurn - 1);
    if (seen !== me.lastSeenTurn) await ctx.db.patch(me._id, { lastSeenTurn: seen });
  },
});

/**
 * Poke the players everyone is waiting on (the async-friendly companion to
 * the optional turn timer — most games are untimed). Any member who isn't
 * being waited on may nudge; in a lobby only the host may, and it pings everyone else.
 * Rate-limited to one nudge per game per 12h so it can't become spam.
 */
export const nudge = mutation({
  args: { gameId: v.id('games'), client: clientStampValidator },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const game = await ctx.db.get(args.gameId);
    if (!game) throw new Error('Game not found');
    const me = await playerFor(ctx, game._id, userId);
    // A seatless host (#8387) runs the game, so they may nudge it too.
    const role = viewerRole(me !== null, game.createdBy === userId);
    if (role === null) throw new Error('You are not in this game');
    const senderName = me?.name ?? 'The host';

    const now = Date.now();
    const wait = (game.lastNudgeAt ?? 0) + NUDGE_COOLDOWN_MS - now;
    if (wait > 0) {
      throw new Error(`Already nudged recently — try again in ${Math.ceil(wait / 3_600_000)}h`);
    }

    const players = await gamePlayers(ctx, game._id);
    let targets: Id<'users'>[];
    let body: string;
    if (game.status === 'active' && game.state) {
      const submissions = await turnSubmissions(ctx, game._id, game.currentTurn);
      const waiting = waitingOnNames(game, players, submissions);
      if (me && waiting.includes(me.name)) {
        throw new Error('Submit your own program before nudging the others');
      }
      targets = players.filter((p) => waiting.includes(p.name)).map((p) => p.userId);
      body = `${senderName} is waiting on you — turn ${game.currentTurn}`;
    } else if (game.status === 'lobby') {
      if (game.createdBy !== userId) throw new Error('Only the host can nudge the lobby');
      targets = players.map((p) => p.userId).filter((u) => u !== userId);
      body = `${senderName} is waiting for you in the game lobby`;
    } else {
      throw new Error('This game is over — nobody left to nudge');
    }
    if (targets.length === 0) throw new Error('Nobody to nudge right now');

    await ctx.db.patch(game._id, { lastNudgeAt: now });
    await logFlow(ctx, 'nudge', { targets: targets.length }, game._id, args.client);
    await ctx.scheduler.runAfter(0, internal.push.send, {
      userIds: [...new Set(targets)],
      title: opsFor(game).title,
      body,
      url: `/#/game/${game._id}`,
      tag: `game-${game._id}`,
    });
  },
});

// ---------------------------------------------------------------------------
// Queries

export const myGames = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    const memberships = await ctx.db
      .query('players')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .collect();
    // Games I run without a seat (#8387) have no players row of mine.
    const seated = new Set(memberships.map((m) => m.gameId));
    const hosted = (
      await ctx.db
        .query('games')
        .withIndex('by_creator', (q) => q.eq('createdBy', userId))
        .collect()
    ).filter((g) => !seated.has(g._id));

    const entries: { game: Doc<'games'>; me: Doc<'players'> | null }[] = [
      ...hosted.map((game) => ({ game, me: null })),
    ];
    for (const me of memberships) {
      const game = await ctx.db.get(me.gameId);
      if (game) entries.push({ game, me });
    }

    const out = [];
    for (const { game, me } of entries) {
      const players = await gamePlayers(ctx, game._id);
      let waitingOn: string[] = [];
      if (game.status === 'active' && game.state) {
        const submissions = await turnSubmissions(ctx, game._id, game.currentTurn);
        waitingOn = waitingOnNames(game, players, submissions);
      }
      out.push({
        gameId: game._id,
        gameKind: kindOf(game),
        createdAt: game._creationTime,
        boardName: game.boardName,
        status: game.status,
        currentTurn: game.currentTurn,
        playerNames: players.map((p) => p.name),
        /** null = I host this game without a seat (#8387). */
        myName: me?.name ?? null,
        winner: game.winner ?? null,
        waitingOn,
        // A host without a seat watches on the TV, so what the TV has played is
        // what they have seen: the list must not name the winner before it does.
        unseenTurns: unseenTurns(game.currentTurn, me ? me.lastSeenTurn : (game.tvPlayedThrough ?? null)),
      });
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  },
});

/** Public lobby preview for the #/join/<code> page (pre-membership). */
export const gameByInvite = query({
  args: { inviteCode: v.string() },
  handler: async (ctx, args) => {
    const game = await ctx.db
      .query('games')
      .withIndex('by_inviteCode', (q) => q.eq('inviteCode', args.inviteCode.toLowerCase().trim()))
      .unique();
    if (!game) return null;
    const players = await gamePlayers(ctx, game._id);
    const userId = await getAuthUserId(ctx);
    const turnOnePlayed = await hasPlayedTurnOne(ctx, game);
    return {
      gameId: game._id,
      gameKind: kindOf(game),
      boardName: game.boardName,
      status: game.status,
      playerNames: players.map((p) => p.name),
      /** Seat numbers matching playerNames, for "Rejoin as" (#8401). */
      playerSeats: players.map((p) => p.seat),
      /** Seats on this game's board (custom boards may have fewer spawns). */
      seats: gameSeats(game),
      full: players.length >= gameSeats(game),
      /** Why a newcomer can't join (#8400: a started game takes them until turn 1 plays); null = they can. */
      joinRefusal: lateJoinRefusal({
        status: game.status,
        currentTurn: game.currentTurn,
        turnOnePlayed,
        seated: players.length,
        seats: gameSeats(game),
      }),
      alreadyJoined: userId !== null && players.some((p) => p.userId === userId),
    };
  },
});

/** Everything one member needs to render a game; hands are caller-scoped. */
export const game = query({
  args: { gameId: v.id('games') },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const game = await ctx.db.get(args.gameId);
    if (!game) return null;
    const me = await playerFor(ctx, game._id, userId);
    const role = viewerRole(me !== null, game.createdBy === userId);
    if (role === null) return null;

    const players = await gamePlayers(ctx, game._id);
    const state = game.state as GameState | undefined;
    const submissions =
      game.status === 'active'
        ? await turnSubmissions(ctx, game._id, game.currentTurn)
        : [];
    const submitted = new Set(submissions.map((s) => s.playerId));
    const looks = looksFor(game, players);

    return {
      gameId: game._id,
      /** 'classic' (Drone Derby) or 'hex' (Hedgerow Hustle); picks the screens. */
      gameKind: kindOf(game),
      boardName: game.boardName,
      /** Board snapshot for the lobby thumbnail; active games carry it in state. */
      board: game.status === 'lobby' ? gameBoard(game) : null,
      /** Seats on this game's board — 2–6, one per spawn dock (see gameByInvite). */
      seats: gameSeats(game),
      status: game.status,
      inviteCode: game.inviteCode,
      currentTurn: game.currentTurn,
      winner: game.winner ?? null,
      isHost: game.createdBy === userId,
      /**
       * true = I created this game and hold no seat (#8387): the screens show
       * it the way the TV does, and every my* field below is null.
       */
      hostOnly: role === 'host',
      mySeat: me?.seat ?? null,
      myName: me?.name ?? null,
      myLastSeenTurn: me?.lastSeenTurn ?? null,
      mySubmitted: me ? submitted.has(me._id) : null,
      players: players.map((p, i) => ({
        name: p.name,
        seat: p.seat,
        isHost: p.userId === game.createdBy,
        submitted: submitted.has(p._id),
        /** Hedgerow Hustle racer dealt; null = not started yet (or a classic game). */
        species: p.species ?? null,
        ...lookView(looks[i], p),
      })),
      waitingOn: state ? waitingOnNames(game, players, submissions) : [],
      /** Epoch ms when games.nudge next succeeds (rate limit). */
      nudgeAvailableAt: (game.lastNudgeAt ?? 0) + NUDGE_COOLDOWN_MS,
      /** Per-turn limit (ms) and when the current turn auto-fills; null = untimed. */
      turnTimerMs: game.turnTimerMs ?? null,
      turnDeadline: game.turnDeadline ?? null,
      /** Last turn a TV finished replaying; null = no TV has reported (#8396). */
      tvPlayedThrough: game.tvPlayedThrough ?? null,
      /** The rematch lobby "Play again" opened (#8397); null = none yet. */
      nextGameId: game.nextGameId ?? null,
      /** Who joined after the start, turn 1 dealt again for them (#8400). */
      lateJoiners: game.lateJoiners ?? [],
      /** Hard mode (#8402): the programming screens show no ghost preview. */
      hardMode: game.hardMode === true,
      state: state ? sanitizeState(state, me?.name ?? null) : null,
    };
  },
});

/** One executed turn for replay; prevState is sanitized (no hands/decks). */
export const turn = query({
  args: { gameId: v.id('games'), turn: v.number() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const me = await playerFor(ctx, args.gameId, userId);
    if (!me) {
      const game = await ctx.db.get(args.gameId);
      if (!game || viewerRole(false, game.createdBy === userId) === null) return null;
    }

    const row = await ctx.db
      .query('turns')
      .withIndex('by_game_turn', (q) => q.eq('gameId', args.gameId).eq('turn', args.turn))
      .unique();
    if (!row) return null;
    return {
      turn: row.turn,
      executedAt: row.executedAt,
      events: row.events,
      taunts: (row.taunts ?? {}) as Record<string, string>,
      prevState: sanitizeState(row.prevState as GameState, null),
    };
  },
});

// ---------------------------------------------------------------------------
// TV viewer — no sign-in. The invite code is the key: anyone holding it can
// already join the game, and these return only public information (no hands,
// no deck, no programs).

async function gameByCode(ctx: QueryCtx, inviteCode: string): Promise<Doc<'games'> | null> {
  return await ctx.db
    .query('games')
    .withIndex('by_inviteCode', (q) => q.eq('inviteCode', inviteCode.toLowerCase().trim()))
    .unique();
}

/** Shared-screen view of a game: board, players with ✓/⏳, countdown, winner. */
export const tvGame = query({
  args: { inviteCode: v.string() },
  handler: async (ctx, args) => {
    const game = await gameByCode(ctx, args.inviteCode);
    if (!game) return null;
    const players = await gamePlayers(ctx, game._id);
    const state = game.state as GameState | undefined;
    const submissions =
      game.status === 'active' ? await turnSubmissions(ctx, game._id, game.currentTurn) : [];
    const submitted = new Set(submissions.map((s) => s.playerId));
    const looks = looksFor(game, players);
    return {
      gameId: game._id,
      gameKind: kindOf(game),
      boardName: game.boardName,
      board: game.status === 'lobby' ? gameBoard(game) : null,
      seats: gameSeats(game),
      status: game.status,
      inviteCode: game.inviteCode,
      currentTurn: game.currentTurn,
      /** Last turn any TV finished replaying; a TV that opens mid-replay plays that turn too. */
      tvPlayedThrough: game.tvPlayedThrough ?? null,
      winner: game.winner ?? null,
      players: players.map((p, i) => ({
        name: p.name,
        seat: p.seat,
        isHost: p.userId === game.createdBy,
        submitted: submitted.has(p._id),
        /** Hedgerow Hustle racer dealt; null = not started yet (or a classic game). */
        species: p.species ?? null,
        ...lookView(looks[i], p),
        /** Facing a respawned robot's player has tapped this turn (#8409); null = none. */
        pendingFacing:
          game.status === 'active' && p.pendingFacing?.turn === game.currentTurn
            ? p.pendingFacing.facing
            : null,
      })),
      waitingOn: state ? waitingOnNames(game, players, submissions) : [],
      turnTimerMs: game.turnTimerMs ?? null,
      turnDeadline: game.turnDeadline ?? null,
      /** Invite code of the rematch lobby (#8397); the TV follows it. null = none yet. */
      nextInviteCode: game.nextGameId ? ((await ctx.db.get(game.nextGameId))?.inviteCode ?? null) : null,
      state: state ? sanitizeState(state, null) : null,
    };
  },
});

/**
 * The TV reports how far it has replayed (#8396), so phones in controller mode
 * can keep the winner hidden until the final replay is over. No sign-in, like
 * every TV call; it only ever moves forward and carries nothing but a number.
 */
export const tvPlayed = mutation({
  args: { inviteCode: v.string(), turn: v.number() },
  handler: async (ctx, args) => {
    const game = await ctx.db
      .query('games')
      .withIndex('by_inviteCode', (q) => q.eq('inviteCode', args.inviteCode.toLowerCase().trim()))
      .unique();
    if (!game || game.status === 'lobby') return;
    const turn = Math.min(Math.max(0, Math.floor(args.turn)), game.currentTurn - 1);
    if (turn > (game.tvPlayedThrough ?? -1)) await ctx.db.patch(game._id, { tvPlayedThrough: turn });
  },
});

/** One executed turn for the TV's replay — same shape as games.turn. */
export const tvTurn = query({
  args: { inviteCode: v.string(), turn: v.number() },
  handler: async (ctx, args) => {
    const game = await gameByCode(ctx, args.inviteCode);
    if (!game) return null;
    const row = await ctx.db
      .query('turns')
      .withIndex('by_game_turn', (q) => q.eq('gameId', game._id).eq('turn', args.turn))
      .unique();
    if (!row) return null;
    return {
      turn: row.turn,
      executedAt: row.executedAt,
      events: row.events,
      taunts: (row.taunts ?? {}) as Record<string, string>,
      prevState: sanitizeState(row.prevState as GameState, null),
    };
  },
});
