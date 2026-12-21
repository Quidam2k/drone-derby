// Home screen when a backend is configured: sign-in, your async games with
// whose-move status, create/join online games, and the pass & play escape
// hatch (which needs no server at all).

import { useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { useAuthActions } from '@convex-dev/auth/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { inviteCodeFrom, navigate, tvCodeFrom } from '../../services/route';
import { isMuted, setMuted } from '../../services/audio';
import { APP_VERSION, clientStamp } from '../../services/telemetry';
import type { BoardDef, Position } from '../../engine';
import { BUILTIN_BOARDS } from '../../engine';
import { BoardPicker, type BoardOption } from '../board/BoardThumb';
import { CourseBuilder, tryBuildCourse, type CourseRows } from '../board/CourseBuilder';
import { FlagPlacer } from '../board/FlagPlacer';
import { errorMessage, SignInGate, useSavedName } from './common';
import { NotificationsButton } from './NotificationsButton';
import { TimerPicker } from './TurnTimer';
import { DEFAULT_HEX_COURSE, HEX_COURSES, type GameKind } from '../../online/gameKinds';
import { HEX_COURSE_INFO } from '../../hex/engine';
import { HexCoursePicker } from '../../hex/components/HexCoursePicker';
import { customCourseId, savedCourseOptions } from '../../hex/components/savedCourses';
import { ReasonButton } from '../ReasonButton';

const GAME_KINDS: { kind: GameKind; label: string }[] = [
  { kind: 'classic', label: 'Drone Derby' },
  { kind: 'hex', label: 'Hedgerow Hustle' },
];

/** board-picker option values: 'builtin:<key>' or a saved board's document id. */
const BUILTIN_PREFIX = 'builtin:';
const DEFAULT_BOARD = `${BUILTIN_PREFIX}proving-grounds`;

const BUILTIN_OPTIONS: BoardOption[] = Object.entries(BUILTIN_BOARDS).map(([key, b]) => ({
  value: `${BUILTIN_PREFIX}${key}`,
  name: b.name,
  board: b.factory(),
  badge: 'built-in',
}));

export function LobbyScreen() {
  return (
    <SignInGate>
      <LobbyInner />
    </SignInGate>
  );
}

type GameSummary = NonNullable<ReturnType<typeof useQuery<typeof api.games.myGames>>>[number];

function gameNote(g: GameSummary): string {
  if (g.status === 'lobby') return 'in the lobby — waiting to start';
  if (g.status === 'finished') {
    if (g.winner) return `${g.winner} won`;
    return g.gameKind === 'hex' ? 'nobody finished' : 'everyone was scrapped';
  }
  if (g.unseenTurns > 0) return `${g.unseenTurns} turn${g.unseenTurns > 1 ? 's' : ''} to watch`;
  if (g.myName === null) return g.waitingOn.length > 0 ? 'you’re hosting — waiting on players' : 'executing…';
  if (g.waitingOn.includes(g.myName)) return 'your move!';
  return g.waitingOn.length > 0 ? 'waiting' : 'executing…';
}

/** Player names with a submitted ✓ / waiting ⏳ badge while the game runs. */
function PlayerBadges({ g }: { g: GameSummary }) {
  return (
    <span className="game-row-players">
      {g.playerNames.map((name, i) => {
        const waiting = g.status === 'active' && g.waitingOn.includes(name);
        return (
          <span key={name} className={`player-badge${waiting ? ' waiting' : ''}`}>
            {i > 0 && ', '}
            {name}
            {g.status === 'active' && (waiting ? ' ⏳' : ' ✓')}
          </span>
        );
      })}
    </span>
  );
}

function LobbyInner() {
  const games = useQuery(api.games.myGames);
  const boards = useQuery(api.boards.myBoards, {});
  const hexBoards = useQuery(api.boards.myBoards, { gameKind: 'hex' });
  const createGame = useMutation(api.games.createGame);
  const { signOut } = useAuthActions();
  const [name, setName] = useSavedName();
  /** Which game the "New online game" card creates. */
  const [gameKind, setGameKind] = useState<GameKind>('classic');
  const [board, setBoard] = useState(DEFAULT_BOARD);
  /** Hedgerow Hustle course: a HEX_COURSES key, or `custom:<boardId>` for a saved one. */
  const [hexCourse, setHexCourse] = useState(DEFAULT_HEX_COURSE);
  /** Custom flag positions; null = the board's printed flags (untouched). */
  const [flags, setFlags] = useState<Position[] | null>(null);
  /** Combined course (rows of part-board keys); null = the single board picked above. */
  const [course, setCourse] = useState<CourseRows | null>(null);
  const [code, setCode] = useState('');
  const [tvCode, setTvCode] = useState('');
  /** Per-turn time limit; null = untimed (the default). */
  const [turnTimerMs, setTurnTimerMs] = useState<number | null>(null);
  /** Run the game without a seat (#8387): every seat goes to joiners. */
  const [hostOnly, setHostOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMutedLocal] = useState(() => isMuted());

  const boardOptions: BoardOption[] = [
    ...BUILTIN_OPTIONS,
    ...(boards ?? []).map((b) => ({
      value: b.boardId as string,
      name: b.name,
      board: b.board as BoardDef,
      badge: b.publishedAt ? 'published' : undefined,
    })),
  ];
  // Saved hex courses only: the editor's local draft must be saved first.
  const savedHexCourses = useMemo(() => savedCourseOptions(hexBoards), [hexBoards]);
  const savedHex = savedHexCourses.find((c) => c.key === hexCourse)?.board;
  /** The picked course, falling back to the default while a saved one is loading or gone. */
  const pickedHex =
    savedHex || Object.prototype.hasOwnProperty.call(HEX_COURSES, hexCourse) ? hexCourse : DEFAULT_HEX_COURSE;
  const hexCourseBoard = savedHex ?? HEX_COURSES[pickedHex];
  const hexBoardId = savedHex ? customCourseId(hexCourse) : null;
  const courseBoard = useMemo(() => (course ? tryBuildCourse(course) : null), [course]);
  const selectedBoard = courseBoard
    ? 'board' in courseBoard
      ? courseBoard.board
      : undefined
    : boardOptions.find((o) => o.value === board)?.board;
  // Why "Create game" is greyed out, said on screen (#16235); null = it isn't.
  const createReason = busy
    ? 'Creating your game…'
    : gameKind === 'classic' && course !== null && !selectedBoard
      ? 'That combination of boards does not fit together. Change the combined course or pick a single board.'
      : gameKind === 'classic' && flags?.length === 0
        ? 'Place at least one flag, or reset to the board’s own flags.'
        : null;

  const create = () => {
    setBusy(true);
    setError(null);
    createGame({
      // Hedgerow Hustle picks a starter course or a saved one; combined
      // courses and movable flags are Drone Derby's.
      ...(gameKind === 'hex'
        ? hexBoardId
          ? { name, gameKind: 'hex' as const, boardId: hexBoardId as Id<'boards'> }
          : { name, gameKind: 'hex' as const, hexCourse: pickedHex }
        : {
            ...(course
              ? { name, gridParts: course }
              : board.startsWith(BUILTIN_PREFIX)
                ? { name, builtin: board.slice(BUILTIN_PREFIX.length) }
                : { name, boardId: board as Id<'boards'> }),
            ...(flags ? { flagPlacements: flags } : {}),
          }),
      ...(turnTimerMs ? { turnTimerMs } : {}),
      ...(hostOnly ? { hostPlays: false } : {}),
      client: clientStamp(),
    })
      .then(({ gameId }) => navigate(`#/game/${gameId}`))
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="screen lobby-screen">
      <header className="lobby-header">
        <h1 className="title brand">Drone Derby</h1>
        <span className="lobby-header-actions">
          <NotificationsButton />
          <button
            className="quiet mute-btn"
            onClick={() => {
              const newMuted = !muted;
              setMuted(newMuted);
              setMutedLocal(newMuted);
            }}
            title={muted ? 'unmute' : 'mute'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button className="quiet" onClick={() => void signOut()}>
            Sign out
          </button>
        </span>
      </header>

      <div className="lobby-actions">
        {/* Full row, two columns (#16238): settings beside the board picker,
            not one 7-screen column of thumbnails with three empty ones beside it. */}
        <div className="lobby-card lobby-create">
          <h3 className="lobby-create-head">New online game</h3>
          <div className="lobby-create-ctrl">
            <div className="game-kind-switch" role="group" aria-label="Which game">
              {GAME_KINDS.map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  className={gameKind === k.kind ? 'selected' : ''}
                  aria-pressed={gameKind === k.kind}
                  onClick={() => setGameKind(k.kind)}
                  data-testid={`game-kind-${k.kind}`}
                >
                  {/* Which cast you get (glow-up G3, #7555). */}
                  <img
                    className={`game-kind-icon${k.kind === 'hex' ? ' critter' : ''}`}
                    src={k.kind === 'hex' ? '/racers/hare.png' : '/robots/robot-0.png'}
                    alt=""
                    aria-hidden="true"
                  />
                  {k.label}
                </button>
              ))}
            </div>
            {/* No seat, no player name: the box goes rather than greying out. */}
            {!hostOnly && (
              <input
                value={name}
                placeholder="Your name (blank = Player 1)"
                maxLength={16}
                onChange={(e) => setName(e.target.value)}
                data-testid="lobby-name"
              />
            )}
            <label
              className="host-no-seat"
              title="Run the game from this screen (a TV, say) without playing. Every seat goes to the players who join; you can still take a seat in the game lobby."
            >
              <input
                type="checkbox"
                checked={hostOnly}
                onChange={(e) => setHostOnly(e.target.checked)}
                data-testid="host-no-seat"
              />
              📺 I’m just running this (no seat)
            </label>
          </div>
          <div className="lobby-create-board">
            {gameKind === 'hex' ? (
              <>
                <HexCoursePicker
                  value={pickedHex}
                  onChange={setHexCourse}
                  extra={savedHexCourses}
                />
                <p className="lobby-card-note" data-testid="hex-create-note">
                  A woodland race on <strong>{hexCourseBoard.name}</strong> ·{' '}
                  {savedHex ? 'your own course.' : HEX_COURSE_INFO[hexCourseBoard.name]?.blurb} 2–6
                  players · everyone picks a racer in the game lobby.
                </p>
              </>
            ) : (
              <>
                <BoardPicker
                  options={boardOptions}
                  value={course ? '' : board}
                  onChange={(v) => {
                    setBoard(v);
                    setCourse(null); // picking a single board leaves "combine" mode
                    setFlags(null); // custom flags are per-board
                  }}
                />
                <CourseBuilder
                  rows={course}
                  onChange={(rows) => {
                    setCourse(rows);
                    setFlags(null);
                  }}
                />
                {selectedBoard && (
                  <FlagPlacer board={selectedBoard} placements={flags} onChange={setFlags} />
                )}
              </>
            )}
          </div>
          <div className="lobby-create-go">
            <TimerPicker value={turnTimerMs} onChange={setTurnTimerMs} />
            <ReasonButton
              className="primary"
              disabledReason={createReason}
              onClick={create}
              data-testid="create-game"
            >
              Create game
            </ReasonButton>
          </div>
        </div>

        <div className="lobby-card">
          <h3>Join a game</h3>
          <input
            value={code}
            placeholder="Invite code or link"
            onChange={(e) => setCode(e.target.value)}
            data-testid="join-code-input"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && code.trim()) navigate(`#/join/${inviteCodeFrom(code)}`);
            }}
          />
          <ReasonButton
            disabledReason={code.trim() ? null : 'Paste the invite link or type the code first.'}
            onClick={() => navigate(`#/join/${inviteCodeFrom(code)}`)}
            data-testid="join-code-go"
          >
            Join
          </ReasonButton>
        </div>

        <div className="lobby-card">
          <h3>Watch on a TV</h3>
          <p className="lobby-card-note">Open this on the big screen; everyone plays on their phone.</p>
          <input
            value={tvCode}
            placeholder="Invite code or link"
            onChange={(e) => setTvCode(e.target.value)}
            data-testid="tv-code-input"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && tvCode.trim()) navigate(`#/tv/${tvCodeFrom(tvCode)}`);
            }}
          />
          <ReasonButton
            disabledReason={tvCode.trim() ? null : 'Paste the invite link or type the code first.'}
            onClick={() => navigate(`#/tv/${tvCodeFrom(tvCode)}`)}
            data-testid="tv-code-go"
          >
            📺 Watch
          </ReasonButton>
        </div>

        <div className="lobby-card">
          <h3>Pass &amp; play</h3>
          <p className="lobby-card-note">2–6 players on this device.</p>
          <button onClick={() => navigate('#/hotseat')} data-testid="hotseat-link">
            Start hot-seat game
          </button>
        </div>

        <div className="lobby-card">
          <h3>Hedgerow Hustle (preview)</h3>
          <p className="lobby-card-note">
            A second game: a woodland race on a hex course. Pass &amp; play here, or pick it under
            “New online game”.
          </p>
          <button onClick={() => navigate('#/hex')} data-testid="hex-link">
            Pass &amp; play
          </button>
        </div>

        <div className="lobby-card">
          <h3>Board editor</h3>
          <p className="lobby-card-note">Design your own factory floor.</p>
          <button onClick={() => navigate('#/editor')} data-testid="editor-link">
            Open editor
          </button>
        </div>

        <div className="lobby-card">
          <h3>Board gallery</h3>
          <p className="lobby-card-note">Play boards other pilots published.</p>
          <button onClick={() => navigate('#/gallery')} data-testid="gallery-link">
            Browse gallery
          </button>
        </div>

        <div className="lobby-card">
          <h3>How to play</h3>
          <p className="lobby-card-note">Registers, priority, lasers — the rules.</p>
          <button onClick={() => navigate('#/rules')} data-testid="rules-link">
            Read the rules
          </button>
        </div>
      </div>

      {error && <p className="error-note">{error}</p>}

      <section className="game-list">
        <h3>Your games</h3>
        {games === undefined ? (
          <p className="setup-hint">Loading…</p>
        ) : games.length === 0 ? (
          <p className="setup-hint">No online games yet — create one and share the invite link.</p>
        ) : (
          games.map((g) => (
            <button
              key={g.gameId}
              className="game-row"
              onClick={() => navigate(`#/game/${g.gameId}`)}
              data-testid={`game-row-${g.gameId}`}
            >
              <span className={`status-chip status-${g.status}`}>
                {g.status === 'active' ? `turn ${g.currentTurn}` : g.status}
              </span>
              {g.gameKind === 'hex' && (
                <span className="game-tag" data-testid="game-tag-hex">
                  Hedgerow Hustle
                </span>
              )}
              <PlayerBadges g={g} />
              <span className="game-row-note">{gameNote(g)}</span>
            </button>
          ))
        )}
      </section>

      {/* Build stamp so playtesters can read their version back to us. */}
      <footer className="lobby-footer">
        <span className="version-tag">{APP_VERSION}</span>
      </footer>
    </div>
  );
}
