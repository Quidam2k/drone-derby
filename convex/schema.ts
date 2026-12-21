import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { authTables } from '@convex-dev/auth/server';

// GameState / EventLog / Program are the engine's JSON types; they're stored
// opaquely (v.any) — the engine is the schema authority, and queries are
// responsible for stripping secrets (hands, the shared deck) before
// returning state.
export default defineSchema({
  ...authTables,

  games: defineTable({
    boardName: v.string(),
    seed: v.number(),
    status: v.union(v.literal('lobby'), v.literal('active'), v.literal('finished')),
    inviteCode: v.string(),
    createdBy: v.id('users'),
    /** 1-based turn currently being programmed; 0 while in the lobby. */
    currentTurn: v.number(),
    winner: v.optional(v.union(v.string(), v.null())),
    /** Current authoritative engine GameState; absent until the host starts. */
    state: v.optional(v.any()),
    /**
     * BoardDef snapshot taken at createGame for custom-board games; absent
     * means the built-in board. Later edits/deletes of the source board
     * never touch this game.
     */
    board: v.optional(v.any()),
    /**
     * Which game this is: classic Drone Derby or Hedgerow Hustle (the hex
     * fork). Absent = classic — every game from before the fork. For a hex
     * game `board` is always present and holds a HexBoardDef.
     */
    gameKind: v.optional(v.union(v.literal('classic'), v.literal('hex'))),
    /** When the last nudge push went out — rate-limits games.nudge. */
    lastNudgeAt: v.optional(v.number()),
    /** Per-turn time limit in ms; absent = untimed (the default). */
    turnTimerMs: v.optional(v.number()),
    /** Epoch ms the current turn auto-fills at; set only while a timed game is active. */
    turnDeadline: v.optional(v.number()),
    /**
     * Last turn a TV screen reported having finished replaying (#8396). Phones
     * in controller mode hold the winner back until it reaches the final turn.
     * Absent = no TV has ever reported for this game.
     */
    tvPlayedThrough: v.optional(v.number()),
    /**
     * The rematch lobby "Play again" opened from this finished game (#8397).
     * Every screen still on this game follows it there.
     */
    nextGameId: v.optional(v.id('games')),
    /**
     * Names who joined after the start, before turn 1 played (#8400); turn 1
     * was dealt again for each. Phones say so while turn 1 is on.
     */
    lateJoiners: v.optional(v.array(v.string())),
    /** Hard mode (#8402): no ghost move preview for anyone. Absent = ghosts on. */
    hardMode: v.optional(v.boolean()),
  })
    .index('by_inviteCode', ['inviteCode'])
    // myGames lists games a host runs without a seat (#8387).
    .index('by_creator', ['createdBy']),

  /**
   * Player-made boards (level editors). `board` is an engine BoardDef, or a
   * HexBoardDef when `gameKind` is 'hex' (a Hedgerow Hustle course).
   */
  boards: defineTable({
    name: v.string(),
    createdBy: v.id('users'),
    board: v.any(),
    /** Absent = classic Drone Derby: every board from before the hex fork. */
    gameKind: v.optional(v.literal('hex')),
    updatedAt: v.number(),
    /** Set when published to the gallery; absent = private. */
    publishedAt: v.optional(v.number()),
    /** Self-reported byline shown in the gallery (players are anonymous). */
    authorName: v.optional(v.string()),
    /** Name+byline snapshot of the board this was forked from; absent = not a fork. */
    forkedFrom: v.optional(v.object({ name: v.string(), authorName: v.string() })),
  })
    .index('by_creator', ['createdBy'])
    .index('by_publishedAt', ['publishedAt']),

  players: defineTable({
    gameId: v.id('games'),
    userId: v.id('users'),
    /** Display name; doubles as the engine PlayerId — unique within a game. */
    name: v.string(),
    seat: v.number(),
    /** Last executed turn this player has watched; drives auto-replay. */
    lastSeenTurn: v.number(),
    /**
     * Hedgerow Hustle only: the racer (RacerId) this player picked in the
     * lobby. Absent = no pick yet; startGame fills every gap, so it is set
     * for every player of a started hex game.
     */
    species: v.optional(v.string()),
    /**
     * Favourite robot colours (classic) or racers (hex), best first (#8411).
     * The player's phone remembers them and sends them on create/join, and
     * the start deals everyone their best pick still free, in a seeded order.
     */
    ranks: v.optional(v.array(v.string())),
    /** Classic only: the robot colour id dealt at the start (#8411). */
    colour: v.optional(v.string()),
    /**
     * The device (anonymous user) this seat last moved away from (#8401). That
     * device is told where its seat went and can take it back.
     */
    movedFrom: v.optional(v.id('users')),
    /**
     * Re-entry facing a just-respawned robot's player has tapped but not yet
     * submitted (#8409), so the TV can turn the robot at once. Public (the
     * TV query returns it); `turn` stamps it so it dies when the turn moves
     * on. The submission's own respawnFacing is still what the engine uses.
     */
    pendingFacing: v.optional(
      v.object({
        turn: v.number(),
        facing: v.union(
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
        ),
      }),
    ),
  })
    .index('by_game', ['gameId'])
    .index('by_user', ['userId'])
    .index('by_game_user', ['gameId', 'userId']),

  turns: defineTable({
    gameId: v.id('games'),
    turn: v.number(),
    /** GameState the turn started from — exactly what ReplayPlayer needs. */
    prevState: v.any(),
    /** EventLog emitted by executeTurn. */
    events: v.any(),
    /** Speech-bubble lines submitted with this turn's programs, by player name. */
    taunts: v.optional(v.any()),
    executedAt: v.number(),
  }).index('by_game_turn', ['gameId', 'turn']),

  pushSubscriptions: defineTable({
    userId: v.id('users'),
    /** Push-service URL; the natural dedupe key (one row per browser). */
    endpoint: v.string(),
    /** Encryption keys from PushSubscription.toJSON(), as web-push wants them. */
    keys: v.object({ p256dh: v.string(), auth: v.string() }),
  })
    .index('by_user', ['userId'])
    .index('by_endpoint', ['endpoint']),

  /**
   * Client crash reports and playtest notes (src/services/telemetry.ts).
   * Write-only from browsers via telemetry.log; read via the dashboard or
   * `npx convex run telemetry:recent`. `_creationTime` orders it.
   */
  telemetry: defineTable({
    kind: v.string(),
    message: v.string(),
    data: v.optional(v.any()),
    /** { href, ua, sessionId, ts } captured client-side. */
    context: v.any(),
    userId: v.optional(v.id('users')),
  }),

  submissions: defineTable({
    gameId: v.id('games'),
    turn: v.number(),
    playerId: v.id('players'),
    /** Server-validated Program; never returned by queries to other players. */
    program: v.any(),
    /** Optional speech-bubble line, shown over the robot in the turn replay. */
    taunt: v.optional(v.string()),
    /**
     * Re-entry facing chosen by a just-respawned robot's player; applied by
     * the engine at the start of the turn. The engine ignores it for robots
     * that didn't just respawn, so no extra validation here. Compass letters
     * for Drone Derby, 0–5 for Hedgerow Hustle; submitProgram refuses the
     * other game's kind.
     */
    respawnFacing: v.optional(
      v.union(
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
      ),
    ),
    /**
     * True = announce a power-down for next turn (or, from an already
     * powered-down robot's one-tap turn, stay down). The engine gates it on
     * the robot's state, so no extra validation here either.
     */
    powerDown: v.optional(v.boolean()),
  })
    .index('by_game_turn', ['gameId', 'turn'])
    .index('by_game_turn_player', ['gameId', 'turn', 'playerId']),
});
