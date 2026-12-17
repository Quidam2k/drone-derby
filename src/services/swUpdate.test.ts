// #8234: how a new build reaches an open tab. src/sw.ts skips waiting, so the
// only signal is `controllerchange`; these pin the reload rules.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTO_APPLY_WINDOW_MS, RELOAD_LOOP_MS, decideUpdate } from './swUpdate';

const base = {
  held: false,
  hidden: false,
  unattended: false,
  interacted: false,
  msSinceLoad: 2_000,
  msSinceAutoReload: Infinity,
};

describe('decideUpdate', () => {
  it('reloads a page that just loaded and was never touched', () => {
    expect(decideUpdate(base)).toBe('reload');
  });
  it('reloads a hidden page, even long after load and after interaction', () => {
    expect(decideUpdate({ ...base, hidden: true, interacted: true, msSinceLoad: 9e6 })).toBe('reload');
  });
  it('reloads an unattended TV any time', () => {
    expect(decideUpdate({ ...base, unattended: true, interacted: true, msSinceLoad: 9e6 })).toBe('reload');
  });
  it('shows the banner once the player has touched something', () => {
    expect(decideUpdate({ ...base, interacted: true })).toBe('banner');
  });
  it('shows the banner after the load window', () => {
    expect(decideUpdate({ ...base, msSinceLoad: AUTO_APPLY_WINDOW_MS + 1 })).toBe('banner');
  });
  it('NEVER reloads a held screen (half-filled program, replay playing), hidden or TV or not', () => {
    for (const extra of [{}, { hidden: true }, { unattended: true }]) {
      expect(decideUpdate({ ...base, ...extra, held: true })).toBe('banner');
    }
  });
  it('falls back to the banner when an automatic reload just happened (loop guard)', () => {
    expect(decideUpdate({ ...base, hidden: true, msSinceAutoReload: RELOAD_LOOP_MS - 1 })).toBe('banner');
    expect(decideUpdate({ ...base, hidden: true, msSinceAutoReload: RELOAD_LOOP_MS + 1 })).toBe('reload');
  });
});

describe('controllerchange wiring', () => {
  let controllerchange: (() => void) | null;
  let reload: ReturnType<typeof vi.fn>;
  let store: Map<string, string>;
  let hash: string;
  let visibility: string;

  async function load(hadController: boolean) {
    vi.resetModules();
    controllerchange = null;
    reload = vi.fn();
    store = new Map();
    vi.stubGlobal('window', {
      location: { get hash() { return hash; }, reload },
      addEventListener: () => {},
    });
    vi.stubGlobal('document', {
      get visibilityState() { return visibility; },
      addEventListener: () => {},
    });
    vi.stubGlobal('navigator', {
      serviceWorker: {
        controller: hadController ? {} : null,
        addEventListener: (_: string, fn: () => void) => { controllerchange = fn; },
      },
    });
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    const mod = await import('./swUpdate');
    await mod.installUpdatePrompt();
    const banner = vi.fn();
    mod.onUpdateAvailable(banner);
    banner.mockClear();
    return { mod, banner };
  }

  beforeEach(() => {
    hash = '#/';
    visibility = 'hidden';
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ignores the first install (no prior controller): no reload, no banner', async () => {
    const { banner } = await load(false);
    controllerchange!();
    expect(reload).not.toHaveBeenCalled();
    expect(banner).not.toHaveBeenCalled();
  });

  it('reloads a hidden page handed a newer build, and stamps the loop guard', async () => {
    await load(true);
    controllerchange!();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(Number(store.get('dd-sw-auto-reload-at'))).toBeGreaterThan(0);
  });

  it('a second controllerchange right after a reload shows the banner instead of looping', async () => {
    const first = await load(true);
    controllerchange!();
    expect(reload).toHaveBeenCalledTimes(1);
    // Same tab, "new page" with the stamp still in sessionStorage.
    const stamp = store.get('dd-sw-auto-reload-at')!;
    const second = await load(true);
    store.set('dd-sw-auto-reload-at', stamp);
    controllerchange!();
    expect(reload).not.toHaveBeenCalled();
    expect(second.banner).toHaveBeenCalledWith(true);
    void first;
  });

  it('holds back while a screen holds work, then reloads when it is released', async () => {
    const { mod, banner } = await load(true);
    const release = mod.holdUpdates();
    controllerchange!();
    expect(reload).not.toHaveBeenCalled();
    expect(banner).toHaveBeenCalledWith(true); // banner only
    release();
    expect(reload).toHaveBeenCalledTimes(1); // hidden + nothing held any more
  });

  it('release is idempotent and holds nest', async () => {
    const { mod } = await load(true);
    const a = mod.holdUpdates();
    const b = mod.holdUpdates();
    a();
    a();
    expect(mod.updatesHeld()).toBe(true);
    b();
    expect(mod.updatesHeld()).toBe(false);
  });

  it('reloads the TV page between turns even when visible and long after load', async () => {
    visibility = 'visible';
    hash = '#/tv/abc123';
    await load(true);
    controllerchange!();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a visible, touched player page gets the banner, not a reload', async () => {
    visibility = 'visible';
    const { banner } = await load(true);
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + AUTO_APPLY_WINDOW_MS + 1);
    controllerchange!();
    expect(reload).not.toHaveBeenCalled();
    expect(banner).toHaveBeenCalledWith(true);
  });
});
