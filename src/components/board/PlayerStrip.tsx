import type { CSSProperties } from 'react';
import { lockedRegisterCount, type Card, type PlayerId } from '../../engine';
import type { VisualState } from '../replay/visualState';
import { focusRobot } from '../../services/viewSettings';
import { colourOf } from '../../online/robotColours';
import { CardFace } from '../CardFace';
import { RobotPortrait } from '../RobotPortrait';

/** TV only (#8388): the done/waiting badge each seat's card wears. */
export type SeatStatus = (seat: number) => { text: string; ready: boolean } | null;

interface PlayerStripProps {
  visual: VisualState;
  /** Total checkpoints on the board (the winning target). */
  checkpointTarget: number;
  /** Seat index to highlight (the player currently acting), if any. */
  activeSeat?: number;
  /** TV only: a done/waiting badge on each card. */
  status?: SeatStatus;
  /** Replays only: the card each robot is playing right now (see cardsInPlay). */
  cards?: Record<PlayerId, Card>;
}

export function PlayerStrip({ visual, checkpointTarget, activeSeat, status, cards }: PlayerStripProps) {
  return (
    <div className="player-strip" data-testid={status ? 'tv-status' : undefined}>
      {visual.robots.map((r, seat) => {
        const badge = status?.(seat) ?? null;
        const colour = colourOf(r, seat);
        const card = cards?.[r.player];
        return (
        <div
          key={r.player}
          className={`player-card robot-card${seat === activeSeat ? ' active' : ''}${r.eliminated ? ' eliminated' : ''}${badge?.ready ? ' ready' : ''}`}
          style={{ '--seat': `var(--player-${colour})` } as CSSProperties}
          // 12/15 playtest: click a player to zoom to that robot (3D board).
          role="button"
          tabIndex={0}
          title={`Show ${r.player}'s robot on the board`}
          data-testid={`player-card-${seat}`}
          onClick={() => focusRobot(r.player)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            focusRobot(r.player);
          }}
        >
          <RobotPortrait colour={colour} />
          <div className="player-name">
            {r.player}
            {r.eliminated && <span className="player-out"> — out</span>}
            {badge && <span className="seat-status">{badge.text}</span>}
          </div>
          <div className="player-stats">
            <span className="stat" title="lives">
              {'♥'.repeat(r.lives)}
              {'♡'.repeat(Math.max(0, 3 - r.lives))}
            </span>
            <span className="stat" title="checkpoints">
              ⚑ {r.checkpoints}/{checkpointTarget}
            </span>
            {lockedRegisterCount(r.damage) > 0 && (
              <span className="stat locked-stat" title="locked registers">
                🔒{lockedRegisterCount(r.damage)}
              </span>
            )}
          </div>
          <div className="damage-pips" title={`damage ${r.damage}/10`}>
            {Array.from({ length: 10 }, (_, i) => (
              <span key={i} className={`pip${i < r.damage ? ' hit' : ''}`} />
            ))}
          </div>
          {/* The slot is there from the start, so a reveal never shifts the row. */}
          {cards && <div className="card-in-play">{card && <CardFace card={card} small />}</div>}
        </div>
        );
      })}
    </div>
  );
}
