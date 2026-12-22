// One classic program card: picture, name, priority. The hand, the registers and
// the player cards in a replay all draw this.

import type { Card } from '../engine';
import { CardArt, cardFamily } from './cardArt/CardArt';
import { CARD_HELP, CARD_LABEL, CARD_MOTION, cardTitle } from './cards';

export function CardFace({ card, small }: { card: Card; small?: boolean }) {
  return (
    <span
      className={`card-face${small ? ' small' : ''}`}
      data-family={cardFamily(CARD_MOTION[card.type])}
      title={cardTitle(CARD_LABEL[card.type], CARD_HELP[card.type], card.priority)}
    >
      <CardArt motion={CARD_MOTION[card.type]} size={small ? 26 : 34} className="card-glyph" />
      <span className="card-name">{CARD_LABEL[card.type]}</span>
      <span className="card-priority">{card.priority}</span>
    </span>
  );
}
