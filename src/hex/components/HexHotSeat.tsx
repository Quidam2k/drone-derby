// Hedgerow Hustle, pass & play on one device, at #/hex. Works with no backend
// at all — App mounts it before the "no Convex" bail-out.

import { useState } from 'react';
import { HandoffScreen } from '../../components/programming/HandoffScreen';
import { DEFAULT_HEX_COURSE, HEX_COURSES } from '../../online/gameKinds';
import { useHexGameStore } from '../store/hexGameStore';
import { HexCoursePicker } from './HexCoursePicker';
import { HexProgrammingView } from './HexProgrammingView';
import { HexReplayPlayer } from './HexReplayPlayer';
import { HexGameOver, HexSetup } from './HexScreens';

export function HexHotSeat() {
  const store = useHexGameStore();
  const { screen, game, currentSeat, lastTurn, turnError } = store;
  /** The course the next race starts on (a HEX_COURSES key). */
  const [course, setCourse] = useState(DEFAULT_HEX_COURSE);
  const board = HEX_COURSES[course];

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
        <a className="back-link" href="#/">
          ‹ Drone Derby
        </a>
        <HexSetup
          board={board}
          coursePicker={<HexCoursePicker value={course} onChange={setCourse} />}
          onStart={(names, species) => store.startGame(names, species, board)}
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
