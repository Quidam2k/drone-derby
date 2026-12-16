// Board tooltips for every input (#16450): mouse hover (350 ms still),
// touch long-press (450 ms), or a tap on a spot that is not a control. It
// never cancels a pointer event, so the 3D board's orbit drag and the card
// drag keep working. The text comes from tipsAt (boardTips.ts via the
// renderer's cell locator). Drafted by Codex, reviewed and adjusted.

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { JSX, PointerEvent, ReactNode } from 'react';

type Point = { x: number; y: number };
type Tip = Point & { lines: string[]; kind: 'mouse' | 'tap' | 'long-press' };
type Press = Point & { id: number; started: number; distance: number };

const interactive =
  'button, a, input, select, textarea, label, [role="button"], [data-tap-action]';

export function BoardTooltip({ tipsAt, children }: {
  tipsAt: (clientX: number, clientY: number) => string[] | null;
  children: ReactNode;
}): JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const lookup = useRef(tipsAt);
  const press = useRef<Press | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const pressTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);
  const lastLongPress = useRef<number | null>(null);
  const lastTouchDown = useRef<number | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number; above: boolean } | null>(null);

  useLayoutEffect(() => { lookup.current = tipsAt; }, [tipsAt]);

  const hide = useCallback(() => {
    window.clearTimeout(hideTimer.current);
    setTip(null);
  }, []);

  function show({ x, y }: Point, kind: Tip['kind']) {
    const lines = lookup.current(x, y);
    hide();
    if (!lines?.length) return;
    if (kind === 'long-press') lastLongPress.current = Date.now();
    setPosition(null);
    setTip({ x, y, lines, kind });
    if (kind !== 'mouse') hideTimer.current = window.setTimeout(hide, 4000);
  }

  useLayoutEffect(() => {
    if (!tip || !box.current) return;
    const { width, height } = box.current.getBoundingClientRect();
    const right = tip.x + 14;
    const left = right + width <= window.innerWidth - 8 ? right : tip.x - 14 - width;
    const above = tip.y - 14 - height >= 8;
    const top = above ? tip.y - 14 - height : tip.y + 14;
    setPosition({
      left: Math.max(8, Math.min(left, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(top, window.innerHeight - height - 8)) + (above ? height : 0),
      above,
    });
  }, [tip]);

  useLayoutEffect(() => {
    if (!tip) return;
    function onOutsideDown(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !host.current?.contains(event.target)) hide();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') hide();
    }
    // A scroll or a wheel-zoom moves the board under the box: its text is stale.
    document.addEventListener('pointerdown', onOutsideDown, true);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('wheel', hide, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', onOutsideDown, true);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('wheel', hide, { capture: true });
    };
  }, [tip, hide]);

  useLayoutEffect(() => () => {
    window.clearTimeout(hoverTimer.current);
    window.clearTimeout(pressTimer.current);
    window.clearTimeout(hideTimer.current);
  }, []);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    window.clearTimeout(hoverTimer.current);
    window.clearTimeout(pressTimer.current);
    const previous = press.current;
    press.current = null;
    if (event.pointerType === 'mouse' || previous) {
      hide();
      return;
    }
    lastTouchDown.current = Date.now();

    // A stationary touch or pen press uses the original contact point.
    const start = {
      x: event.clientX, y: event.clientY, id: event.pointerId,
      started: Date.now(), distance: 0,
    };
    press.current = start;
    pressTimer.current = window.setTimeout(() => show(start, 'long-press'), 450);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const point = { x: event.clientX, y: event.clientY };
    if (event.pointerType === 'mouse') {
      hide();
      window.clearTimeout(hoverTimer.current);
      // A held button is an orbit/pan or card drag, not a hover.
      if (event.buttons !== 0) return;
      hoverTimer.current = window.setTimeout(() => show(point, 'mouse'), 350);
      return;
    }

    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    start.distance = Math.max(start.distance, Math.hypot(point.x - start.x, point.y - start.y));
    if (start.distance > 8) {
      window.clearTimeout(pressTimer.current);
      hide();
    }
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    press.current = null;
    window.clearTimeout(pressTimer.current);

    // A long-press tip stays open. Only a short tap away from a control toggles it.
    const point = { x: event.clientX, y: event.clientY };
    if (Date.now() - start.started >= 450 || start.distance >= 8 ||
        Math.hypot(point.x - start.x, point.y - start.y) >= 8) return;
    if (event.target instanceof Element && event.target.closest(interactive)) return;
    if (tip && Math.hypot(point.x - tip.x, point.y - tip.y) <= 24) hide();
    else show(point, 'tap');
  }

  return (
    <div
      ref={host}
      className="board-tooltip-host"
      data-testid="board-tooltip-host"
      style={{ position: 'relative' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'mouse') return;
        window.clearTimeout(hoverTimer.current);
        hide();
      }}
      onPointerCancel={() => {
        press.current = null;
        window.clearTimeout(pressTimer.current);
        window.clearTimeout(hoverTimer.current);
        // iOS Safari cancels the pointer stream when a long press turns into
        // its own gesture; the tip that press just opened must survive that.
        const fired = lastLongPress.current;
        if (fired !== null && Date.now() - fired <= 1500) return;
        hide();
      }}
      onContextMenu={(event) => {
        // Touch and pen presses get no system context menu on the board: the
        // long press is ours (the mouse keeps its right-click menu).
        if (lastTouchDown.current !== null && Date.now() - lastTouchDown.current <= 2000) {
          event.preventDefault();
          return;
        }
        const fired = lastLongPress.current;
        if (fired !== null && (tip?.kind === 'long-press' || Date.now() - fired <= 800)) {
          event.preventDefault();
          lastLongPress.current = null;
        }
      }}
    >
      {children}
      {tip && (
        <div
          ref={box}
          className="board-tooltip"
          role="tooltip"
          data-testid="board-tooltip"
          style={{
            position: 'fixed',
            left: position?.left ?? tip.x + 14,
            top: position?.top ?? tip.y - 14,
            transform: (position?.above ?? true) ? 'translateY(-100%)' : undefined,
            pointerEvents: 'none',
          }}
        >
          {tip.lines.map((line, index) => <p key={`${index}:${line}`}>{line}</p>)}
        </div>
      )}
    </div>
  );
}
