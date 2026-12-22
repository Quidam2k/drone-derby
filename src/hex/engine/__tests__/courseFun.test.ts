// Does the showcase course play well? A handful of simulated races (courseSim),
// with floors well under what 20-race runs scored when it was designed
// (4 racers: 100% won on flags, median 15 turns, 95% of racers scored).

import { expect, it } from 'vitest';
import { HEDGE_GARDEN } from '../boards';
import { simulateCourse } from './courseSim';

it('Hedge Garden races end on the flags, in good time, with everybody in it', () => {
  const r = simulateCourse(HEDGE_GARDEN, 4, 5);
  expect(r.byFlags).toBeGreaterThanOrEqual(0.8);
  expect(r.medianTurns).toBeGreaterThanOrEqual(6);
  expect(r.medianTurns).toBeLessThanOrEqual(20);
  expect(r.scored).toBeGreaterThanOrEqual(0.7);
  // The ants are the point of the course: racers ride them all race long.
  expect(r.events['conveyor-moved']).toBeGreaterThan(20);
}, 30_000);
