// Miniature board for pickers and lobbies: the real tile sprites composed
// into ONE cached SVG image per board (thumbSvg.tsx), so a thumbnail is a
// single <img>, not ~1,000 DOM nodes. The lobby's 31 live thumbnails were
// 34k elements and made a laptop lag on every click and keystroke (#8406).
// Decorative only: no robots, no interaction.

import { memo, useEffect, useState } from 'react';
import type { BoardDef } from '../../engine';
import { boardThumbUrl, cachedThumbUrl } from './thumbSvg';

interface BoardThumbProps {
  board: BoardDef;
  /** Per-tile pixel cap; shrinks further so the thumb stays within maxPx on both axes. */
  tilePx?: number;
  maxPx?: number;
}

/** Thumbnail size in px: tilePx per tile, shrunk to fit maxPx on both axes. */
export function thumbSize(board: BoardDef, tilePx = 8, maxPx = 160): { width: number; height: number } {
  const tile = Math.min(tilePx, maxPx / board.width, maxPx / board.height);
  return { width: Math.round(tile * board.width), height: Math.round(tile * board.height) };
}

export const BoardThumb = memo(function BoardThumb({ board, tilePx = 8, maxPx = 160 }: BoardThumbProps) {
  const { width, height } = thumbSize(board, tilePx, maxPx);
  const url = cachedThumbUrl(board);
  const [, setBuilt] = useState(0);
  // Build each uncached image in its own task, so a picker full of boards
  // fills in over a moment instead of freezing the screen on first open.
  useEffect(() => {
    if (cachedThumbUrl(board)) return;
    const id = setTimeout(() => {
      boardThumbUrl(board);
      setBuilt((n) => n + 1);
    }, 0);
    return () => clearTimeout(id);
  }, [board]);
  if (!url) return <span className="board-thumb" style={{ width, height }} aria-hidden />;
  return (
    <img
      className="board-thumb"
      src={url}
      width={width}
      height={height}
      alt=""
      aria-hidden
      draggable={false}
      loading="lazy"
      decoding="async"
    />
  );
});

export interface BoardOption {
  value: string;
  name: string;
  board: BoardDef;
  /** Extra note after the size, e.g. 'built-in'. */
  badge?: string;
}

interface BoardPickerProps {
  options: BoardOption[];
  value: string;
  onChange: (value: string) => void;
}

/** Radio-style cards with live thumbnails; replaces the old bare <select>s. */
export function BoardPicker({ options, value, onChange }: BoardPickerProps) {
  return (
    <div className="board-picker" role="radiogroup" aria-label="Board" data-testid="board-picker">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className="board-option"
          onClick={() => onChange(o.value)}
          data-testid={`board-option-${o.value}`}
        >
          <BoardThumb board={o.board} />
          <span className="board-option-name">{o.name}</span>
          <span className="board-option-meta">
            {o.board.width}×{o.board.height}
            {o.badge ? ` · ${o.badge}` : ''}
          </span>
        </button>
      ))}
    </div>
  );
}
