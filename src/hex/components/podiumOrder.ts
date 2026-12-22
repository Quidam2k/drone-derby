import type { GameState, RacerId } from '../engine';

/** Finishing order for the podium: the winner, then flags, still racing, lives. */
export function podiumOrder(game: Pick<GameState, 'racers' | 'winner'>): { species: RacerId; seat: number }[] {
  return game.racers
    .map((r, seat) => ({ r, seat }))
    .filter(({ r }) => r.species !== undefined)
    .sort(
      (a, b) =>
        Number(b.r.player === game.winner) - Number(a.r.player === game.winner) ||
        b.r.checkpoints - a.r.checkpoints ||
        Number(a.r.eliminated) - Number(b.r.eliminated) ||
        b.r.lives - a.r.lives ||
        a.seat - b.seat,
    )
    .map(({ r, seat }) => ({ species: r.species!, seat }));
}
