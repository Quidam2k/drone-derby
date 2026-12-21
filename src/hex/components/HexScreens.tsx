// The small hot-seat screens around the board: setup (names + racer pick),
// the player strip and game over. They reuse the classic screens' CSS
// classes, so the two games look like one app.

import { Confetti } from '../../components/Confetti';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { GameState, HexBoardDef, RacerId } from '../engine';
import { RACERS, countCheckpoints, lockedCount, racerDef, statsOf } from '../engine';
import type { HexVisual } from './hexVisualState';
import type { SeatStatus } from '../../components/board/PlayerStrip';
import { defaultPlayerName } from '../../online/playerNames';
import { ReasonButton } from '../../components/ReasonButton';
import { RacerPortrait } from './RacerPortrait';
import { ordinal } from '../../online/rankAssign';

const MIN_PLAYERS = 2;

interface Seat {
  name: string;
  racer: RacerId | null;
}

/** Racers nobody has taken, shuffled — the "Surprise me" pool. */
function shuffledFree(seats: Seat[]): RacerId[] {
  const taken = new Set(seats.map((s) => s.racer));
  const free = RACERS.map((r) => r.id).filter((id) => !taken.has(id));
  for (let i = free.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)); // UI only — never the engine
    [free[i], free[j]] = [free[j], free[i]];
  }
  return free;
}

