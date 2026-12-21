import { lockedRegisterCount } from '../../engine';
import type { VisualState } from '../replay/visualState';
import { focusRobot } from '../../services/viewSettings';
import { colourOf } from '../../online/robotColours';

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
}

export function PlayerStrip({ visual, checkpointTarget, activeSeat, status }: PlayerStripProps) {
  return (
    <div className="player-strip" data-testid={status ? 'tv-status' : undefined}>
      {visual.robots.map((r, seat) => {
        const badge = status?.(seat) ?? null;
        return (
        <div
          key={r.player}
          className={`player-card${seat === activeSeat ? ' active' : ''}${r.eliminated ? ' eliminated' : ''}${badge?.ready ? ' ready' : ''}`}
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
          <div className="player-name">
            <span className="player-swatch" style={{ background: `var(--player-${colourOf(r, seat)})` }} />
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
        </div>
        );
      })}
    </div>
  );
}
