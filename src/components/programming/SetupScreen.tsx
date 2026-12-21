import { useMemo, useState } from 'react';
import type { BoardDef, Position } from '../../engine';
import { applyFlagPlacements, BUILTIN_BOARDS } from '../../engine';
import { BoardPicker, type BoardOption } from '../board/BoardThumb';
import { CourseBuilder, tryBuildCourse, type CourseRows } from '../board/CourseBuilder';
import { FlagPlacer } from '../board/FlagPlacer';
import { defaultPlayerName } from '../../online/playerNames';
import { ReasonButton } from '../ReasonButton';

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 6; // #7127; the board's dock count caps it below

const BOARD_OPTIONS: BoardOption[] = Object.entries(BUILTIN_BOARDS).map(([key, b]) => ({
  value: key,
  name: b.name,
  board: b.factory(),
}));

interface SetupScreenProps {
  onStart: (names: string[], board?: BoardDef, hardMode?: boolean) => void;
}

export function SetupScreen({ onStart }: SetupScreenProps) {
  const [names, setNames] = useState<string[]>(['', '']);
  /** Hard mode (#8402): no ghost move preview. */
  const [hardMode, setHardMode] = useState(false);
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

  // A blank box plays as the "Player N" its placeholder shows.
  const trimmed = names.map((n, i) => n.trim() || defaultPlayerName(i));
  const valid = new Set(trimmed).size === trimmed.length;
  const startReason = !valid
    ? 'Two players have the same name. Give each player a different one.'
    : !baseBoard
      ? 'That combination of boards does not fit together. Change the combined course or pick a single board.'
      : flags?.length === 0
        ? 'Place at least one flag, or reset to the board’s own flags.'
        : tooMany
          ? `This board seats ${seats}. Pick a board with more docks (Hot Zone, The Gauntlet…) or remove a player.`
          : null;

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
              placeholder={defaultPlayerName(i)}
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

      <ReasonButton
        className="primary big"
        disabledReason={startReason}
        onClick={() =>
          baseBoard && onStart(trimmed, flags ? applyFlagPlacements(baseBoard, flags) : baseBoard, hardMode)
        }
        data-testid="start-game"
      >
        Start game
      </ReasonButton>
    </div>
  );
}
