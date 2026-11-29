// The Hedgerow Hustle course picker: one radio card per starter course, with
// a live thumbnail and an easy / medium / hard badge. Shared by hot-seat
// setup and the online create card. Values are HEX_COURSES keys, which is
// what `createGame({ hexCourse })` takes.

import { HEX_COURSE_INFO } from '../engine';
import { HEX_COURSES } from '../../online/gameKinds';
import { HexBoardSvg } from './HexBoardSvg';

const NO_RACERS = { racers: [], register: 0, winner: null };

export function HexCoursePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (course: string) => void;
}) {
  return (
    <div className="hex-course-picker" role="radiogroup" aria-label="Course" data-testid="hex-course-picker">
      {Object.entries(HEX_COURSES).map(([key, board]) => {
        const info = HEX_COURSE_INFO[board.name];
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={key === value}
            className="hex-course-option"
            title={info?.blurb}
            onClick={() => onChange(key)}
            data-testid={`hex-course-${key}`}
          >
            <span className="hex-course-thumb">
              <HexBoardSvg board={board} visual={NO_RACERS} />
            </span>
            <span className="board-option-name">{board.name}</span>
            {info && <span className={`hex-course-level ${info.level}`}>{info.level}</span>}
          </button>
        );
      })}
    </div>
  );
}
