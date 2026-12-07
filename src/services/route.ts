// Hash-based navigation — no router dependency. Routes:
//   #/            lobby (or hot-seat when Convex is not configured)
//   #/hotseat     pass & play on this device
//   #/editor      level editor (local draft; works without a backend)
//   #/editor/<id> level editor on a cloud-saved board
//   #/game/<id>   online game screen
//   #/join/<code> join via invite link
//   #/join/<code>/couch  the TV's QR: join, and play this game as a couch controller
//   #/tv/<code>   shared big-screen view of a game (no sign-in)
//   #/gallery     published-board gallery
//   #/rules       how-to-play (works without a backend)
//   #/hex         Hedgerow Hustle preview, pass & play (works without a backend)
//   #/hex/editor  Hedgerow Hustle course editor (local draft; works without a backend)
//   #/hex/editor/<id>  the course editor on a cloud-saved hex board (H5b-2)

import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'hotseat' }
  | { name: 'editor'; boardId?: string }
  | { name: 'game'; gameId: string }
  | { name: 'join'; code: string; couch?: true }
  | { name: 'tv'; code: string }
  | { name: 'gallery' }
  | { name: 'rules' }
  | { name: 'hex' }
  | { name: 'hexEditor'; boardId?: string };

export function parseHash(hash: string): Route {
  const [head, arg, extra] = hash.replace(/^#\/?/, '').split('/');
  if (head === 'hex' && arg === 'editor') {
    return extra ? { name: 'hexEditor', boardId: extra } : { name: 'hexEditor' };
  }
  if (head === 'hotseat') return { name: 'hotseat' };
  if (head === 'editor') return arg ? { name: 'editor', boardId: arg } : { name: 'editor' };
  if (head === 'game' && arg) return { name: 'game', gameId: arg };
  if (head === 'join' && arg) {
    return extra === 'couch' ? { name: 'join', code: arg, couch: true } : { name: 'join', code: arg };
  }
  if (head === 'tv' && arg) return { name: 'tv', code: arg.toLowerCase() };
  if (head === 'gallery') return { name: 'gallery' };
  if (head === 'rules') return { name: 'rules' };
  if (head === 'hex') return { name: 'hex' };
  return { name: 'home' };
}

function subscribe(cb: () => void): () => void {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseHash(hash);
}

export function navigate(to: string): void {
  window.location.hash = to;
}

export function tvUrl(code: string): string {
  return `${location.origin}${location.pathname}#/tv/${code}`;
}

export function inviteUrl(code: string): string {
  return `${location.origin}${location.pathname}#/join/${code}`;
}

/**
 * The invite code in whatever a player typed or pasted: a bare code, or a
 * whole join / TV link (#16315: a pasted link used to be cut to 12 characters
 * by the input and joined nothing).
 */
export function inviteCodeFrom(text: string): string {
  const t = text.trim();
  const m = t.match(/#\/(?:join|tv)\/([a-z0-9]+)/i);
  return (m ? m[1] : t).toLowerCase();
}

/** The TV's QR target: joining through it makes this phone a controller for that game. */
export function couchInviteUrl(code: string): string {
  return `${inviteUrl(code)}/couch`;
}
