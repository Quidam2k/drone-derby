// Drag a hand card onto a register (#16315: "I should be able to click and
// drag a card onto it"). Pointer Events rather than HTML5 drag-and-drop,
// which iOS Safari never fires for touch. Tap-to-select and every other click
// handler keep working: a press only becomes a drag once it has moved.
//
// Registers opt in with `data-register={index}`; the hand card spreads
// `{...dragProps(card.id)}`. Shared by the classic and Hedgerow views.

import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

/** Movement before a press counts as a drag, so a slightly shaky tap is still a tap. */
const DRAG_THRESHOLD_PX = 8;

interface Drag {
  cardId: string;
  /** Only this finger moves or drops the card; a second touch is ignored. */
  pointerId: number;
  source: HTMLElement;
  startX: number;
  startY: number;
  ghost: HTMLElement | null;
  target: HTMLElement | null;
  cleanup: () => void;
}

function isDisabled(el: HTMLElement): boolean {
  return (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true';
}

/** The enabled register under a screen point, if any. */
export function registerAt(x: number, y: number): HTMLElement | null {
  const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-register]') ?? null;
  return hit && !isDisabled(hit) ? hit : null;
}

/** The browser fires a click on the drop spot after pointerup; that click must not also act. */
function swallowNextClick(): void {
  const stop = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    window.removeEventListener('click', stop, true);
  };
  window.addEventListener('click', stop, true);
  setTimeout(() => window.removeEventListener('click', stop, true), 0);
}

export function useCardDrag(onDrop: (cardId: string, register: number) => void) {
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  const active = useRef<Drag | null>(null);

  useEffect(() => () => active.current?.cleanup(), []);

  return useCallback(
    (cardId: string) => ({
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        if (e.button !== 0 || !e.isPrimary) return;
        active.current?.cleanup();

        const setTarget = (drag: Drag, next: HTMLElement | null) => {
          if (drag.target === next) return;
          drag.target?.classList.remove('drop-target');
          next?.classList.add('drop-target');
          drag.target = next;
        };

        const move = (ev: PointerEvent) => {
          const drag = active.current;
          if (!drag || ev.pointerId !== drag.pointerId) return;
          const dx = ev.clientX - drag.startX;
          const dy = ev.clientY - drag.startY;
          if (!drag.ghost) {
            if (Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) return;
            const rect = drag.source.getBoundingClientRect();
            const ghost = drag.source.cloneNode(true) as HTMLElement;
            ghost.classList.add('card-drag-ghost');
            Object.assign(ghost.style, {
              position: 'fixed',
              left: `${rect.left}px`,
              top: `${rect.top}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
              margin: '0',
              pointerEvents: 'none',
              zIndex: '1000',
              opacity: '0.9',
            });
            document.body.appendChild(ghost);
            drag.source.classList.add('card-dragging');
            drag.ghost = ghost;
          }
          drag.ghost.style.transform = `translate(${dx}px, ${dy}px)`;
          setTarget(drag, registerAt(ev.clientX, ev.clientY));
        };

        const up = (ev: PointerEvent) => {
          const drag = active.current;
          if (drag && ev.pointerId !== drag.pointerId) return;
          if (drag?.ghost) {
            const target = registerAt(ev.clientX, ev.clientY);
            swallowNextClick();
            if (target) onDropRef.current(drag.cardId, Number(target.dataset.register));
          }
          drag?.cleanup();
        };

        const cancel = (ev: PointerEvent) => {
          if (ev.pointerId === active.current?.pointerId) active.current.cleanup();
        };

        const drag: Drag = {
          cardId,
          pointerId: e.pointerId,
          source: e.currentTarget,
          startX: e.clientX,
          startY: e.clientY,
          ghost: null,
          target: null,
          cleanup: () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            drag.ghost?.remove();
            drag.source.classList.remove('card-dragging');
            setTarget(drag, null);
            if (active.current === drag) active.current = null;
          },
        };
        active.current = drag;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
      },
    }),
    [],
  );
}