export function HexSetup({
  board,
  coursePicker,
  onStart,
}: {
  board: HexBoardDef;
  /** The course choice, shown above the seats; the parent owns which board. */
  coursePicker?: ReactNode;
  onStart: (names: string[], species: RacerId[], hardMode: boolean) => void;
}) {
  /** Hard mode (#8402): no ghost move preview. */
  const [hardMode, setHardMode] = useState(false);
  const [allSeats, setSeats] = useState<Seat[]>([
    { name: '', racer: null },
    { name: '', racer: null },
  ]);
  // Whose pick the roster below is for.
  const [picking, setPicking] = useState(0);
  // One seat per spawn on the board: a course with fewer spawns trims the rest.
  const maxSeats = Object.values(board.cells).filter((t) => t.kind === 'spawn').length;
  const seats = allSeats.slice(0, Math.max(MIN_PLAYERS, maxSeats));
  // A blank box plays as the "Player N" its placeholder shows.
  const trimmed = seats.map((s, i) => s.name.trim() || defaultPlayerName(i));
  const namesOk = new Set(trimmed).size === trimmed.length;
  const allPicked = seats.every((s) => s.racer !== null);
  const startReason = !namesOk
    ? 'Two players have the same name. Give each player a different one.'
    : !allPicked
      ? 'Everyone needs a racer. Pick one for each player, or tap “Surprise me”.'
      : null;
  const active = Math.min(picking, seats.length - 1);

  const patch = (i: number, p: Partial<Seat>) =>
    setSeats(seats.map((s, j) => (j === i ? { ...s, ...p } : s)));

  const pick = (id: RacerId) => {
    const next = seats.map((s, j) => (j === active ? { ...s, racer: id } : s));
    setSeats(next);
    // Move on to the next seat still without a racer.
    const waiting = next.findIndex((s) => s.racer === null);
    if (waiting !== -1) setPicking(waiting);
  };

  const surprise = () => {
    const free = shuffledFree(seats);
    setSeats(seats.map((s) => (s.racer === null ? { ...s, racer: free.pop()! } : s)));
  };

  return (
    <div className="screen center-screen setup-screen hex-setup">
      <h1 className="title brand">Hedgerow Hustle</h1>
      <p className="subtitle">
        A woodland race on a hex course — early preview. Six ways to face, soft and hard turns,
        and ten racers with a perk and a flaw each. Pass &amp; play on{' '}
        <strong>{board.name}</strong>.
      </p>
      {coursePicker}

      <div className="setup-players">
        {seats.map((seat, i) => {
          const def = racerDef(seat.racer ?? undefined);
          return (
            <div key={i} className="setup-row">
              <span className="player-swatch" style={{ background: `var(--player-${i})` }} />
              <input
                value={seat.name}
                placeholder={defaultPlayerName(i)}
                maxLength={16}
                onChange={(e) => patch(i, { name: e.target.value })}
                data-testid={`name-${i}`}
              />
              <button
                className={`seat-racer${i === active ? ' selected' : ''}`}
                onClick={() => setPicking(i)}
                title="choose this player's racer"
                data-testid={`seat-racer-${i}`}
              >
                {def ? def.name : 'Pick a racer…'}
              </button>
              {seats.length > MIN_PLAYERS && (
                <button
                  className="remove-player"
                  title="remove player"
                  onClick={() => setSeats(seats.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}
      </div>

      {seats.length < maxSeats && (
        <button
          className="add-player"
          onClick={() => {
            setSeats([...seats, { name: '', racer: null }]);
            setPicking(seats.length);
          }}
          data-testid="add-player"
        >
          + Add player
        </button>
      )}

      <p className="setup-hint">
        Choosing for{' '}
        <strong style={{ color: `var(--player-${active})` }}>
          {trimmed[active] || `Player ${active + 1}`}
        </strong>{' '}
        — one of each racer per race.
      </p>
      <RacerRoster
        ownerOf={(id) => seats.findIndex((s) => s.racer === id)}
        activeSeat={active}
        onPick={pick}
      />

      <label
        className="host-no-seat"
        title="Old-school play: nobody sees the numbered ghosts showing where their program ends up."
      >
        <input
          type="checkbox"
          checked={hardMode}
          onChange={(e) => setHardMode(e.target.checked)}
          data-testid="hard-mode"
        />
        🎯 Hard mode: no ghost preview
      </label>

      <div className="hex-setup-actions">
        <ReasonButton
          disabledReason={allPicked ? 'Everyone already has a racer.' : null}
          onClick={surprise}
          data-testid="surprise-me"
        >
          Surprise me
        </ReasonButton>
        <ReasonButton
          className="primary big"
          disabledReason={startReason}
          onClick={() => onStart(trimmed, seats.map((s) => s.racer!), hardMode)}
          data-testid="start-game"
        >
          Start race
        </ReasonButton>
      </div>
    </div>
  );
}

/**
 * The ten racers as pick cards: perk, flaw, and the colour of whoever holds
 * each. Shared by hot-seat setup (one device picks for every seat in turn: a
 * racer another seat holds is greyed out and can't be tapped) and the online
 * lobby, where each phone RANKS its favourites (#8411): pass `ranks`, and no
 * racer is ever greyed out — the owner shown is who the start would deal it to.
 */
export function RacerRoster({
  ownerOf,
  activeSeat,
  onPick,
  ranks,
}: {
  /** Seat holding this racer, or -1 when it is free. */
  ownerOf: (id: RacerId) => number;
  /** The seat this roster is picking for. */
  activeSeat: number;
  onPick: (id: RacerId) => void;
  /** Ranking mode (#8411): my favourites, best first; each card shows its place. */
  ranks?: readonly string[];
}) {
  return (
    <div className="racer-roster" data-testid="racer-roster">
      {RACERS.map((r) => {
        const owner = ownerOf(r.id);
        const mine = owner === activeSeat;
        const taken = !ranks && owner !== -1 && !mine;
        const rank = ranks ? ranks.indexOf(r.id) : -1;
        return (
          <ReasonButton
            key={r.id}
            className={`racer-card${mine ? ' selected' : ''}${taken ? ' taken' : ''}${rank >= 0 ? ' ranked' : ''}`}
            disabledReason={taken ? 'Another player has this racer' : null}
            reasonShown
            onClick={() => onPick(r.id)}
            data-testid={`racer-pick-${r.id}`}
          >
            {rank >= 0 && (
              <span className="colour-chip-rank" data-testid={`racer-rank-${r.id}`}>
                {ordinal(rank + 1)}
              </span>
            )}
            <RacerPortrait species={r.id} seat={owner} />
            <span className="racer-card-name">
              {owner !== -1 && (
                <span className="player-swatch" style={{ background: `var(--player-${owner})` }} />
              )}
              {r.name}
            </span>
            <span className="racer-perk">▲ {r.perk}</span>
            <span className="racer-flaw">▼ {r.flaw}</span>
          </ReasonButton>
        );
      })}
    </div>
  );
}

function hearts(lives: number, max: number): string {
  return '♥'.repeat(Math.max(0, lives)) + '♡'.repeat(Math.max(0, max - lives));
}

export function HexPlayerStrip({
  visual,
  checkpointTarget,
  activeSeat,
  status,
}: {
  visual: HexVisual;
  checkpointTarget: number;
  activeSeat?: number;
  /** TV only (#8388): a done/waiting badge on each card. */
  status?: SeatStatus;
}) {
  return (
    <div className="player-strip" data-testid={status ? 'tv-status' : undefined}>
      {visual.racers.map((r, seat) => {
        const def = racerDef(r.species);
        const stats = statsOf(r);
        const locks = lockedCount(r);
        const badge = status?.(seat) ?? null;
        return (
          <div
            key={r.player}
            className={`player-card${seat === activeSeat ? ' active' : ''}${r.eliminated ? ' eliminated' : ''}${badge?.ready ? ' ready' : ''}`}
            title={def ? `${def.name} — ${def.perk} ${def.flaw}` : undefined}
          >
            <div className="player-name">
              <span className="player-swatch" style={{ background: `var(--player-${seat})` }} />
              <RacerPortrait species={r.species} seat={seat} size="sm" />
              {r.player}
              {def && <span className="player-racer"> · {def.name}</span>}
              {r.eliminated && <span className="player-out"> — out</span>}
              {badge && <span className="seat-status">{badge.text}</span>}
            </div>
            <div className="player-stats">
              <span className="stat" title="lives">
                {hearts(r.lives, stats.lives)}
              </span>
              <span className="stat" title="flags">
                ⚑ {r.checkpoints}/{checkpointTarget}
              </span>
              {locks > 0 && (
                <span className="stat locked-stat" title="locked registers">
                  🔒{locks}
                </span>
              )}
            </div>
            <div className="damage-pips" title={`damage ${r.damage}/${stats.destroyAt}`}>
              {Array.from({ length: stats.destroyAt }, (_, i) => (
                <span key={i} className={`pip${i < r.damage ? ' hit' : ''}`} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function HexGameOver({
  game,
  onNewGame,
  actionLabel = 'Play again',
  children,
}: {
  game: GameState;
  /** Absent on the TV: nobody can tap it, so there is no button. */
  onNewGame?: () => void;
  /** Online: the button leads back to the lobby instead of a rematch. */
  actionLabel?: string;
  /** Extra controls above the main button (online: "Watch past turns"). */
  children?: ReactNode;
}) {
  const target = countCheckpoints(game.board);
  const winner = game.racers.find((r) => r.player === game.winner);
  const winnerDef = racerDef(winner?.species);
  return (
    <div className="screen center-screen gameover-screen">
      {game.winner && <Confetti />}
      {winner?.species && (
        <div className="gameover-winner-portrait">
          <RacerPortrait
            species={winner.species}
            seat={game.racers.indexOf(winner)}
            size="lg"
          />
        </div>
      )}
      <h1 data-testid="hex-winner">
        {game.winner
          ? `🏆 ${game.winner}${winnerDef ? ` the ${winnerDef.name}` : ''} wins!`
          : 'Nobody finished the race.'}
      </h1>
      <div className="gameover-stats" data-testid="gameover-stats">
        {game.racers.map((r, seat) => {
          const def = racerDef(r.species);
          const maxLives = statsOf(r).lives;
          return (
            <div key={r.player} className={`gameover-stat-row${r.eliminated ? ' eliminated' : ''}`}>
              <span className="player-swatch" style={{ background: `var(--player-${seat})` }} />
              <RacerPortrait species={r.species} seat={seat} size="sm" />
              <span className="gameover-stat-name">
                {r.player}
                {def ? ` · ${def.name}` : ''}
                {r.player === game.winner ? ' 🏆' : r.eliminated ? ' — out' : ''}
              </span>
              <span className="gameover-stat-detail">
                ⚑ {r.checkpoints}/{target} · {hearts(r.eliminated ? 0 : r.lives, maxLives)}
              </span>
            </div>
          );
        })}
      </div>
      {children}
      {onNewGame && (
        <button className="primary big" onClick={onNewGame} data-testid="play-again">
          {actionLabel}
        </button>
      )}
    </div>
  );
}
