// The big-screen view of a Hedgerow Hustle game — what TvScreen hands a hex
// game to. Same four states as the classic TV (lobby with the join QR, each
// new turn replayed once, the live course between turns, game over), on the
// hex components. TvScreen keeps the hooks: the played-turn cursor and the
// `tv-mode` sizing class.
//
// Class names and test ids match the classic TV on purpose: the TV stylesheet
// and scripts/e2e/couch_e2e.py work for both games.

import { useEffect } from 'react';
import { useQuery } from 'convex/react';
import { api } from '../../../../convex/_generated/api';
import type { FunctionReturnType } from 'convex/server';
import { CenterNote } from '../../../components/online/common';
import { timerLabel, TurnTimer } from '../../../components/online/TurnTimer';
import { QrCode } from '../../../components/tv/QrCode';
import { couchInviteUrl } from '../../../services/route';
import type { GameState, HexBoardDef, HexEventLog, RacerId } from '../../engine';
import { countCheckpoints, racerDef } from '../../engine';
import { HexBoardSvg } from '../HexBoardSvg';
import { HexBoardView } from '../HexBoardView';
import { HexReplayPlayer } from '../HexReplayPlayer';
import { HexGameOver, HexPlayerStrip } from '../HexScreens';
import { TvPlayAgain } from '../../../components/online/PlayAgain';
import { SoundButton } from '../../../components/replay/SoundButton';
import { HedgerowHero, useHedgerowTheme } from '../HedgerowHero';
import { RacerPortrait } from '../RacerPortrait';
import { HexBoardLegend } from '../HexBoardLegend';
import type { SeatStatus } from '../../../components/board/PlayerStrip';
import { initialVisual } from '../hexVisualState';
import { applyHexPendingFacings } from '../hexPendingFacing';

type TvGame = NonNullable<FunctionReturnType<typeof api.games.tvGame>>;

export function HexTvScreen({
  g,
  code,
  played,
  onPlayed,
  embedded,
}: {
  g: TvGame;
  code: string;
  /** Last turn this TV has played (TvScreen's cursor); null until it is set. */
  played: number | null;
  onPlayed: (turn: number) => void;
  /** Inside the seatless host's screen, which has its own Play again. */
  embedded: boolean;
}) {
  useHedgerowTheme();
  if (g.status === 'lobby') {
    const board = g.board as unknown as HexBoardDef | null;
    const openSeats = Array.from({ length: Math.max(0, g.seats - g.players.length) }, (_, i) =>
      g.players.length + i,
    );

    return (
      <div className="screen center-screen tv-screen tv-lobby">
        <HedgerowHero>
          <p>{g.boardName} · join on your phone, then pick your racer</p>
        </HedgerowHero>

        <div className="tv-join">
          <QrCode text={couchInviteUrl(g.inviteCode)} size={280} />
          <div className="tv-join-text">
            <p>Scan to join, or enter code</p>
            <strong className="tv-code" data-testid="tv-invite-code">
              {g.inviteCode}
            </strong>
            <p className="setup-hint">
              {g.turnTimerMs ? `Turn timer: ${timerLabel(g.turnTimerMs)}` : 'Untimed turns'}
            </p>
          </div>
          {/* A course thumbnail: always the flat SVG board, never a WebGL scene. */}
          {board && (
            <div className="hex-lobby-board">
              <HexBoardSvg board={board} visual={{ racers: [], register: 0, winner: null }} />
            </div>
          )}
        </div>

        <div className="setup-players">
          {g.players.map((p) => {
            const racer = (p.pick as RacerId | null) ?? undefined;
            return (
              <div key={p.seat} className="setup-row">
                <RacerPortrait species={racer} seat={p.seat} size="lg" />
                <span className="lobby-player-name">
                  {p.name}
                  {p.isHost ? ' ⭐' : ''}
                </span>
                <span className="lobby-racer" data-testid={`tv-racer-${p.seat}`}>
                  {racerDef(racer)?.name ?? ''}
                </span>
              </div>
            );
          })}
          {openSeats.map((seat) => (
            <div key={seat} className="setup-row open-seat">
              <span className="racer-portrait racer-portrait-lg" aria-hidden />
              <span className="lobby-player-name">open seat</span>
            </div>
          ))}
        </div>

        <p className="setup-hint">The host starts the race from their phone.</p>
        <SoundButton />
      </div>
    );
  }

  if (played !== null && played < g.currentTurn - 1) {
    return <HexTvTurn code={code} turn={played + 1} onDone={() => onPlayed(played + 1)} />;
  }

  const state = g.state as unknown as GameState | null;
  if (!state) return <CenterNote>Connecting to the game…</CenterNote>;

  if (g.status === 'finished') {
    return (
      <HexGameOver game={state}>
        {!embedded && <TvPlayAgain inviteCode={code} nextInviteCode={g.nextInviteCode} />}
      </HexGameOver>
    );
  }

  // A respawned racer turns as soon as its player taps a facing (#8410).
  const visual = applyHexPendingFacings(initialVisual(state), g.players);
  const seatStatus: SeatStatus = (seat) => {
    const p = g.players.find((q) => q.seat === seat);
    if (!p || state.racers[seat]?.eliminated) return null;
    return p.submitted ? { text: '✓ ready', ready: true } : { text: '⏳ thinking', ready: false };
  };

  return (
    <div className="screen tv-screen tv-active">
      <header className="programming-header tv-header">
        <h2>Turn {g.currentTurn}</h2>
        <TurnTimer deadline={g.turnDeadline} className="tv-timer" />
        <span className="tv-code-small">
          Join: <strong>{g.inviteCode}</strong>
        </span>
        <SoundButton />
      </header>

      {/* #8388: same layout as the classic TV: board fills the screen, the
          done/waiting badge rides on the racer cards, the key fills the column. */}
      <div className="game-layout">
        <HexBoardView board={state.board} visual={visual} />
        <HexPlayerStrip
          visual={visual}
          checkpointTarget={countCheckpoints(state.board)}
          status={seatStatus}
        />
        <div className="tv-legend">
          <HexBoardLegend board={state.board} open />
        </div>
      </div>
      <p className="waiting-note">
        {g.waitingOn.length > 0 ? `Waiting on ${g.waitingOn.join(', ')}` : 'Running the turn…'}
      </p>
    </div>
  );
}

function HexTvTurn({ code, turn, onDone }: { code: string; turn: number; onDone: () => void }) {
  const data = useQuery(api.games.tvTurn, { inviteCode: code, turn });

  useEffect(() => {
    if (data === null) onDone();
  }, [data, onDone]);

  if (data === undefined || data === null) return <CenterNote>Loading turn {turn}…</CenterNote>;

  return (
    <HexReplayPlayer
      key={turn}
      prevState={data.prevState as unknown as GameState}
      events={data.events as HexEventLog}
      onDone={onDone}
      autoContinue
    />
  );
}
