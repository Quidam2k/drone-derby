// Service-worker update prompt.
//
// The build was previously registered with `registerType: 'autoUpdate'`, which
// means a returning player keeps running the PREVIOUS build until some later
// refresh. That is ordinary PWA behaviour and harmless most of the time — but
// during a playtest it silently invalidates the evidence chain: a tester files
// a bug against a build we already fixed, and the appVersion stamp only tells
// us so after someone has chased it. So: notice the new build, say so, and let
// them take it with one tap.
//
// Registration is manual (`injectRegister: null` in vite.config.ts) because
// the injected registration has nowhere to hand the callback.
//
// #8234: src/sw.ts calls skipWaiting()+clientsClaim(), so a new worker never
// sits in "waiting" and `onNeedRefresh` never fires — an open tab silently
// kept the old JS (and old robot art). The signal that DOES fire is
// `controllerchange` on a page that already had a controller, so that is what
// raises the notice. skipWaiting stays: the offline shell and push depend on it.

import { logFlowEvent } from './telemetry';

type Listener = (available: boolean) => void;

const listeners = new Set<Listener>();
let needRefresh = false;
// #8234: true when the new build is already active (skipWaiting) rather than waiting.
let needRefreshFromController = false;
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;

/** How long after page load a new build is taken without asking (#8234). */
export const AUTO_APPLY_WINDOW_MS = 15_000;
/** Two automatic reloads closer together than this are a loop: banner instead. */
export const RELOAD_LOOP_MS = 15_000;
const RELOAD_STAMP_KEY = 'dd-sw-auto-reload-at';

export type UpdateDecision = 'reload' | 'banner';

/**
 * What to do with a new build (#8234). Pure so it can be tested.
 * - A screen with unsaved work (registers partly filled, replay playing) is
 *   `held`: banner only, never a reload.
 * - Reloading twice within RELOAD_LOOP_MS means something is wrong: banner.
 * - Otherwise reload when nobody is looking (hidden), when the page is an
 *   unattended TV, or when it just loaded and nothing has been touched yet.
 */
export function decideUpdate(opts: {
  held: boolean;
  hidden: boolean;
  unattended: boolean;
  interacted: boolean;
  msSinceLoad: number;
  msSinceAutoReload: number;
}): UpdateDecision {
  if (opts.held) return 'banner';
  if (opts.msSinceAutoReload < RELOAD_LOOP_MS) return 'banner';
  if (opts.hidden || opts.unattended) return 'reload';
  return !opts.interacted && opts.msSinceLoad <= AUTO_APPLY_WINDOW_MS ? 'reload' : 'banner';
}

// #8234: set by the first pointer/key event.
let interacted = false;
const loadedAt = typeof performance !== 'undefined' ? performance.now() : 0;

// #8234: screens holding work register here; while any is held, never reload.
let holds = 0;
/** Mark the current screen as holding unsaved work. Returns the release. */
export function holdUpdates(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    if (holds === 0) settle();
  };
}

/** True while a screen holds work. Exposed for tests. */
export function updatesHeld(): boolean {
  return holds > 0;
}

function lastAutoReload(): number {
  try {
    return Number(sessionStorage.getItem(RELOAD_STAMP_KEY)) || 0;
  } catch {
    return 0;
  }
}

function reloadOntoNewBuild(): void {
  try {
    sessionStorage.setItem(RELOAD_STAMP_KEY, String(Date.now()));
  } catch {
    // Private mode: no loop guard, but a reload that works is still one reload.
  }
  logFlowEvent('sw-update-applied');
  window.location.reload();
}

/** A new build is active; reload now if it is safe, else leave the banner up. */
function settle(): void {
  if (!needRefresh) return;
  const decision = decideUpdate({
    held: holds > 0,
    hidden: document.visibilityState === 'hidden',
    unattended: window.location.hash.startsWith('#/tv/'),
    interacted,
    msSinceLoad: performance.now() - loadedAt,
    msSinceAutoReload: Date.now() - lastAutoReload(),
  });
  if (decision === 'reload') reloadOntoNewBuild();
  else announce();
}

function announce(): void {
  for (const listener of listeners) listener(needRefresh);
}

/** Subscribe to "a newer build is waiting". Returns an unsubscribe. */
export function onUpdateAvailable(listener: Listener): () => void {
  listeners.add(listener);
  listener(needRefresh);
  return () => listeners.delete(listener);
}

/** Take the new build now (the banner button): reload onto it. */
export function takeUpdate(): void {
  logFlowEvent('sw-update-applied');
  // The new worker is already active (skipWaiting); a plain reload loads it.
  // applyUpdate covers the rare build that is genuinely still waiting.
  if (applyUpdate && !needRefreshFromController) void applyUpdate(true);
  else window.location.reload();
}


/**
 * Register the service worker and watch for updates. No-ops when the PWA
 * plugin is disabled (vitest) or the browser has no service worker.
 */
export async function installUpdatePrompt(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  // #8234: a first install claims the page too; only a page that already had
  // a controller is being handed a NEWER build.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || needRefresh) return;
    needRefresh = true;
    needRefreshFromController = true;
    logFlowEvent('sw-update-available');
    settle();
  });
  window.addEventListener('pointerdown', () => { interacted = true; }, { once: true, capture: true });
  window.addEventListener('keydown', () => { interacted = true; }, { once: true, capture: true });
  try {
    const { registerSW } = await import('virtual:pwa-register');
    applyUpdate = registerSW({
      immediate: true,
      onNeedRefresh() {
        // Only reached by a build that is genuinely waiting (no skipWaiting).
        needRefresh = true;
        logFlowEvent('sw-update-available');
        settle();
      },
      onRegisteredSW(_url, registration) {
        // A PWA left open (or resumed from the background) never reloads the
        // page, so it would keep an old build indefinitely. Re-check whenever
        // the app comes back to the foreground.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void registration?.update();
        });
      },
    });
  } catch {
    // No virtual module (dev without the plugin, or a build with it disabled).
    // A missing update prompt must never take the app down with it.
  }
}
