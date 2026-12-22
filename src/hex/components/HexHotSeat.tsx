// Hedgerow Hustle, pass & play on one device, at #/hex. Works with no backend
// at all — App mounts it before the "no Convex" bail-out.

import { useEffect, useState } from 'react';
import { useUpdateHold } from '../../services/useUpdateHold'; // #8234
import { useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import { convex } from '../../services/convex';
import { HandoffScreen } from '../../components/programming/HandoffScreen';
import { DEFAULT_HEX_COURSE, HEX_COURSES } from '../../online/gameKinds';
import { useHexGameStore } from '../store/hexGameStore';
import { clearTestPlay, testPlayRequested, useHexEditorStore } from '../store/hexEditorStore';
import { HexCoursePicker, type ExtraCourse } from './HexCoursePicker';
import { savedCourseOptions } from './savedCourses';
import { useHedgerowTheme } from './HedgerowHero';
import { HexProgrammingView } from './HexProgrammingView';
import { HexReplayPlayer } from './HexReplayPlayer';
import { HexGameOver, HexSetup } from './HexScreens';

/**
 * The signed-in player's saved courses, reported up as picker entries. Its
 * own component so the Convex hook only mounts when a backend exists; with
 * none, hot-seat never asks.
 */
function MySavedCourses({ onChange }: { onChange: (courses: ExtraCourse[]) => void }) {
  const boards = useQuery(api.boards.myBoards, { gameKind: 'hex' });
  useEffect(() => onChange(savedCourseOptions(boards)), [boards, onChange]);
  return null;
}

export function HexHotSeat() {
  useHedgerowTheme();
  const store = useHexGameStore();
  const { screen, game, currentSeat, lastTurn, turnError } = store;
  useUpdateHold(screen !== 'setup'); // #8234: the hot-seat game lives only in memory
  /** The editor draft, offered as a course only while it has no errors. */
  const draft = useHexEditorStore((s) => (s.validation.errors.length === 0 ? s.board : null));
  const [saved, setSaved] = useState<ExtraCourse[]>([]);
  /** The course the next race starts on: a HEX_COURSES key, 'draft' or 'custom:<boardId>'. */
  const [course, setCourse] = useState(() => (testPlayRequested() ? 'draft' : DEFAULT_HEX_COURSE));
  useEffect(clearTestPlay, []);
  const savedBoard = saved.find((c) => c.key === course)?.board;
  const board =
    course === 'draft' && draft
      ? draft
      : (savedBoard ?? HEX_COURSES[course] ?? HEX_COURSES[DEFAULT_HEX_COURSE]);
  const pickedCourse =
    (course === 'draft' && draft) || savedBoard || Object.prototype.hasOwnProperty.call(HEX_COURSES, course)
      ? course
      : DEFAULT_HEX_COURSE;

  if (turnError) {
    return (
      <div className="screen center-screen">
        <h1>That turn couldn't be resolved</h1>
        <p className="setup-hint">{turnError}</p>
        <p className="setup-hint">
          A report with the board, turn and seed has been filed automatically — the 🐞 button will
          add anything you noticed.
        </p>
        <button type="button" className="primary" onClick={store.newGame}>
          New game
        </button>
      </div>
    );
  }

  // A resumed save can name a screen whose data did not survive (the replay's
  // event log is never saved); setup is always safe.
  if (screen === 'setup' || !game || (screen === 'replay' && !lastTurn)) {
    return (
      <>
        {convex && <MySavedCourses onChange={setSaved} />}
        <div className="hex-setup-links">
          <a className="back-link" href="#/">
            ‹ Drone Derby
          </a>
          <a className="back-link" href="#/hex/editor" data-testid="hex-build-course">
            Build a course ›
          </a>
        </div>
        <HexSetup
          board={board}
          coursePicker={
            <HexCoursePicker
              value={pickedCourse}
              onChange={setCourse}
              extra={[...(draft ? [{ key: 'draft', board: draft, badge: 'draft' }] : []), ...saved]}
            />
          }
          onStart={(names, species, hardMode) => store.startGame(names, species, board, hardMode)}
        />
      </>
    );
  }

  switch (screen) {
    case 'handoff':
      return (
        <HandoffScreen
          name={game.racers[currentSeat].player}
          seat={currentSeat}
          turn={game.turn}
          onReady={store.beginProgramming}
        />
      );
    case 'programming':
      return (
        <HexProgrammingView
          key={`${game.turn}:${currentSeat}`}
          game={game}
          seat={currentSeat}
          onSubmit={store.submitProgram}
          noGhosts={store.hardMode === true}
        />
      );
    case 'replay':
      return (
        <HexReplayPlayer
          prevState={lastTurn!.prevState}
          events={lastTurn!.events}
          onDone={store.finishReplay}
        />
      );
    case 'gameover':
      return <HexGameOver game={game} onNewGame={store.newGame} />;
  }
}
