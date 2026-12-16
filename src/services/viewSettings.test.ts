// Glow-up 2 (#7970): the old untouched 52-degree default moves to the new one;
// a view the player actually chose stays theirs.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VIEW } from '../components/board3d/viewMath';

function storageWith(saved: object): void {
  const data = new Map<string, string>([['dd-view', JSON.stringify(saved)]]);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
}

async function freshView() {
  vi.resetModules();
  return (await import('./viewSettings')).getView();
}

afterEach(() => vi.unstubAllGlobals());

describe('saved camera view', () => {
  it('moves an untouched old default (52, no yaw, no zoom) to the new default', async () => {
    storageWith({ yaw: 0, tilt: 52, zoom: 1, follow: 'robot', renderer: '3d' });
    const v = await freshView();
    expect(v.tilt).toBe(DEFAULT_VIEW.tilt);
    expect(v.follow).toBe('robot');
  });

  it('keeps a tilt the player chose', async () => {
    storageWith({ yaw: 0, tilt: 61, zoom: 1, follow: 'action', renderer: '3d' });
    expect((await freshView()).tilt).toBe(61);
  });

  it('keeps 52 when the player also turned or zoomed the view', async () => {
    storageWith({ yaw: 30, tilt: 52, zoom: 1, follow: 'action', renderer: '3d' });
    expect((await freshView()).tilt).toBe(52);
  });
});

describe('replay speed (12/15 playtest: remember the last speed)', () => {
  it('reads a saved speed, and falls back to 1x for anything the replay does not offer', async () => {
    storageWith({ replaySpeed: 4 });
    expect((await freshView()).replaySpeed).toBe(4);
    storageWith({ replaySpeed: 3 });
    expect((await freshView()).replaySpeed).toBe(1);
    storageWith({});
    expect((await freshView()).replaySpeed).toBe(1);
  });

  it('setView stores a valid speed and ignores an invalid one; reset keeps it', async () => {
    storageWith({});
    vi.resetModules();
    const m = await import('./viewSettings');
    m.setView({ replaySpeed: 2 });
    expect(m.getView().replaySpeed).toBe(2);
    m.setView({ replaySpeed: 7 });
    expect(m.getView().replaySpeed).toBe(1); // invalid -> default, never a bad speed
    m.setView({ replaySpeed: 4 });
    m.resetView();
    expect(m.getView().replaySpeed).toBe(4);
  });

  it('focusRobot targets that robot until reset or a follow button, without rewriting the saved follow mode', async () => {
    storageWith({});
    vi.resetModules();
    const m = await import('./viewSettings');
    const saved = m.getView().follow;
    m.focusRobot('Player 2');
    expect(m.getView().follow).toBe(saved); // transient: the saved follow mode is not rewritten
    expect(m.getViewTarget()).toBe('Player 2');
    m.resetView();
    expect(m.getViewTarget()).toBeNull();
  });
});
