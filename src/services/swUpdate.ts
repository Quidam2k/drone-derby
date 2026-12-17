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

import { logFlowEvent } from './telemetry';

type Listener = (available: boolean) => void;

const listeners = new Set<Listener>();
let needRefresh = false;
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;

/** How long after page load a waiting build is taken without asking (#8234). */
export const AUTO_APPLY_WINDOW_MS = 15_000;

/**
 * A waiting build is taken silently only when nothing is at stake: the page
 * is hidden (nobody is looking), or it just loaded and the player has not
 * touched anything yet (no half-programmed registers to lose). Otherwise the
 * banner asks. Pure so it can be tested.
 */
export function shouldAutoApply(opts: {
  hidden: boolean;
  msSinceLoad: number;
  interacted: boolean;
}): boolean {
  return opts.hidden || (!opts.interacted && opts.msSinceLoad <= AUTO_APPLY_WINDOW_MS);
}

// #8234: set by the first pointer/key event; a player mid-turn is never reloaded.
let interacted = false;
const loadedAt = typeof performance !== 'undefined' ? performance.now() : 0;

function announce(): void {
  for (const listener of listeners) listener(needRefresh);
}

/** Subscribe to "a newer build is waiting". Returns an unsubscribe. */
export function onUpdateAvailable(listener: Listener): () => void {
  listeners.add(listener);
  listener(needRefresh);
  return () => listeners.delete(listener);
}

/** Activate the waiting worker and reload onto the new build. */
export function takeUpdate(): void {
  logFlowEvent('sw-update-applied');
  void applyUpdate?.(true);
}

/**
 * Register the service worker and watch for updates. No-ops when the PWA
 * plugin is disabled (vitest) or the browser has no service worker.
 */
export async function installUpdatePrompt(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const { registerSW } = await import('virtual:pwa-register');
    applyUpdate = registerSW({
      immediate: true,
      onNeedRefresh() {
        needRefresh = true;
        logFlowEvent('sw-update-available');
        // #8234: take it silently when nothing is at stake.
        if (
          shouldAutoApply({
            hidden: document.visibilityState === 'hidden',
            msSinceLoad: performance.now() - loadedAt,
            interacted,
          })
        ) {
          takeUpdate();
          return;
        }
        announce();
      },
      onRegisteredSW(_url, registration) {
        // #8234: a PWA left open (or resumed from the background) never reloads
        // the page, so it would otherwise keep an old build — and old robot
        // art — indefinitely. Re-check whenever the app comes back.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void registration?.update();
        });
      },
    });
    // #8234
    window.addEventListener('pointerdown', () => { interacted = true; }, { once: true, capture: true });
    window.addEventListener('keydown', () => { interacted = true; }, { once: true, capture: true });
  } catch {
    // No virtual module (dev without the plugin, or a build with it disabled).
    // A missing update prompt must never take the app down with it.
  }
}
