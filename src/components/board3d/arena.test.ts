// The derby hall's floor plan (#8435): scenery must never get between a player
// and the board, or stand in the drop round it, at any board size we ship.
import { describe, expect, it } from 'vitest';
import { BUILTIN_BOARDS } from '../../engine';
import { APRON, arenaPlan, FLOOR_Y, MOAT, type ArenaBox } from './arena';
import { TILT_MIN } from './viewMath';

const SIZES = [
  ...new Set(
    Object.values(BUILTIN_BOARDS).map((b) => {
      const { width, height } = b.factory();
      return `${width}x${height}`;
    }),
  ),
  '4x4',
  '24x19',
].map((s) => s.split('x').map(Number) as [number, number]);

const all = (w: number, h: number): ArenaBox[] => {
  const p = arenaPlan(w, h);
  return [...p.stands, ...p.towers, p.screen, ...p.props];
};

describe.each(SIZES)('arena round a %ix%i board', (w, h) => {
  it('keeps everything off the apron and out of the drop', () => {
    const { apron } = arenaPlan(w, h);
    expect(apron.hw).toBeGreaterThan(w / 2 + MOAT + APRON);
    expect(apron.hd).toBeGreaterThan(h / 2 + MOAT + APRON);
    for (const b of all(w, h)) {
      const clear = Math.abs(b.x) - b.hw >= apron.hw || Math.abs(b.z) - b.hd >= apron.hd;
      expect(clear, JSON.stringify(b)).toBe(true);
    }
  });

  it('never blocks the flattest camera from the near edge of the deck', () => {
    const rise = Math.tan((TILT_MIN * Math.PI) / 180);
    for (const b of all(w, h)) {
      const gap = Math.max(Math.abs(b.x) - b.hw - w / 2, Math.abs(b.z) - b.hd - h / 2);
      expect(b.top, JSON.stringify(b)).toBeLessThanOrEqual(gap * rise);
    }
  });

  it('stands on the shop floor, the same way every time', () => {
    for (const b of all(w, h)) expect(b.top).toBeGreaterThan(FLOOR_Y);
    expect(arenaPlan(w, h)).toEqual(arenaPlan(w, h));
  });
});
