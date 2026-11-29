// The draft course, drawn by the real HexBoardSvg (WYSIWYG). There is no hit
// layer: CSS makes only the cell polygons hittable, and pointer positions are
// resolved with document.elementFromPoint (the DOM editor's approach) plus
// the SVG's screen matrix for which side of a hex the wall tool is nearest.

import { useMemo, useRef } from 'react';
import type { Facing, Hex } from '../../engine';
import { HexBoardSvg, SVG_PX } from '../HexBoardSvg';
import { hexToWorld, nearestFacing } from '../hexLayout';
import type { HexVisual } from '../hexVisualState';
import { FIXTURE_TOOLS, TILE_TOOLS, holesOf, useHexEditorStore } from '../../store/hexEditorStore';

const EMPTY_VISUAL: HexVisual = { racers: [], register: 0, winner: null };

interface Hit {
  pos: Hex;
  hole: boolean;
}

function hitAt(clientX: number, clientY: number): Hit | null {
  const g = document.elementFromPoint(clientX, clientY)?.closest('g[data-q][data-kind]');
  if (!g) return null;
  const q = parseInt(g.getAttribute('data-q') ?? '', 10);
  const r = parseInt(g.getAttribute('data-r') ?? '', 10);
  if (Number.isNaN(q) || Number.isNaN(r)) return null;
  return { pos: { q, r }, hole: g.getAttribute('data-kind') === 'hole' };
}

export function HexEditorBoard() {
  const board = useHexEditorStore((s) => s.board);
  const frame = useHexEditorStore((s) => s.frame);
  const holes = useMemo(() => holesOf(board, frame), [board, frame]);

  const wrapRef = useRef<HTMLDivElement>(null);
  const strokeActiveRef = useRef(false);
  const lastPaintedRef = useRef<string | null>(null);

  /** Which side of `cell` the pointer is nearest, in world space. */
  function sideAt(cell: Hex, clientX: number, clientY: number): Facing | null {
    const svg = wrapRef.current?.querySelector('svg');
    const ctm = svg?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return nearestFacing(hexToWorld(cell), { x: p.x / SVG_PX, z: p.y / SVG_PX });
  }

  function paintStrokeCell(hit: Hit) {
    const key = `${hit.pos.q},${hit.pos.r}`;
    if (lastPaintedRef.current === key) return;
    lastPaintedRef.current = key;
    useHexEditorStore.getState().paintCell(hit.pos);
  }

  function endStrokeWith(e: React.PointerEvent<HTMLDivElement>) {
    if (!strokeActiveRef.current) return;
    try {
      wrapRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // capture was not active
    }
    strokeActiveRef.current = false;
    lastPaintedRef.current = null;
    useHexEditorStore.getState().endStroke();
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const store = useHexEditorStore.getState();
    const hit = hitAt(e.clientX, e.clientY);

    if (e.button === 2) {
      if (!hit || hit.hole) return;
      if (store.activeTool === 'wall') {
        const side = sideAt(hit.pos, e.clientX, e.clientY);
        if (side !== null) store.eraseEdge(hit.pos, side);
      } else {
        store.eraseCell(hit.pos);
      }
      return;
    }
    if (e.button !== 0) return;
    if (strokeActiveRef.current) return; // second touch mustn't split the stroke

    const tool = store.activeTool;
    if (TILE_TOOLS.has(tool) || tool === 'eraseHex') {
      const wrap = wrapRef.current;
      if (!wrap) return;
      wrap.setPointerCapture(e.pointerId);
      strokeActiveRef.current = true;
      lastPaintedRef.current = null;
      store.beginStroke();
      if (hit) paintStrokeCell(hit);
    } else if (hit && !hit.hole) {
      if (FIXTURE_TOOLS.has(tool)) {
        store.toggleFixture(hit.pos);
      } else if (tool === 'wall') {
        const side = sideAt(hit.pos, e.clientX, e.clientY);
        if (side !== null) store.toggleWall(hit.pos, side, store.wallOneWay);
      }
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!strokeActiveRef.current || e.buttons !== 1) return;
    const hit = hitAt(e.clientX, e.clientY);
    if (hit) paintStrokeCell(hit);
  }

  return (
    <div className="board-viewport">
      <div
        ref={wrapRef}
        className="hex-editor-board"
        data-testid="hex-editor-board"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endStrokeWith}
        onPointerCancel={endStrokeWith}
        onContextMenu={(e) => e.preventDefault()}
      >
        <HexBoardSvg board={board} visual={EMPTY_VISUAL} holes={holes} />
      </div>
    </div>
  );
}
