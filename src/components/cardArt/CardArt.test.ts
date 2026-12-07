// CardArt (glow-up G2, #7555): families and turn-arrow geometry.
import { describe, expect, it } from 'vitest';
import { cardFamily, turnPath } from './CardArt';
import { CARD_MOTION } from '../cards';
import { CARD_MOTION as HEX_MOTION } from '../../hex/components/hexCards';

const nums = (s: string) => (s.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);

describe('cardFamily', () => {
  it('sorts motions into colour families', () => {
    expect(cardFamily({ kind: 'forward', steps: 2 })).toBe('move');
    expect(cardFamily({ kind: 'back' })).toBe('back');
    for (const d of [-60, -90, -120]) expect(cardFamily({ kind: 'turn', degrees: d })).toBe('left');
    for (const d of [60, 90, 120]) expect(cardFamily({ kind: 'turn', degrees: d })).toBe('right');
    expect(cardFamily({ kind: 'turn', degrees: 180 })).toBe('around');
  });

  it('every card in both games has a picture', () => {
    expect(Object.keys(CARD_MOTION)).toHaveLength(7);
    expect(Object.keys(HEX_MOTION)).toHaveLength(9);
  });
});

describe('turnPath', () => {
  const angles = [60, 90, 120, 180];

  it('stays inside the 48x48 view box', () => {
    for (const a of [...angles, -60, -90, -120]) {
      const { d, head } = turnPath(a);
      for (const n of [...nums(d.replace(/A [^ ]+ [^ ]+ 0 [01] [01] /, 'A ')), ...nums(head)]) {
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(48);
      }
    }
  });

  it('a left turn is the mirror of the right turn', () => {
    for (const a of [60, 90, 120]) {
      const r = nums(turnPath(a).head);
      const l = nums(turnPath(-a).head);
      for (let i = 0; i < r.length; i += 2) {
        expect(l[i]).toBeCloseTo(48 - r[i], 6);
        expect(l[i + 1]).toBeCloseTo(r[i + 1], 6);
      }
    }
  });

  it('the arrowhead tip points the way the card turns', () => {
    const [tipX, tipY] = nums(turnPath(90).head);
    expect(tipX).toBeGreaterThan(30); // right of the stem
    const [, u] = nums(turnPath(180).head);
    expect(u).toBeGreaterThan(25); // a U-turn points back down
    expect(tipY).toBeLessThan(25);
  });
});
