// #8413 — how a belt bump presents itself, in both games, and that an event a
// build doesn't know (a newer server) never crashes the replay.
import { describe, expect, it } from 'vitest';
import type { EngineEvent } from '../../engine';
import type { HexEvent } from '../../hex/engine';
import { eventPoints, interestOf } from '../board3d/directorMath';
import { lungeShape } from '../board3d/robotAnim';
import { EVENT_SOUND } from '../../services/audio';
import { caption as hexCaption, eventDuration as hexDuration, eventSound } from '../../hex/components/hexEventPresentation';
import { applyEvent as hexApply } from '../../hex/components/hexVisualState';
import { bumpCaption, caption, eventDuration } from './eventPresentation';
import { applyEvent, type VisualState } from './visualState';

const P = (x: number, y: number) => ({ x, y });
const clash: EngineEvent = {
  type: 'conveyor-bumped',
  reason: 'clash',
  riders: [
    { player: 'Ann', from: P(4, 5), to: P(5, 5) },
    { player: 'Bo', from: P(6, 5), to: P(5, 5) },
  ],
};

describe('belt bump presentation (#8413)', () => {
  it('says why the riders stayed put', () => {
    expect(caption(clash)).toBe('Ann and Bo meet on the belts and bounce back');
    expect(bumpCaption('swap', ['Ann', 'Bo'], 'robot')).toBe('Ann and Bo meet head-on and bounce back');
    expect(bumpCaption('robot', ['Ann'], 'robot')).toBe('Ann is stopped by a robot ahead and bounces back');
    expect(bumpCaption('robot', ['Ann', 'Bo', 'Cy'], 'racer')).toBe(
      'Ann, Bo and Cy are stopped by racers ahead and bounce back',
    );
  });

  it('holds long enough for the slide in and back, with the wall-bump thud', () => {
    expect(eventDuration(clash)).toBe(650);
    expect(EVENT_SOUND['conveyor-bumped']).toBe('thud');
    expect(interestOf(clash)).toBe(0.5);
  });

  it('frames every rider and the square it was bound for', () => {
    const ctx = { width: 10, height: 10, robotAt: () => null };
    expect(eventPoints(clash, ctx)).toEqual([P(4, 5), P(5, 5), P(6, 5), P(5, 5)]);
  });

  it('moves nobody on the board', () => {
    const v = { robots: [], register: 0 } as unknown as VisualState;
    expect(applyEvent(v, clash)).toBe(v);
  });

  it('the lunge starts and ends home, and peaks at the bump', () => {
    expect(lungeShape(0)).toBe(0);
    expect(lungeShape(1)).toBeCloseTo(0);
    expect(lungeShape(0.4)).toBeCloseTo(1);
    expect(lungeShape(0.2)).toBeGreaterThan(0.5);
  });

  it('Hedgerow Hustle says it in racer words, with its bump sound', () => {
    const e: HexEvent = {
      type: 'conveyor-bumped',
      reason: 'robot',
      riders: [{ player: 'Fox', from: { q: 4, r: 4 }, to: { q: 5, r: 4 } }],
    };
    expect(hexCaption(e)).toBe('Fox is stopped by a racer ahead and bounces back');
    expect(hexDuration(e)).toBe(650);
    expect(eventSound(e)).toEqual({ name: 'bump' });
  });

  it('an event this build does not know never crashes the replay', () => {
    const unknown = { type: 'from-a-newer-server', player: 'Ann' } as unknown as EngineEvent;
    const v = { robots: [], register: 0 } as unknown as VisualState;
    expect(applyEvent(v, unknown)).toBe(v);
    expect(eventDuration(unknown)).toBe(400);
    expect(caption(unknown)).toBe('');
    expect(interestOf(unknown)).toBe(0);
    expect(eventPoints(unknown, { width: 1, height: 1, robotAt: () => null })).toEqual([]);
    const hexUnknown = unknown as unknown as HexEvent;
    expect(hexDuration(hexUnknown)).toBe(400);
    expect(hexCaption(hexUnknown)).toBe('');
    expect(hexApply(v as never, hexUnknown)).toBe(v);
  });
});
