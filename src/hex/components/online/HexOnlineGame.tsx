// One online Hedgerow Hustle game — what OnlineGameScreen hands a hex game to.
// The same async loop as classic: lobby (each phone picks its racer) → per
// turn: replay the turns this player has not watched, oldest first, then
// program, then wait for the others. The server executes the turn and the next
// replay appears reactively.
//
// The screens are the hot-seat ones (HexProgrammingView, HexReplayPlayer,
// HexGameOver) running on server state. Controller mode (the board is on a
// TV — see HexTvScreen) skips the replays and puts the cards first, as in
// classic. Not here yet: taunts, the highlight reel.

import { useEffect, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  ControllerToggle,
  hostLabel,
  NudgeButton,
  SeatlessHostBox,
} from '../../../components/online/OnlineGameScreen';
import type { GameView } from '../../../components/online/OnlineGameScreen';
import { CenterNote, errorMessage } from '../../../components/online/common';
import { NotificationsButton } from '../../../components/online/NotificationsButton';
import { TimerPicker, timerLabel, TurnTimer } from '../../../components/online/TurnTimer';
import { markCouchGame, useCouchGame } from '../../../services/couchGames';
import { TV_SHORT_ADDRESS, tvUrl } from '../../../services/route';
import { InviteBox } from '../../../components/online/InviteBox';
import { setFocusPlayer, useControllerMode } from '../../../services/viewSettings';
import { clientStamp } from '../../../services/telemetry';
import type { Facing, GameState, HexBoardDef, HexEventLog, Program, RacerId } from '../../engine';
import { countCheckpoints, racerDef } from '../../engine';
import { HexBoardSvg } from '../HexBoardSvg';
import { HexBoardView } from '../HexBoardView';
import { HedgerowHero, useHedgerowTheme } from '../HedgerowHero';
import { HexProgrammingView } from '../HexProgrammingView';
import { HexReplayPlayer } from '../HexReplayPlayer';
import { HexGameOver, HexPlayerStrip, RacerRoster } from '../HexScreens';
import { initialVisual } from '../hexVisualState';
import { ReasonButton } from '../../../components/ReasonButton';
import { ResultHold, useResultHold } from '../../../components/online/ResultHold';
import { PlayAgainButton } from '../../../components/online/PlayAgain';
import { ChangeBoard, HardModeToggle, LateJoinNotice, SeatAction } from '../../../components/online/LobbyTools';
import { programmingKey } from '../../../online/seats';
import { useLobbyRanks } from '../../../components/online/ColourRanker';

/** The query types `state` as the classic GameState; a hex game's is this. */
function hexState(g: GameView): GameState {
  return g.state as unknown as GameState;
}

