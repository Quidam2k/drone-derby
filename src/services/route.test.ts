import { describe, expect, it } from 'vitest';
import { inviteCodeFrom, isLocalHost, parseHash, tvCodeFrom, tvPathToHash } from './route';

describe('isLocalHost (12/15 playtest: a localhost join link reached nobody)', () => {
  it('flags this machine and home-network addresses', () => {
    for (const h of ['localhost', 'LOCALHOST', '127.0.0.1', '[::1]', '::1', '192.168.1.20', '10.0.0.5', '172.20.1.1', 'solace.local'])
      expect(isLocalHost(h), h).toBe(true);
  });
  it('leaves public hosts alone', () => {
    for (const h of ['drone-derby.pages.dev', 'abc.drone-derby.pages.dev', '172.32.0.1', '8.8.8.8', 'localhost.example.com'])
      expect(isLocalHost(h), h).toBe(false);
  });
});

describe('parseHash', () => {
  it('parses every route', () => {
    expect(parseHash('#/')).toEqual({ name: 'home' });
    expect(parseHash('#/hotseat')).toEqual({ name: 'hotseat' });
    expect(parseHash('#/editor')).toEqual({ name: 'editor' });
    expect(parseHash('#/editor/abc123')).toEqual({ name: 'editor', boardId: 'abc123' });
    expect(parseHash('#/game/g42')).toEqual({ name: 'game', gameId: 'g42' });
    expect(parseHash('#/join/xyz')).toEqual({ name: 'join', code: 'xyz' });
    expect(parseHash('#/join/xyz/couch')).toEqual({ name: 'join', code: 'xyz', couch: true });
    expect(parseHash('#/join/xyz/other')).toEqual({ name: 'join', code: 'xyz' });
    expect(parseHash('#/tv/abc234')).toEqual({ name: 'tv', code: 'abc234' });
    expect(parseHash('#/tv/ABC234')).toEqual({ name: 'tv', code: 'abc234' });
    expect(parseHash('#/tv')).toEqual({ name: 'tvEntry' });
    expect(parseHash('#/tv/')).toEqual({ name: 'tvEntry' });
    expect(parseHash('#/gallery')).toEqual({ name: 'gallery' });
    expect(parseHash('#/rules')).toEqual({ name: 'rules' });
    expect(parseHash('#/hex')).toEqual({ name: 'hex' });
    expect(parseHash('#/hex/editor')).toEqual({ name: 'hexEditor' });
    expect(parseHash('#/hex/editor/b7')).toEqual({ name: 'hexEditor', boardId: 'b7' });
    expect(parseHash('#/hex/other')).toEqual({ name: 'hex' });
  });

  it('falls back to home for empty or unknown hashes', () => {
    expect(parseHash('')).toEqual({ name: 'home' });
    expect(parseHash('#')).toEqual({ name: 'home' });
    expect(parseHash('#/nonsense')).toEqual({ name: 'home' });
    // routes that require an argument fall back when it's missing
    expect(parseHash('#/game')).toEqual({ name: 'home' });
    expect(parseHash('#/join')).toEqual({ name: 'home' });
  });
});

describe('inviteCodeFrom (#16315: a pasted join link must join)', () => {
  it('takes a bare code, trimmed and lower-cased', () => {
    expect(inviteCodeFrom('  AbC23x ')).toBe('abc23x');
  });

  it('pulls the code out of a full join link', () => {
    expect(inviteCodeFrom('https://drone-derby.pages.dev/#/join/abc123')).toBe('abc123');
    expect(inviteCodeFrom('https://drone-derby.pages.dev/?render=dom#/join/ABC123')).toBe('abc123');
  });

  it('ignores the couch suffix and accepts a TV link too', () => {
    expect(inviteCodeFrom('https://x.dev/#/join/abc123/couch')).toBe('abc123');
    expect(inviteCodeFrom('http://localhost:5173/#/tv/qrs789')).toBe('qrs789');
  });

  it('leaves text with no link in it as typed', () => {
    expect(inviteCodeFrom('')).toBe('');
    expect(inviteCodeFrom('https://example.com/')).toBe('https://example.com/');
  });
});

describe('inviteCodeFrom trailing punctuation', () => {
  it('drops a full stop pasted after the link', () => {
    expect(inviteCodeFrom('Join me: https://x.dev/#/join/abc123.')).toBe('abc123');
  });
});

describe('TV short address (#8383)', () => {
  it('turns /tv paths into hash routes, forgiving case, slashes and spaces', () => {
    expect(tvPathToHash('/tv')).toBe('#/tv');
    expect(tvPathToHash('/tv/')).toBe('#/tv');
    expect(tvPathToHash('/TV')).toBe('#/tv');
    expect(tvPathToHash('/tv/abc234')).toBe('#/tv/abc234');
    expect(tvPathToHash('/tv/ABC234/')).toBe('#/tv/abc234');
    expect(tvPathToHash('/tv/abc%20234')).toBe('#/tv/abc234');
  });
  it('leaves every other path alone', () => {
    for (const p of ['/', '/tvx', '/tv/abc/extra', '/game/tv', '/hex'])
      expect(tvPathToHash(p), p).toBeNull();
  });
  it('reads a typed code, a pasted link, or a remote-capitalised one', () => {
    expect(tvCodeFrom('ABC 234')).toBe('abc234');
    expect(tvCodeFrom(' abc234 ')).toBe('abc234');
    expect(tvCodeFrom('abc-234')).toBe('abc234');
    expect(tvCodeFrom('drone-derby.pages.dev/tv/ABC234')).toBe('abc234');
    expect(tvCodeFrom('https://drone-derby.pages.dev/#/join/abc234/couch')).toBe('abc234');
  });
});
