// The Hedgerow Hustle course picker: one radio card per starter course, with
// a live thumbnail and an easy / medium / hard badge. Shared by hot-seat
// setup and the online create card. Values are HEX_COURSES keys, which is
// what `createGame({ hexCourse })` takes. `extra` cards (the editor draft,
// and from H5b-2 saved custom courses) follow the built-ins.

import type { HexBoardDef } from '../engine';
import { HEX_COURSE_INFO } from '../engine';
import { HEX_COURSES } from '../../online/gameKinds';
import { HexBoardSvg } from './HexBoardSvg';

const NO_RACERS = { racers: [], register: 0, winner: null };

export interface ExtraCourse {
  key: string;
  board: HexBoardDef;
  /** Small badge in place of the level, e.g. "draft". */
  badge: string;
}

export function HexCoursePicker({
  value,
  onChange,
  extra = [],
}: {
  value: string;
  onChange: (course: string) => void;
  extra?: ExtraCourse[];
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
            onClick={() => onChange(key)}
            data-testid={`hex-course-${key}`}
          >
            <span className="hex-course-thumb">
              <HexBoardSvg board={board} visual={NO_RACERS} />
            </span>
            <span className="board-option-name">{board.name}</span>
            {info && <span className={`hex-course-level ${info.level}`}>{info.level}</span>}
            {info && <span className="hex-course-blurb">{info.blurb}</span>}
          </button>
        );
      })}
      {extra.map(({ key, board, badge }) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={key === value}
          className="hex-course-option"
          onClick={() => onChange(key)}
          data-testid={`hex-course-${key}`}
        >
          <span className="hex-course-thumb">
            <HexBoardSvg board={board} visual={NO_RACERS} />
          </span>
          <span className="board-option-name">{board.name}</span>
          <span className="hex-course-level custom">{badge}</span>
        </button>
      ))}
    </div>
  );
}
