import { useMemo, useState } from 'react';
import type { BoardDef, Position } from '../../engine';
import { applyFlagPlacements, BUILTIN_BOARDS } from '../../engine';
import { BoardPicker, type BoardOption } from '../board/BoardThumb';
import { CourseBuilder, tryBuildCourse, type CourseRows } from '../board/CourseBuilder';
import { FlagPlacer } from '../board/FlagPlacer';

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 6; // #7127; the board's dock count caps it below

const BOARD_OPTIONS: BoardOption[] = Object.entries(BUILTIN_BOARDS).map(([key, b]) => ({
  value: key,
  name: b.name,
  board: b.factory(),
}));

interface SetupScreenProps {
  onStart: (names: string[], board?: BoardDef) => void;
}

export function SetupScreen({ onStart }: SetupScreenProps) {
  const [names, setNames] = useState<string[]>(['', '']);
  const [boardKey, setBoardKey] = useState('proving-grounds');
  /** Custom flag positions; null = the board's printed flags (untouched). */
  const [flags, setFlags] = useState<Position[] | null>(null);

  /** Combined course (rows of part-board keys); null = the single board picked above. */
  const [course, setCourse] = useState<CourseRows | null>(null);

  // The board this game starts from, before custom flags are applied.
  const base = useMemo(() => {
    if (!course) return { board: BUILTIN_BOARDS[boardKey].factory() };
    return tryBuildCourse(course);
  }, [course, boardKey]);
  const baseBoard = 'board' in base ? base.board : null;

  // One seat per spawn dock (#7127): the small boards seat 4, the docked ones 6.
  const seats = baseBoard
    ? baseBoard.tiles.flat().filter((t) => t.kind === 'spawn').length
    : MAX_PLAYERS;
  const tooMany = names.length > seats;

  const trimmed = names.map((n) => n.trim());
  const valid =
    trimmed.every((n) => n.length > 0) && new Set(trimmed).size === trimmed.length;

  return (
    <div className="screen center-screen setup-screen">
      <h1 className="title brand">Drone Derby</h1>
      <p className="subtitle">
        Program your robot. Survive the factory. Hit the checkpoints.{' '}
        <a className="primary-link setup-rules-link" href="#/rules" data-testid="rules-link">
          How to play
        </a>
      </p>

      <div className="setup-players">
        {names.map((name, i) => (
          <div key={i} className="setup-row">
            <span className="player-swatch" style={{ background: `var(--player-${i})` }} />
            <input
              value={name}
              placeholder={`Player ${i + 1}`}
              maxLength={16}
              onChange={(e) =>
                setNames(names.map((n, j) => (j === i ? e.target.value : n)))
              }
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

      {names.length < MAX_PLAYERS && (
        <button className="add-player" onClick={() => setNames([...names, ''])}>
          + Add player
        </button>
      )}

      <BoardPicker
        options={BOARD_OPTIONS}
        value={course ? '' : boardKey}
        onChange={(v) => {
          setBoardKey(v);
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
      {baseBoard && <FlagPlacer board={baseBoard} placements={flags} onChange={setFlags} />}

      <button
        className="primary big"
        disabled={!valid || !baseBoard || flags?.length === 0 || tooMany}
        onClick={() => baseBoard && onStart(trimmed, flags ? applyFlagPlacements(baseBoard, flags) : baseBoard)}
        data-testid="start-game"
      >
        Start game
      </button>
      {tooMany && (
        <p className="setup-hint" data-testid="too-many-players">
          This board seats {seats}. Pick a board with more docks (Hot Zone, The Gauntlet…) or
          remove a player.
        </p>
      )}
      {!valid && trimmed.some((n) => n.length > 0) && (
        <p className="setup-hint">Everyone needs a unique, non-empty name.</p>
      )}
    </div>
  );
}
