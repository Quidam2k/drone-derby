// Hedgerow Hustle hot-seat: screen flow + game state. The twin of
// src/store/gameStore.ts — same setup → handoff → programming → replay →
// gameover machine, its own save key, the hex engine. Seeding happens HERE
// (Date.now is fine outside the engine); turn seed = initialSeed + turn.

import { create } from 'zustand';
import type {
  Facing,
  GameState,
  HexBoardDef,
  HexEventLog,
  PlayerId,
  Program,
  RacerId,
} from '../engine';
import { FIRST_MEADOW, createGame, executeTurn, isGameOver } from '../engine';
import { logFlowEvent, logTelemetry } from '../../services/telemetry';

export type HexScreen = 'setup' | 'handoff' | 'programming' | 'replay' | 'gameover';

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const SAVE_KEY = 'hh-hotseat';
/** 2: racers carry a species (H3). An older save starts clean. */
const SAVE_VERSION = 2;

/** Everything a reload needs. `lastTurn` is not saved: a resume skips the replay. */
interface Persisted {
  screen: HexScreen;
  game: GameState | null;
  initialSeed: number;
  /** Seat index currently programming (or about to, on the handoff screen). */
  currentSeat: number;
  pendingPrograms: Record<PlayerId, Program>;
  /** Respawn facing choices from just-respawned seats, applied at turn start. */
  pendingFacings: Record<PlayerId, Facing>;
  /** Players announcing a power-down (or staying down), applied at turn end. */
  pendingPowerDown: PlayerId[];
  /** Hard mode (#8402): no ghost move preview. Absent (older saves) = off. */
  hardMode?: boolean;
}

interface LastTurn {
  events: HexEventLog;
  /** State the turn started from — the replay folds events on top of this. */
  prevState: GameState;
}

interface HexGameStore extends Persisted {
  lastTurn: LastTurn | null;
  /** Set when the engine threw executing a turn; the game is left standing. */
  turnError: string | null;

  /** `species[i]` is seat i's racer — one of each per game. */
  startGame: (playerNames: string[], species: RacerId[], board?: HexBoardDef, hardMode?: boolean) => void;
  beginProgramming: () => void;
  submitProgram: (program: Program, respawnFacing?: Facing, powerDown?: boolean) => void;
  finishReplay: () => void;
  newGame: () => void;
}

const FRESH: Persisted = {
  screen: 'setup',
  game: null,
  initialSeed: 0,
  currentSeat: 0,
  pendingPrograms: {},
  pendingFacings: {},
  pendingPowerDown: [],
};

function firstActiveSeat(game: GameState, from = 0): number {
  for (let i = from; i < game.racers.length; i++) {
    if (!game.racers[i].eliminated) return i;
  }
  return -1;
}

function save(s: Persisted): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!s.game) return void localStorage.removeItem(SAVE_KEY);
    const saved: Persisted & { version: number } = {
      version: SAVE_VERSION,
      screen: s.screen,
      game: s.game,
      initialSeed: s.initialSeed,
      currentSeat: s.currentSeat,
      pendingPrograms: s.pendingPrograms,
      pendingFacings: s.pendingFacings,
      pendingPowerDown: s.pendingPowerDown,
      ...(s.hardMode ? { hardMode: true } : {}),
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(saved));
  } catch {
    // Failing to save a game must never take down the game it protects.
  }
}

/**
 * The game a save resumes to, or null if it cannot be played on. A save taken
 * mid replay resumes at the next handoff (or game over): the turn was already
 * applied before the save, so only re-watching it is lost. One taken with a
 * hand open goes back to the handoff too: whoever wakes the device next may
 * not be the player whose cards those are.
 */
