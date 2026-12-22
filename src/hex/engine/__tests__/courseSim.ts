// Whole simulated races on a course, for judging whether it PLAYS well, not
// just whether it is valid. Each bot looks at a couple of dozen ways to play
// its hand, previews each with the real engine, and takes the one that ends
// nearest its next flag: roughly a sensible player who never plans around the
// others. Seeded, so a course always scores the same.

import { createRng, type Rng } from '../../../engine/rng';
import { allHexes, flagAt, tileAt, wallBlocked } from '../board';
import { executeTurn, isGameOver } from '../execute';
import type { HexEvent } from '../events';
import { FACINGS, hexKey, opposite, step } from '../hex';
import { previewProgram } from '../preview';
import { RACERS, isLocked } from '../racers';
import { createGame } from '../setup';
import type { Card, GameState, HexBoardDef, PlayerId, Program } from '../types';

const TRIES = 24;

/** Walking distance from every hex to flag `n`, round walls and pits. */
function distancesTo(board: HexBoardDef, n: number): Map<string, number> {
  const goal = allHexes(board).find((h) => flagAt(board, h) === n)!;
  const dist = new Map([[hexKey(goal), 0]]);
  const queue = [goal];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const f of FACINGS) {
      const from = step(cur, f);
      const t = tileAt(board, from);
      if (!t || t.kind === 'pit' || dist.has(hexKey(from)) || wallBlocked(board, from, opposite(f))) continue;
      dist.set(hexKey(from), dist.get(hexKey(cur))! + 1);
      queue.push(from);
    }
  }
  return dist;
}

export interface CourseReport {
  games: number;
  /** Share of games won by touching every flag. */
  byFlags: number;
  /** Middle game's length, in turns. */
  medianTurns: number;
  /** Per game: racers lost, changes of leader, and racers shoving racers. */
  deaths: number;
  leadChanges: number;
  shoves: number;
  /** Share of racers with at least one flag when the race ended. */
  scored: number;
  /** Events per game, by type. */
  events: Record<string, number>;
}

/** One turn of a simulated race: the state it started from, and what happened. */
export interface SimTurn {
  prevState: GameState;
  events: HexEvent[];
}

/** Bot race number `g` on a course, turn by turn. The same arguments always give the same race. */
export function simulateRace(board: HexBoardDef, players: number, g: number, maxTurns = 30): { turns: SimTurn[]; state: GameState } {
  const flags = allHexes(board).filter((h) => flagAt(board, h) !== null).length;
  const dist = Array.from({ length: flags }, (_, i) => distancesTo(board, i + 1));
  const rng = createRng(7000 + g);
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const roster = RACERS.map((r) => ({ r, k: rng() })).sort((a, b) => a.k - b.k);
  let state = createGame(board, ids, 100 + g, ids.map((_, i) => roster[i].r.id));
  const turns: SimTurn[] = [];
  while (!isGameOver(state) && turns.length < maxTurns) {
    const programs: Record<PlayerId, Program> = {};
    for (const r of state.racers) if (!r.eliminated) programs[r.player] = choose(state, r.player, dist, flags, rng);
    const result = executeTurn(state, programs, 9000 + g * 100 + turns.length);
    turns.push({ prevState: state, events: result.events as HexEvent[] });
    state = result.state;
  }
  return { turns, state };
}

export function simulateCourse(board: HexBoardDef, players: number, games: number, maxTurns = 30): CourseReport {
  const total = { byFlags: 0, deaths: 0, leadChanges: 0, shoves: 0, scored: 0 };
  const events: Record<string, number> = {};
  const lengths: number[] = [];

  for (let g = 0; g < games; g++) {
    const { turns, state } = simulateRace(board, players, g, maxTurns);
    let leader = '';
    turns.forEach((turn, i) => {
      for (const e of turn.events) {
        events[e.type] = (events[e.type] ?? 0) + 1 / games;
        if (e.type === 'life-lost') total.deaths++;
        if (e.type === 'racer-moved' && e.pushed) total.shoves++;
        if (e.type === 'game-won' && e.reason === 'checkpoints') total.byFlags++;
      }
      const after = turns[i + 1]?.prevState ?? state;
      const best = Math.max(...after.racers.map((r) => r.checkpoints));
      const front = after.racers.filter((r) => r.checkpoints === best);
      if (best > 0 && front.length === 1 && front[0].player !== leader) {
        if (leader) total.leadChanges++;
        leader = front[0].player;
      }
    });
    total.scored += state.racers.filter((r) => r.checkpoints > 0).length / players;
    lengths.push(turns.length);
  }
  lengths.sort((a, b) => a - b);
  return {
    games,
    byFlags: total.byFlags / games,
    medianTurns: lengths[Math.floor(games / 2)],
    deaths: total.deaths / games,
    leadChanges: total.leadChanges / games,
    shoves: total.shoves / games,
    scored: total.scored / games,
    events,
  };
}

function choose(state: GameState, player: PlayerId, dist: Map<string, number>[], flags: number, rng: Rng): Program {
  const racer = state.racers.find((r) => r.player === player)!;
  let best: Program = [null, null, null, null, null];
  let bestScore = -Infinity;
  for (let t = 0; t < TRIES; t++) {
    const hand: Card[] = [...state.hands[player]];
    const program: Program = [1, 2, 3, 4, 5].map((r) =>
      isLocked(racer, r) ? null : hand.splice(Math.floor(rng() * hand.length), 1)[0] ?? null,
    );
    let pos = racer.pos;
    let claimed = racer.checkpoints;
    let dead = false;
    for (const e of previewProgram(state, player, program)) {
      if ((e.type === 'racer-moved' || e.type === 'conveyor-moved' || e.type === 'racer-teleported') && e.player === player) pos = e.to;
      if (e.type === 'checkpoint-claimed') claimed = e.checkpoint;
      if (e.type === 'racer-fell' || e.type === 'racer-destroyed') dead = true;
    }
    const left = claimed >= flags ? 0 : (dist[claimed].get(hexKey(pos)) ?? 30);
    const score = claimed * 100 - left - (dead ? 80 : 0);
    if (score > bestScore) [best, bestScore] = [program, score];
  }
  return best;
}
