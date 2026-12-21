// #8391: express (fast) and plain (slow) belts differ by shape and colour, not
// just by animation speed, so they read apart at a glance and with motion off.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConveyorSprite } from './sprites';

const html = (express: boolean, curve?: 'cw' | 'ccw') =>
  renderToStaticMarkup(<ConveyorSprite dir="N" express={express} curve={curve} />);
const chevrons = (s: string) => (s.match(/<polyline/g) ?? []).length;

describe('belt looks (2D)', () => {
  it('an express belt has double chevrons, a plain belt single ones', () => {
    // Three stacks plus the two wrap stacks, doubled; two stacks plus two wrap stacks.
    expect(chevrons(html(true))).toBe(10);
    expect(chevrons(html(false))).toBe(4);
  });

  it('an express belt has a lit cyan lane and rails; a plain belt does not', () => {
    expect(html(true)).toContain('rgba(90, 225, 255, 0.9)');
    expect(html(true)).toContain('rgba(40, 170, 230, 0.26)');
    expect(html(false)).not.toContain('rgba(90, 225, 255, 0.9)');
    expect(html(false)).not.toContain('rgba(40, 170, 230, 0.26)');
  });

  it('curved belts carry the same lane and rail cue', () => {
    expect(html(true, 'cw')).toContain('rgba(90, 225, 255, 0.9)');
    expect(html(false, 'ccw')).not.toContain('rgba(90, 225, 255, 0.9)');
  });
});