export function resumeSave(saved: Persisted & { version: number }): Persisted | null {
  const game = saved.game;
  if (saved.version !== SAVE_VERSION || !game?.racers?.length || !game.board?.cells) return null;
  if (!game.racers.every((r) => Array.isArray(game.hands?.[r.player]))) return null;
  if (saved.screen === 'gameover' || isGameOver(game)) return { ...saved, screen: 'gameover' };
  const midTurn = saved.screen === 'handoff' || saved.screen === 'programming';
  const seat = midTurn ? saved.currentSeat : firstActiveSeat(game);
  if (!game.racers[seat] || game.racers[seat].eliminated) return null;
  return { ...saved, screen: 'handoff', currentSeat: seat };
}

function load(): Persisted | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return resumeSave(JSON.parse(raw));
  } catch {
    // A corrupt save is worth exactly one clean start.
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // Storage unavailable — nothing to clear.
    }
    return null;
  }
}

export const useHexGameStore = create<HexGameStore>((set, get) => ({
  ...(load() ?? FRESH),
  lastTurn: null,
  turnError: null,

  startGame: (playerNames, species, board, hardMode = false) => {
    const seed = Date.now() % 1_000_000_000;
    const game = createGame(board ?? FIRST_MEADOW, playerNames, seed, species);
    set({ ...FRESH, game, initialSeed: seed, screen: 'handoff', lastTurn: null, turnError: null, hardMode });
    logFlowEvent('hex-hotseat-game-started', {
      boardName: game.board.name,
      playerCount: game.racers.length,
      racers: species,
      seed,
    });
    save(get());
  },

  beginProgramming: () => {
    set({ screen: 'programming' });
    save(get());
  },

  submitProgram: (program, respawnFacing, powerDown) => {
    const { game, currentSeat, pendingPrograms, pendingFacings, pendingPowerDown, initialSeed } =
      get();
    if (!game) return;
    const player = game.racers[currentSeat].player;
    const programs = { ...pendingPrograms, [player]: program };
    const facings =
      respawnFacing !== undefined ? { ...pendingFacings, [player]: respawnFacing } : pendingFacings;
    const powerDowns = powerDown ? [...pendingPowerDown, player] : pendingPowerDown;

    const nextSeat = firstActiveSeat(game, currentSeat + 1);
    if (nextSeat !== -1) {
      // More players to program: pass the device (hands stay secret).
      set({
        pendingPrograms: programs,
        pendingFacings: facings,
        pendingPowerDown: powerDowns,
        currentSeat: nextSeat,
        screen: 'handoff',
      });
      save(get());
      return;
    }

    // Everyone has submitted — execute the turn.
    const seed = initialSeed + game.turn;
    let result: { state: GameState; events: HexEventLog };
    try {
      result = executeTurn(game, programs, seed, { respawnFacing: facings, powerDown: powerDowns });
    } catch (err) {
      // Capture the exact repro key, then leave the game standing.
      logTelemetry('error', `hex hot-seat turn failed: ${errorText(err)}`, {
        seed,
        turn: game.turn,
        boardName: game.board.name,
        playerCount: game.racers.length,
        programs,
        powerDown: powerDowns,
        respawnFacing: facings,
        stack: err instanceof Error ? err.stack : undefined,
      });
      set({ turnError: errorText(err) });
      return;
    }

    set({
      game: result.state,
      lastTurn: { events: result.events, prevState: game },
      pendingPrograms: {},
      pendingFacings: {},
      pendingPowerDown: [],
      turnError: null,
      screen: 'replay',
    });
    save(get());
  },

  finishReplay: () => {
    const { game } = get();
    if (!game) return;
    if (isGameOver(game)) {
      logFlowEvent('hex-hotseat-game-finished', {
        turns: game.turn,
        winner: game.winner !== null,
        playerCount: game.racers.length,
      });
      set({ screen: 'gameover' });
    } else {
      set({ currentSeat: firstActiveSeat(game), screen: 'handoff' });
    }
    save(get());
  },

  newGame: () => {
    set({ ...FRESH, lastTurn: null, turnError: null });
    save(get());
  },
}));
