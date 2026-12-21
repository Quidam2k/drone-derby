// Board choice for an online game: built-in or saved board, a combined
// course, custom flags (Drone Derby), or a starter/saved course (Hedgerow
// Hustle). Used by "New online game" and by the host's "Change board" in the
// game lobby (#8397); both send `args` to the server, which resolves and
// validates the board itself (games.resolveBoardChoice).

import { useMemo, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import type { BoardDef, Position } from '../../engine';
import { BUILTIN_BOARDS } from '../../engine';
import { BoardPicker, type BoardOption } from '../board/BoardThumb';
import { CourseBuilder, tryBuildCourse, type CourseRows } from '../board/CourseBuilder';
import { FlagPlacer } from '../board/FlagPlacer';
import { DEFAULT_HEX_COURSE, HEX_COURSES, type GameKind } from '../../online/gameKinds';
import { HEX_COURSE_INFO } from '../../hex/engine';
import { HexCoursePicker } from '../../hex/components/HexCoursePicker';
import { customCourseId, savedCourseOptions } from '../../hex/components/savedCourses';

/** board-picker option values: 'builtin:<key>' or a saved board's document id. */
const BUILTIN_PREFIX = 'builtin:';
const DEFAULT_BOARD = `${BUILTIN_PREFIX}proving-grounds`;

const BUILTIN_OPTIONS: BoardOption[] = Object.entries(BUILTIN_BOARDS).map(([key, b]) => ({
  value: `${BUILTIN_PREFIX}${key}`,
  name: b.name,
  board: b.factory(),
  badge: 'built-in',
}));

/** What games.createGame / games.setGameBoard take to name a board. */
export interface BoardChoiceArgs {
  boardId?: Id<'boards'>;
  builtin?: string;
  gridParts?: string[][];
  flagPlacements?: Position[];
  hexCourse?: string;
}

/**
 * The picker's state and UI. `picker` renders the controls, `args` is the
 * choice for the server, and `reason` says why it can't be used yet (null =
 * it can; shown under the button, #16235).
 */
export function useBoardChoice(gameKind: GameKind) {
  const boards = useQuery(api.boards.myBoards, {});
  const hexBoards = useQuery(api.boards.myBoards, { gameKind: 'hex' });
  const [board, setBoard] = useState(DEFAULT_BOARD);
  /** Hedgerow Hustle course: a HEX_COURSES key, or `custom:<boardId>` for a saved one. */
  const [hexCourse, setHexCourse] = useState(DEFAULT_HEX_COURSE);
  /** Custom flag positions; null = the board's printed flags (untouched). */
  const [flags, setFlags] = useState<Position[] | null>(null);
  /** Combined course (rows of part-board keys); null = the single board picked above. */
  const [course, setCourse] = useState<CourseRows | null>(null);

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

  const reason =
    gameKind === 'classic' && course !== null && !selectedBoard
      ? 'That combination of boards does not fit together. Change the combined course or pick a single board.'
      : gameKind === 'classic' && flags?.length === 0
        ? 'Place at least one flag, or reset to the board’s own flags.'
        : null;

  // Hedgerow Hustle picks a starter course or a saved one; combined
  // courses and movable flags are Drone Derby's.
  const args: BoardChoiceArgs =
    gameKind === 'hex'
      ? hexBoardId
        ? { boardId: hexBoardId as Id<'boards'> }
        : { hexCourse: pickedHex }
      : {
          ...(course
            ? { gridParts: course }
            : board.startsWith(BUILTIN_PREFIX)
              ? { builtin: board.slice(BUILTIN_PREFIX.length) }
              : { boardId: board as Id<'boards'> }),
          ...(flags ? { flagPlacements: flags } : {}),
        };

  const picker =
    gameKind === 'hex' ? (
      <>
        <HexCoursePicker value={pickedHex} onChange={setHexCourse} extra={savedHexCourses} />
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
        {selectedBoard && <FlagPlacer board={selectedBoard} placements={flags} onChange={setFlags} />}
      </>
    );

  return { picker, args, reason };
}
