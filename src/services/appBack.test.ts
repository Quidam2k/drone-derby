import { describe, expect, it } from 'vitest';
import { backAction, keyGoesBack, showAppBack } from './appBack';

describe('app Back button (#8398)', () => {
  it('shows only in the installed app', () => {
    expect(showAppBack('game', false)).toBe(false);
    expect(showAppBack('game', true)).toBe(true);
  });
  it('is hidden on home only', () => {
    expect(showAppBack('home', true)).toBe(false);
  });
  it('shows on the TV routes (a TV running the installed app has a mouse)', () => {
    expect(showAppBack('tv', true)).toBe(true);
    expect(showAppBack('tvEntry', true)).toBe(true);
  });
  it('Escape and Backspace go back on the TV routes, but never while typing', () => {
    const div = { tagName: 'DIV' } as unknown as EventTarget;
    const input = { tagName: 'INPUT' } as unknown as EventTarget;
    expect(keyGoesBack('tv', 'Escape', div)).toBe(true);
    expect(keyGoesBack('tvEntry', 'Backspace', div)).toBe(true);
    expect(keyGoesBack('tvEntry', 'Backspace', input)).toBe(false);
    expect(keyGoesBack('tv', 'a', div)).toBe(false);
    expect(keyGoesBack('game', 'Escape', div)).toBe(false);
  });
  it('shows on every other screen', () => {
    for (const name of ['game', 'hotseat', 'editor', 'join', 'gallery', 'rules', 'hex', 'hexEditor'] as const) {
      expect(showAppBack(name, true)).toBe(true);
    }
  });
  it('goes home when there is nothing to go back to', () => {
    expect(backAction(1)).toBe('home');
    expect(backAction(4)).toBe('back');
  });
});
