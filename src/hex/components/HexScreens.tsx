// The small hot-seat screens around the board: setup, the player strip and
// game over. They reuse the classic screens' CSS classes, so the two games
// look like one app.

import { useState } from 'react';
import type { GameState, HexBoardDef } from '../engine';
import { countCheckpoints, lockedRegisterCount } from '../engine';
import type { HexVisual } from './hexVisualState';

const MIN_PLAYERS = 2;

export function HexSetup({
  board,
  onStart,
}: {
  board: HexBoardDef;
  onStart: (names: string[]) => void;
}) {
  const [names, setNames] = useState<string[]>(['', '']);
  // One seat per spawn on the board.
  const seats = Object.values(board.cells).filter((t) => t.kind === 'spawn').length;
  const trimmed = names.map((n) => n.trim());
  const valid = trimmed.every((n) => n.length > 0) && new Set(trimmed).size === trimmed.length;

  return (
    <div className="screen center-screen setup-screen">
      <h1 className="title brand">Hedgerow Hustle</h1>
      <p className="subtitle">
        A woodland race on a hex course — early preview. Same rules as Drone Derby, six ways to
        face, soft and hard turns. Pass &amp; play on <strong>{board.name}</strong>.
      </p>

      <div className="setup-players">
        {names.map((name, i) => (
          <div key={i} className="setup-row">
            <span className="player-swatch" style={{ background: `var(--player-${i})` }} />
            <input
              value={name}
              placeholder={`Racer ${i + 1}`}
              maxLength={16}
              onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))}
              data-testid={`name-${i}`}
            />
            {names.length > MIN_PLAYERS && (
              <button
                className="remove-player"
                title="remove player"
                onClick={() => setNames(names.filter((_, j) => j !== i))}
              >
                ✕
              </button>
            )}
          </div>
        ))}
      </div>

      {names.length < seats && (
        <button className="add-player" onClick={() => setNames([...names, ''])} data-testid="add-player">
          + Add player
        </button>
      )}

      <button
        className="primary big"
        disabled={!valid}
        onClick={() => onStart(trimmed)}
        data-testid="start-game"
      >
        Start race
      </button>
      {!valid && trimmed.some((n) => n.length > 0) && (
        <p className="setup-hint">Everyone needs a unique, non-empty name.</p>
      )}
    </div>
  );
}

export function HexPlayerStrip({
  visual,
  checkpointTarget,
  activeSeat,
}: {
  visual: HexVisual;
  checkpointTarget: number;
  activeSeat?: number;
}) {
  return (
    <div className="player-strip">
      {visual.racers.map((r, seat) => (
        <div
          key={r.player}
          className={`player-card${seat === activeSeat ? ' active' : ''}${r.eliminated ? ' eliminated' : ''}`}
        >
          <div className="player-name">
            <span className="player-swatch" style={{ background: `var(--player-${seat})` }} />
            {r.player}
            {r.eliminated && <span className="player-out"> — out</span>}
          </div>
          <div className="player-stats">
            <span className="stat" title="lives">
              {'♥'.repeat(r.lives)}
              {'♡'.repeat(Math.max(0, 3 - r.lives))}
            </span>
            <span className="stat" title="flags">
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
      ))}
    </div>
  );
}

export function HexGameOver({ game, onNewGame }: { game: GameState; onNewGame: () => void }) {
  const target = countCheckpoints(game.board);
  return (
    <div className="screen center-screen gameover-screen">
      <h1 data-testid="hex-winner">
        {game.winner ? `🏆 ${game.winner} wins!` : 'Nobody finished the race.'}
      </h1>
      <div className="gameover-stats" data-testid="gameover-stats">
        {game.racers.map((r, seat) => (
          <div key={r.player} className={`gameover-stat-row${r.eliminated ? ' eliminated' : ''}`}>
            <span className="player-swatch" style={{ background: `var(--player-${seat})` }} />
            <span className="gameover-stat-name">
              {r.player}
              {r.player === game.winner ? ' 🏆' : r.eliminated ? ' — out' : ''}
            </span>
            <span className="gameover-stat-detail">
              ⚑ {r.checkpoints}/{target} ·{' '}
              {r.eliminated ? '♡♡♡' : '♥'.repeat(r.lives) + '♡'.repeat(Math.max(0, 3 - r.lives))}
            </span>
          </div>
        ))}
      </div>
      <button className="primary big" onClick={onNewGame} data-testid="play-again">
        Play again
      </button>
    </div>
  );
}
