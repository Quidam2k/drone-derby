import { describe, expect, it } from 'vitest';
import { AUTO_APPLY_WINDOW_MS, shouldAutoApply } from './swUpdate';

describe('shouldAutoApply', () => {
  it('takes a waiting build when the page is hidden', () => {
    expect(shouldAutoApply({ hidden: true, msSinceLoad: 999_999, interacted: true })).toBe(true);
  });
  it('takes it right after load before any interaction', () => {
    expect(shouldAutoApply({ hidden: false, msSinceLoad: 2_000, interacted: false })).toBe(true);
  });
  it('asks once the player has touched something', () => {
    expect(shouldAutoApply({ hidden: false, msSinceLoad: 2_000, interacted: true })).toBe(false);
  });
  it('asks once the load window has passed', () => {
    expect(
      shouldAutoApply({ hidden: false, msSinceLoad: AUTO_APPLY_WINDOW_MS + 1, interacted: false }),
    ).toBe(false);
  });
});
