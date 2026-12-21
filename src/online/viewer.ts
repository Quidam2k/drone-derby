// Who is looking at an online game, and what they may see (#8387). Pure, so
// the Convex queries and the tests share one copy — like gameKinds.ts.
//
// A game's host is whoever created it (games.createdBy). Since #8387 the host
// can run a game without a seat: then they have no players row, see the game
// the way the TV does (no hand), and cannot program a robot.

import type { GameState, PlayerId } from '../engine';

/** 'player' holds a seat; 'host' created the game without one; null = neither. */
export type ViewerRole = 'player' | 'host' | null;

export function viewerRole(hasSeat: boolean, isCreator: boolean): ViewerRole {
  if (hasSeat) return 'player';
  return isCreator ? 'host' : null;
}

/**
 * Strip secrets from an engine GameState before it leaves the server: the
 * shared deck is server-only, and only the caller's own hand survives. null =
 * a viewer without a seat (the TV, a seatless host, a replay's prevState):
 * no hand at all. Both games keep their secrets in the same two fields.
 */
export function sanitizeState(state: GameState, myName: PlayerId | null): GameState {
  const hands: GameState['hands'] = {};
  if (myName !== null && state.hands[myName]) hands[myName] = state.hands[myName];
  return { ...state, deck: { drawPile: [], discardPile: [] }, hands };
}