export function HexOnlineGame({ g }: { g: GameView }) {
  useHedgerowTheme();
  const submitProgram = useMutation(api.games.submitProgram);
  const pickRespawnFacing = useMutation(api.games.pickRespawnFacing);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  // On for every game (the global setting), or for this game only (joined
  // through the TV's QR, or ticked in the lobby / waiting view).
  const globalController = useControllerMode();
  const couchGame = useCouchGame(g.gameId);
  const controller = globalController || couchGame;
  const markTurnSeen = useMutation(api.games.markTurnSeen);

  // Online always has a local player, so the 3D camera's My-racer lock works
  // on every screen here. Re-asserted every commit, not on a dependency:
  // HexProgrammingView clears the seat as it unmounts, and this puts it back.
  useEffect(() => {
    if (g.status === 'lobby' || g.mySeat === null) return;
    setFocusPlayer((g.state as GameState | null)?.racers?.[g.mySeat]?.player ?? null);
  });

  // TV play: keep every turn's result (the winner too) off the phone until the
  // TV has replayed that turn (#8396, #8414).
  const resultHold = useResultHold({
    controller,
    status: g.status,
    currentTurn: g.currentTurn,
    tvPlayedThrough: g.tvPlayedThrough,
    turnDeadline: g.turnDeadline,
    turnTimerMs: g.turnTimerMs ?? null,
    seenThrough: g.myLastSeenTurn ?? 0,
  });

  // Controller mode: the TV plays the turn, so this phone marks it watched
  // instead of replaying it ("Watch past turns" still has every turn) — once
  // the hold lets go, so the lobby doesn't show the result early (#8414).
  const unseenThrough =
    g.status !== 'lobby' && g.myLastSeenTurn !== null && g.myLastSeenTurn < g.currentTurn - 1
      ? g.currentTurn - 1
      : null;
  useEffect(() => {
    if (controller && unseenThrough !== null && !resultHold.holding) {
      void markTurnSeen({ gameId: g.gameId, turn: unseenThrough });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, g.gameId, unseenThrough, resultHold.holding]);

  if (g.status === 'lobby') return <HexGameLobby g={g} />;
  // GameInner sends a seatless host to the TV view; this only narrows the type.
  if (g.mySeat === null || g.myLastSeenTurn === null) return null;

  // The hold comes first, so "Watch past turns" can't show a turn early (#8414).
  if (resultHold.holding) {
    return (
      <ResultHold
        onRelease={resultHold.release}
        finished={g.status === 'finished'}
        turn={resultHold.turn}
        msLeft={resultHold.msLeft}
      />
    );
  }

  // History is checked before the unseen-turn catch-up: it never marks a turn
  // seen, and closing it drops straight back into that logic.
  const executedThrough = g.currentTurn - 1;
  if (historyOpen && executedThrough >= 1) {
    return (
      <HexHistory gameId={g.gameId} lastTurn={executedThrough} onClose={() => setHistoryOpen(false)} />
    );
  }

  // Catch up on turns this player hasn't watched yet, oldest first.
  if (g.myLastSeenTurn < executedThrough && !controller) {
    return <HexTurnReplay gameId={g.gameId} turn={g.myLastSeenTurn + 1} markSeen />;
  }

  const state = hexState(g); // sanitized: my hand only, deck emptied
  const historyButton = executedThrough >= 1 && (
    <button className="quiet history-link" onClick={() => setHistoryOpen(true)} data-testid="open-history">
      Watch past turns
    </button>
  );

  if (g.status === 'finished') {
    return (
      <HexGameOver game={state}>
        {/* Everyone to one new lobby (#8397). */}
        <PlayAgainButton gameId={g.gameId} inviteCode={g.inviteCode} nextGameId={g.nextGameId} />
        {historyButton}
      </HexGameOver>
    );
  }

  const me = state.racers[g.mySeat];
  if (me.eliminated || g.mySubmitted) {
    const visual = initialVisual(state);
    return (
      <div className="screen waiting-screen">
        <header className="programming-header">
          <h2>
            Turn {g.currentTurn} — {me.eliminated ? 'spectating' : 'program locked in'}
          </h2>
          <TurnTimer deadline={g.turnDeadline} />
        </header>
        <div className="game-layout">
          <HexBoardView board={state.board} visual={visual} />
          <HexPlayerStrip visual={visual} checkpointTarget={countCheckpoints(state.board)} />
        </div>
        <p className="waiting-note" data-testid="waiting-note">
          {g.waitingOn.length > 0 ? (
            <>
              Waiting on {g.waitingOn.join(', ')} — the replay starts as soon as everyone's in.{' '}
              <NudgeButton g={g} />
            </>
          ) : (
            'Running the turn…'
          )}
        </p>
        {historyButton}
        <ControllerToggle gameId={g.gameId} />
        <NotificationsButton />
        <a className="quiet-link" href="#/">
          ‹ Back to the lobby (your program is saved)
        </a>
      </div>
    );
  }

  const submit = (program: Program, respawnFacing?: Facing, powerDown?: boolean) => {
    setError(null);
    // expectedTurn: if the server already moved on, the result comes back
    // stale and is dropped — the reactive query is already on the new turn.
    submitProgram({
      gameId: g.gameId,
      program,
      respawnFacing,
      powerDown,
      expectedTurn: g.currentTurn,
      client: clientStamp(),
    }).catch((e: unknown) => setError(errorMessage(e)));
  };

  return (
    <>
      {error && <p className="error-note floating">{error}</p>}
      <LateJoinNotice names={g.lateJoiners} currentTurn={g.currentTurn} />
      <HexProgrammingView
        key={programmingKey(g.currentTurn, g.players.length)}
        game={state}
        seat={g.mySeat}
        onSubmit={submit}
        turnDeadline={g.turnDeadline}
        compactBoard={controller}
        noGhosts={g.hardMode}
        onFacingPick={(facing) => {
          // Display-only for the TV (#8410): never blocks or fails the submit.
          pickRespawnFacing({ gameId: g.gameId, facing, expectedTurn: g.currentTurn }).catch(() => {});
        }}
      />
    </>
  );
}

function HexGameLobby({ g }: { g: GameView }) {
  const startGame = useMutation(api.games.startGame);
  const setTurnTimer = useMutation(api.games.setTurnTimer);
  // #8411: each phone ranks its favourite racers; the start deals by them.
  const { ranks, error: rankError, toggle, clear } = useLobbyRanks(g, 'hex');
  const [error, setError] = useState<string | null>(null);
  const board = g.board as unknown as HexBoardDef | null;
  const openSeats = Array.from({ length: Math.max(0, g.seats - g.players.length) }, (_, i) =>
    g.players.length + i,
  );
  const unranked = g.players.filter((p) => p.ranks.length === 0).length;

  const fail = (e: unknown) => setError(errorMessage(e));

  return (
    <div className="screen center-screen game-lobby hex-setup">
      <HedgerowHero>
        <p>{g.boardName} · first to every flag wins</p>
      </HedgerowHero>
      {/* A course thumbnail: always the flat SVG board, never a WebGL scene. */}
      {board && (
        <div className="hex-lobby-board">
          <HexBoardSvg board={board} visual={{ racers: [], register: 0, winner: null }} />
        </div>
      )}
      <ChangeBoard g={g} />

      <div className="setup-players">
        {g.players.map((p) => (
          <div key={p.seat} className="setup-row" data-testid={`lobby-seat-${p.seat}`}>
            <span className="player-swatch" style={{ background: `var(--player-${p.seat})` }} />
            <span className="lobby-player-name">
              {p.name}
              {p.isHost ? ' ⭐' : ''}
              {p.name === g.myName ? ' (you)' : ''}
            </span>
            <SeatAction g={g} seat={p.seat} name={p.name} />
            {/* The racer they would get if the race started now (#8411). */}
            <span className="lobby-racer" data-testid={`lobby-racer-${p.seat}`}>
              {racerDef((p.pick as RacerId | null) ?? undefined)?.name ?? ''}
            </span>
          </div>
        ))}
        {openSeats.map((seat) => (
          <div key={seat} className="setup-row open-seat">
            <span className="player-swatch" style={{ background: 'var(--panel-2)' }} />
            <span className="lobby-player-name">open seat</span>
          </div>
        ))}
      </div>

      {g.mySeat === null ? (
        // A seatless host has no racer; every one stays open for the joiners.
        <p className="setup-hint">Each player picks a racer on their own phone.</p>
      ) : (
        <>
          <p className="setup-hint">
            Tap your favourite racers in order — one of each per race. At the start everyone gets
            their best pick still free; if two people want the same one, a random draw decides, so it
            never matters who joined first. Tap one again to drop it.
          </p>
          <RacerRoster
            ownerOf={(id) => g.players.find((p) => p.pick === id)?.seat ?? -1}
            activeSeat={g.mySeat}
            onPick={toggle}
            ranks={ranks}
          />
          {ranks.length > 0 && (
            <button className="quiet" onClick={clear} data-testid="racer-rank-clear">
              Clear my picks
            </button>
          )}
          {rankError && <p className="error-note">{rankError}</p>}
        </>
      )}

      <InviteBox code={g.inviteCode} />
      <a
        className="quiet-link"
        href={tvUrl(g.inviteCode)}
        target="_blank"
        rel="noopener"
        title="Open this on the TV's browser (or type the code into Watch on a TV) — it shows the course and plays every turn"
        data-testid="show-on-tv"
        onClick={() => markCouchGame(g.gameId)}
      >
        📺 Show on TV
      </a>
      <p className="setup-hint" data-testid="tv-short-address">
        On the TV, open {TV_SHORT_ADDRESS} and type {g.inviteCode}
      </p>

      {g.isHost ? (
        <TimerPicker
          value={g.turnTimerMs}
          onChange={(ms) => {
            setError(null);
            setTurnTimer({
              gameId: g.gameId,
              ...(ms ? { turnTimerMs: ms } : {}),
              client: clientStamp(),
            }).catch(fail);
          }}
        />
      ) : (
        <p className="setup-hint" data-testid="timer-note">
          {g.turnTimerMs ? `Turn timer: ${timerLabel(g.turnTimerMs)} per turn` : 'Untimed turns'}
        </p>
      )}
      <HardModeToggle g={g} />
      {g.hostOnly ? <SeatlessHostBox g={g} /> : <ControllerToggle gameId={g.gameId} />}

      {g.isHost ? (
        <>
          <ReasonButton
            className="primary big"
            disabledReason={
              g.players.length < 2 ? 'Needs a second player. Send them the join link above.' : null
            }
            data-testid="start-online-game"
            onClick={() => {
              setError(null);
              startGame({ gameId: g.gameId, client: clientStamp() }).catch(fail);
            }}
          >
            {g.players.length < 2 ? 'Waiting for players…' : 'Start race'}
          </ReasonButton>
          {g.players.length >= 2 && unranked > 0 && (
            <p className="setup-hint" data-testid="unpicked-note">
              {unranked === 1 ? '1 player has' : `${unranked} players have`} no favourites yet — they
              get a random racer when you start.
            </p>
          )}
        </>
      ) : (
        <p className="setup-hint">
          Waiting for {hostLabel(g)} to start…
          {g.mySeat !== null && ranks.length === 0 ? ' No favourites by then? You get a random racer.' : ''}
        </p>
      )}
      {error && (
        <p className="error-note" data-testid="lobby-error">
          {error}
        </p>
      )}
      <NotificationsButton />
      <a className="quiet-link" href="#/">
        ‹ Back to the lobby
      </a>
    </div>
  );
}

/** One executed turn, replayed. `markSeen` = the catch-up; history leaves it off. */
function HexTurnReplay({
  gameId,
  turn,
  markSeen,
  onDone,
}: {
  gameId: Id<'games'>;
  turn: number;
  markSeen?: boolean;
  onDone?: () => void;
}) {
  const data = useQuery(api.games.turn, { gameId, turn });
  const markTurnSeen = useMutation(api.games.markTurnSeen);
  const done = () => {
    if (markSeen) void markTurnSeen({ gameId, turn });
    onDone?.();
  };

  if (data === undefined) return <CenterNote>Loading turn {turn} replay…</CenterNote>;
  if (data === null) {
    // Shouldn't happen (executed turns always have a row) — don't strand the player.
    return (
      <div className="screen center-screen">
        <p className="setup-hint">Turn {turn} replay is unavailable.</p>
        <button className="primary" onClick={done}>
          {markSeen ? 'Skip ahead' : 'Back to history'}
        </button>
      </div>
    );
  }
  return (
    <HexReplayPlayer
      key={turn}
      prevState={data.prevState as unknown as GameState}
      events={data.events as HexEventLog}
      onDone={done}
      doneLabel={markSeen ? undefined : 'Back to history'}
    />
  );
}

/** Any executed turn, again. Read-only: never marks a turn seen. */
function HexHistory({
  gameId,
  lastTurn,
  onClose,
}: {
  gameId: Id<'games'>;
  lastTurn: number;
  onClose: () => void;
}) {
  const [viewing, setViewing] = useState<number | null>(null);
  if (viewing !== null) {
    return <HexTurnReplay gameId={gameId} turn={viewing} onDone={() => setViewing(null)} />;
  }
  return (
    <div className="screen center-screen history-screen">
      <h1 className="title">Turn history</h1>
      <p className="subtitle">Watch any turn again — it won't affect your game.</p>
      <div className="history-list" data-testid="history-list">
        {Array.from({ length: lastTurn }, (_, i) => i + 1).map((turn) => (
          <button
            key={turn}
            className="history-turn"
            onClick={() => setViewing(turn)}
            data-testid={`history-turn-${turn}`}
          >
            Turn {turn} ▶
          </button>
        ))}
      </div>
      <button className="primary" onClick={onClose} data-testid="history-close">
        Back to the game
      </button>
    </div>
  );
}
