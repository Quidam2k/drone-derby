// "Combine boards": lay 2+ boards side by side and/or stacked into one course
// at game setup. Collapsed by default so the one-board happy path stays one
// click. Holds no board of its own — it edits rows of PART_BOARDS keys, which
// the setup screens turn into a board with the shared pure buildGridBoard (and
// Convex rebuilds from the same keys).

import { useState } from 'react';
import type { BoardDef } from '../../engine';
import { buildGridBoard, PART_BOARDS } from '../../engine';
import { BoardThumb } from './BoardThumb';

export type CourseRows = string[][];

interface Preset {
  id: string;
  label: string;
  /** Slots per row, northmost row first. */
  shape: number[];
}

const PRESETS: Preset[] = [
  { id: 'off', label: 'One board', shape: [] },
  { id: 'side2', label: '2 side by side', shape: [2] },
  { id: 'side3', label: '3 side by side', shape: [3] },
  { id: 'stack2', label: '2 stacked', shape: [1, 1] },
  { id: 'grid4', label: '2 × 2', shape: [2, 2] },
];

const PART_KEYS = Object.keys(PART_BOARDS);

/** The course as a board, or the reason it can't be built (e.g. too large). */
export function tryBuildCourse(rows: CourseRows): { board: BoardDef } | { error: string } {
  try {
    return { board: buildGridBoard(rows) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** Fill a preset's slots, keeping boards already chosen where the shapes overlap. */
function reshape(shape: number[], previous: CourseRows | null): CourseRows {
  let next = 0;
  return shape.map((slots, r) =>
    Array.from({ length: slots }, (_, c) => previous?.[r]?.[c] ?? PART_KEYS[next++ % PART_KEYS.length]),
  );
}

interface CourseBuilderProps {
  /** Null = a single board (the picker above decides). */
  rows: CourseRows | null;
  onChange: (rows: CourseRows | null) => void;
}

export function CourseBuilder({ rows, onChange }: CourseBuilderProps) {
  const [open, setOpen] = useState(false);
  const activeId =
    rows === null
      ? 'off'
      : (PRESETS.find((p) => p.shape.join() === rows.map((r) => r.length).join())?.id ?? 'off');
  const built = rows ? tryBuildCourse(rows) : null;

  return (
    <div className="course-builder">
      <button
        type="button"
        className="quiet course-builder-toggle"
        onClick={() => setOpen(!open)}
        data-testid="course-builder-toggle"
      >
        {open ? '▾' : '▸'} Combine boards
        {rows !== null && ` · ${rows.flat().length} boards`}
      </button>

      {open && (
        <div className="course-builder-body">
          <p className="setup-hint">
            Lay several boards into one course — the race launches from one set of docks.
          </p>
          <div className="course-builder-presets" role="radiogroup" aria-label="Layout">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={p.id === activeId}
                className="course-preset"
                onClick={() => onChange(p.shape.length === 0 ? null : reshape(p.shape, rows))}
                data-testid={`course-preset-${p.id}`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {rows?.map((row, r) => (
            <div key={r} className="course-builder-row">
              {row.map((key, c) => (
                <select
                  key={c}
                  value={key}
                  aria-label={`Board ${r + 1}.${c + 1}`}
                  onChange={(e) =>
                    onChange(rows.map((rr, i) => (i === r ? rr.map((k, j) => (j === c ? e.target.value : k)) : rr)))
                  }
                  data-testid={`course-slot-${r}-${c}`}
                >
                  {PART_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {PART_BOARDS[k].name}
                    </option>
                  ))}
                </select>
              ))}
            </div>
          ))}

          {built && 'error' in built && (
            <p className="setup-hint error" data-testid="course-error">
              {built.error}
            </p>
          )}
          {built && 'board' in built && (
            <div className="course-builder-preview">
              <BoardThumb board={built.board} tilePx={10} maxPx={220} />
              <span className="board-option-meta">
                {built.board.width}×{built.board.height}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
