// Which board cell is under a viewport point, whatever drew the board
// (#16450). Each renderer registers a locator on its own root element — the
// DOM grid, the hex SVG, a 3D canvas (plane raycast) — and the tooltip layer
// asks whichever registered element is under the point. A WeakMap, so an
// unmounted board's locator goes with its element.

export type CellLocator<C> = (clientX: number, clientY: number) => C | null;

const locators = new WeakMap<Element, CellLocator<unknown>>();

/** Register `locate` for `el`; returns the unregister function. */
export function registerCellLocator<C>(el: Element, locate: CellLocator<C>): () => void {
  locators.set(el, locate);
  return () => {
    if (locators.get(el) === locate) locators.delete(el);
  };
}

/** The cell under (clientX, clientY), from the nearest registered ancestor of the element there. */
export function cellAtPoint<C>(clientX: number, clientY: number): C | null {
  if (typeof document === 'undefined') return null;
  let el: Element | null = document.elementFromPoint(clientX, clientY);
  while (el) {
    const locate = locators.get(el);
    if (locate) return locate(clientX, clientY) as C | null;
    el = el.parentElement;
  }
  return null;
}

/** Square-grid locator from an element's box: the grid fills it, `width` x `height` cells. */
export function gridCell(
  el: Element,
  width: number,
  height: number,
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  // Inside the border: the grid is the client box, not the border box.
  const r = el.getBoundingClientRect();
  const w = el.clientWidth || r.width;
  const h = el.clientHeight || r.height;
  if (w <= 0 || h <= 0) return null;
  const x = Math.floor(((clientX - r.left - el.clientLeft) / w) * width);
  const y = Math.floor(((clientY - r.top - el.clientTop) / h) * height);
  return x >= 0 && y >= 0 && x < width && y < height ? { x, y } : null;
}
