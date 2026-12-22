// The card each robot is playing at a point in a replay (#8435), for the player
// cards. Read from the events already shown and nothing else, so a card can
// never appear before it has been revealed.

import type { Card, EventLog, PlayerId } from '../../engine';

export function cardsInPlay(events: EventLog, cursor: number): Record<PlayerId, Card> {
  const cards: Record<PlayerId, Card> = {};
  for (let i = Math.min(cursor, events.length) - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === 'register-started') break; // earlier registers are over
    if (e.type === 'card-revealed') cards[e.player] = e.card;
  }
  return cards;
}
