// #8398 — an installed PWA has no browser back button, so the app draws one.

import type { Route } from './route';

/** Home is the end of the road. The TV keeps its Back: an installed-app TV is a computer with a mouse. */
const NO_BACK: ReadonlySet<Route['name']> = new Set(['home']);

/** Screens where Escape/Backspace also go back (the TV has a keyboard but no browser chrome). */
const KEY_BACK: ReadonlySet<Route['name']> = new Set(['tv', 'tvEntry']);

export function isTvRoute(routeName: Route['name']): boolean {
  return KEY_BACK.has(routeName);
}

/** Escape/Backspace go back on the TV routes, never while typing in a field. */
export function keyGoesBack(routeName: Route['name'], key: string, target: EventTarget | null): boolean {
  if (!KEY_BACK.has(routeName) || (key !== 'Escape' && key !== 'Backspace')) return false;
  const el = target as HTMLElement | null;
  const tag = el?.tagName;
  return !(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable);
}

/** Running as an installed app (no browser chrome)? iOS Safari uses navigator.standalone. */
export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function showAppBack(routeName: Route['name'], standalone: boolean): boolean {
  return standalone && !NO_BACK.has(routeName);
}

/** One step back if there is a step; otherwise (a deep link opened cold) the home screen. */
export function backAction(historyLength: number): 'back' | 'home' {
  return historyLength > 1 ? 'back' : 'home';
}
