// Ranked picks (#8411): each player ranks their favourite robot colours (or
// Hedgerow Hustle racers), and when the game starts everyone gets their best
// pick still free. Join order never matters: who chooses first is a seeded
// shuffle (a "serial dictatorship"), so conflicts are settled at random but
// reproducibly. Pure — the server deals with it and the lobby previews it.

import { createRng, shuffle } from '../engine';

export interface RankSeat<T> {
  /** Favourites, best first. Entries not in the pool, and repeats, are ignored. */
  ranks?: readonly T[] | null;
  /** Already dealt (a started game a latecomer joins): kept as is, never moved. */
  fixed?: T | null;
}

/**
 * One item of `pool` per seat, in seat order. Fixed seats keep theirs; the rest
 * choose in a seeded random order, each taking its highest-ranked free item;
 * any seat whose ranks are all gone (or empty) then draws from what is left in
 * a seeded random order. Same (seats, pool, seed) -> same result. Throws if a
 * fixed item is not in the pool, if two seats hold the same fixed item, or if
 * there are more seats than pool items.
 */
export function assignByRank<T>(seats: readonly RankSeat<T>[], pool: readonly T[], seed: number): T[] {
  if (seats.length > pool.length) throw new Error('More players than choices');

  const taken = new Set<T>();
  const result: (T | undefined)[] = seats.map((seat) => {
    const f = seat.fixed;
    if (f === null || f === undefined) return undefined;
    if (!pool.includes(f)) throw new Error(`"${String(f)}" is not one of the choices`);
    if (taken.has(f)) throw new Error(`"${String(f)}" was dealt twice`);
    taken.add(f);
    return f;
  });

  const rng = createRng(seed);
  const order = shuffle(
    seats.flatMap((_, i) => (result[i] === undefined ? [i] : [])),
    rng,
  );
  for (const i of order) {
    const best = (seats[i].ranks ?? []).find((r) => pool.includes(r) && !taken.has(r));
    if (best !== undefined) {
      result[i] = best;
      taken.add(best);
    }
  }

  const left = shuffle(
    pool.filter((p) => !taken.has(p)),
    rng,
  );
  return result.map((r) => (r !== undefined ? r : left.shift()!));
}

/** Toggle an item in a rank list: append it if absent, remove it (later ones move up) if present. */
export function toggleRank<T>(ranks: readonly T[], item: T): T[] {
  return ranks.includes(item) ? ranks.filter((r) => r !== item) : [...ranks, item];
}

/** A rank's place as players say it: "1st", "2nd", "3rd", "4th"… */
export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
}
