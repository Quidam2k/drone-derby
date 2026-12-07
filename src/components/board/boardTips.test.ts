import { describe, expect, it } from 'vitest';
import { classicCellTips, hexCellTips } from './boardTips';

describe('boardTips', () => {
  const classic = {
    width: 2,
    height: 1,
    tiles: [[{ kind: 'trapdoor', registers: [2, 4] }, { kind: 'floor' }]],
    walls: [{ x: 1, y: 0 }],
    lasers: [],
    pushers: [{ pos: { x: 1, y: 0 }, registers: [1, 3, 5] }],
    flags: [{ pos: { x: 0, y: 0 }, n: 2 }],
  };

  it('names a classic cell\'s pieces, with exact registers', () => {
    expect(classicCellTips(classic, { x: 0, y: 0 })).toEqual([
      'Trap door: opens into a pit on registers 2 and 4.',
      expect.stringMatching(/^Flag 2: /),
    ]);
    expect(classicCellTips(classic, { x: 1, y: 0 })).toEqual([
      'Pusher: shoves you 1 space on registers 1, 3 and 5.',
      expect.stringMatching(/^Wall: /),
    ]);
    expect(classicCellTips(classic, { x: 2, y: 0 })).toEqual([]);
  });

  it('names a hex cell\'s pieces; off-board and bare floor say nothing', () => {
    const hex = {
      cells: { '0,0': { kind: 'floor' }, '1,0': { kind: 'trapdoor', registers: [3] } },
      walls: [],
      crushers: [{ pos: { q: 0, r: 0 }, registers: [2] }],
    };
    expect(hexCellTips(hex, { q: 1, r: 0 })).toEqual(['Trap door: opens into a pit on register 3.']);
    expect(hexCellTips(hex, { q: 0, r: 0 })).toEqual([expect.stringMatching(/^Crusher: .* on register 2\.$/)]);
    expect(hexCellTips({ ...hex, crushers: [] }, { q: 0, r: 0 })).toEqual([]);
    expect(hexCellTips(hex, { q: 5, r: 5 })).toEqual([]);
  });
});
