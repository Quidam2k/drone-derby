import type { CSSProperties, ReactNode } from 'react';
import type { GameState } from '../../engine';
import { countCheckpoints } from '../../engine';
import { Confetti } from '../Confetti';
import { colourOf } from '../../online/robotColours';
import { RobotPortrait } from '../RobotPortrait';

interface GameOverScreenProps {
  winner: string | null;
  /** Final game state, for the per-player summary; omit to skip it. */
  finalState?: GameState | null;
  /** Omit to hide Play again (the TV has nobody to start a game). */
  onNewGame?: () => void;
  /** Extra actions (e.g. the online history browser button). */
  children?: ReactNode;
}

export function GameOverScreen({ winner, finalState, onNewGame, children }: GameOverScreenProps) {
  const target = finalState ? countCheckpoints(finalState.board) : 0;
  const winnerSeat = finalState ? finalState.robots.findIndex((r) => r.player === winner) : -1;
  // Winner first, then by flags, then by lives left; ties keep seat order.
  const table = (finalState?.robots ?? [])
    .map((r, seat) => ({ r, colour: colourOf(r, seat) }))
    .sort(
      (a, b) =>
        Number(b.r.player === winner) - Number(a.r.player === winner) ||
        b.r.checkpoints - a.r.checkpoints ||
        b.r.lives - a.r.lives,
    );
  const winnerColour = winnerSeat >= 0 ? colourOf(finalState?.robots[winnerSeat], winnerSeat) : 0;
  return (
    <div
      className="screen center-screen gameover-screen classic-gameover"
      style={{ '--seat': `var(--player-${winnerColour})` } as CSSProperties}
    >
      {winner && <Confetti />}
      {winnerSeat >= 0 && (
        <div className="gameover-winner-portrait gameover-winner-robot" aria-hidden="true">
          <RobotPortrait colour={winnerColour} />
        </div>
      )}
      <h1>{winner ? `🏆 ${winner} wins!` : 'Everyone is scrap. Nobody wins.'}</h1>
      {finalState && (
        <div className="gameover-stats" data-testid="gameover-stats">
          {table.map(({ r, colour }) => (
            <div
              key={r.player}
              className={`gameover-stat-row${r.eliminated ? ' eliminated' : ''}${r.player === winner ? ' winner' : ''}`}
            >
              <RobotPortrait colour={colour} />
              <span className="gameover-stat-name">
                {r.player}
                {r.player === winner ? ' 🏆' : r.eliminated ? ' — scrapped' : ''}
              </span>
              <span className="gameover-stat-detail">
                ⚑ {r.checkpoints}/{target} · {r.eliminated ? '♡♡♡' : '♥'.repeat(r.lives) + '♡'.repeat(Math.max(0, 3 - r.lives))}
              </span>
            </div>
          ))}
        </div>
      )}
      {onNewGame && (
        <button className="primary big" onClick={onNewGame} data-testid="play-again">
          Play again
        </button>
      )}
      {children}
    </div>
  );
}
