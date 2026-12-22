"""Films real moments of a Hedgerow race on the bare 3D board, frame by frame (#8436).

    <venv python with playwright> scripts/e2e/hedgerow_lab.py --tag before [--moments rest,hit,win] [--clips]

A seeded bot race (engine/__tests__/courseSim.ts) is played by the real engine; the lab finds a
turn that holds each moment, feeds its events to hexScene with the replay's own timings, and
steps a fake clock, so the same command films the same frames before and after a change.

One browser for the whole run, on the graphics card, only while it is ours (browser.py).
Needs `npm run dev -- --port 5241`. HEADLESS ONLY.
Lands in screengrab/hedgerow/lab/<tag>-<moment>.png (and .mp4 with --clips).
"""
import argparse
import base64
import json
import os
import shutil
import subprocess
import sys
import time

from browser import launch
from playwright.sync_api import sync_playwright

OUT = "screengrab/hedgerow/lab"
FPS = 30

# moment: (course, event test, ms filmed before the event, ms after it, ms after it for the still)
MOMENTS = {
    "rest": ("hedge-garden", None, 0, 2000, 1000),
    "open": ("hedge-garden", "opening", 0, 4500, 700),
    "turn": ("hedge-garden", "e.type === 'racer-moved' && e.pushed", 1800, 2600, 200),
    # A whole turn from its first event, every register, at real speed.
    "full": ("hedge-garden", "e.type === 'register-started' && e.register === 1", 400, 60000, 3000),
    "belt": ("ant-trails", "e.type === 'conveyor-moved'", 1500, 2400, 200),
    # No built-in course has a belt that runs off the edge, so the fall is a racer walking off.
    "fall": ("ant-trails", "e.type === 'racer-fell' && e.cause === 'edge'", 1500, 2600, 380),
    "hit": ("millpond", "e.type === 'laser-fired' && e.hit", 1500, 2400, 130),
    "flag": ("millpond", "e.type === 'checkpoint-claimed'", 1500, 2600, 420),
    "win": ("hedge-garden", "e.type === 'game-won'", 1500, 5000, 900),
}

CLOCK = """(() => {
  const real = { now: performance.now.bind(performance), raf: window.requestAnimationFrame.bind(window), caf: window.cancelAnimationFrame.bind(window) };
  let fake = null, id = 1e6, queue = [];
  performance.now = () => (fake === null ? real.now() : fake);
  window.requestAnimationFrame = (cb) => { if (fake === null) return real.raf(cb); queue.push([++id, cb]); return id; };
  window.cancelAnimationFrame = (h) => { queue = queue.filter((q) => q[0] !== h); real.caf(h); };
  window.__clock = {
    // Two real frames later, whatever was queued on the browser's clock has moved to this one.
    freeze() { fake = real.now(); return new Promise((r) => real.raf(() => real.raf(r))); },
    step(ms) { fake += ms; const run = queue; queue = []; for (const [, cb] of run) cb(fake); },
  };
})();"""

SETUP = """async ({ course, test, players, tv, before }) => {
  document.body.innerHTML = '<div class="stage stage-meadow" style="position:fixed;inset:0;border-radius:0"><canvas id="c" style="width:100vw;height:100vh;display:block"></canvas></div>';
  document.documentElement.classList.add('hedgerow');
  if (tv) document.documentElement.classList.add('tv-mode');
  const { HEX_BOARDS } = await import('/src/hex/engine/index.ts');
  const { simulateRace } = await import('/src/hex/engine/__tests__/courseSim.ts');
  const { initialVisual, visualAt } = await import('/src/hex/components/hexVisualState.ts');
  const { eventDuration } = await import('/src/hex/components/hexEventPresentation.ts');
  const { createHexScene } = await import('/src/hex/components/hexScene.ts');
  const board = HEX_BOARDS.find((b) => b.name.toLowerCase().replace(/ /g, '-') === course);
  if (!board) throw new Error('no course ' + course);
  const wants = test && test !== 'opening' ? new Function('e', 'prev', 'return ' + test) : null;
  let found = null;
  for (let g = 0; g < 40 && !found; g++) {
    for (const turn of simulateRace(board, players, g).turns) {
      const at = wants ? turn.events.findIndex((e, i) => wants(e, turn.events[i - 1])) : 0;
      if (at >= 0) { found = { ...turn, at, g }; break; }
    }
  }
  if (!found) throw new Error('no race on ' + course + ' has this moment');
  const { prevState, events, at } = found;
  const initial = initialVisual(prevState);
  // When each event lands, as the replay plays them.
  const start = [];
  let t = 0;
  events.forEach((e) => { t += eventDuration(e); start.push(t); });
  const input = (cursor) => wants
    ? { board, visual: visualAt(initial, events, cursor), currentEvent: cursor ? events[cursor - 1] : null, events, cursor }
    : { board, visual: initial };
  const t0 = wants ? start[at] - before : 0;
  let cursor = 0;
  if (wants) while (cursor < events.length && start[cursor] <= t0) cursor++;
  const scene = await createHexScene(document.getElementById('c'), input(cursor));
  await window.__clock.freeze();
  // The opening flight is a moment of its own; every other one starts after it.
  if (test !== 'opening') for (let i = 0; i < 260; i++) window.__clock.step(33);
  let now = t0;
  const canvas = document.getElementById('c');
  window.__lab = {
    scene,
    frame(ms, grab) {
      now += ms;
      if (wants) while (cursor < events.length && start[cursor] <= now) scene.update(input(++cursor));
      window.__clock.step(ms);
      return grab ? canvas.toDataURL('image/jpeg', 0.93) : null;
    },
    /** Nothing left to play, and a moment's grace after it. */
    done: () => !!wants && now > start[start.length - 1] + 1800,
    info: () => ({ race: found.g, turn: prevState.turn, event: events[at]?.type, stats: scene.stats(), at: scene.probe().filter((p) => p.visible).length }),
  };
  return window.__lab.info();
}"""


def film(page, name, a) -> None:
    course, test, before, after, still_at = MOMENTS[name]
    began = time.time()
    page.goto(f"{a.base}?quality={a.quality}#/lab", wait_until="domcontentloaded")
    info = page.evaluate(SETUP, {"course": a.course or course, "test": test, "players": a.players, "tv": not a.no_tv, "before": before})
    path = f"{OUT}/{a.tag}-{name}"
    ms = 1000 / FPS
    ffmpeg = None
    if a.clips:
        w, h = a.size.split("x")
        ffmpeg = subprocess.Popen(
            [shutil.which("ffmpeg"), "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-",
             "-vf", f"scale={int(w) // 2 * 2}:{int(h) // 2 * 2}", "-c:v", "libx264", "-threads", "4", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p", f"{path}.mp4"],
            stdin=subprocess.PIPE)
    still = round((before + still_at) / ms)
    for i in range(round((before + (after if a.clips else still_at)) / ms) + 1):
        data = page.evaluate("([ms, grab]) => window.__lab.frame(ms, grab)", [ms, bool(ffmpeg) or i == still])
        jpg = base64.b64decode(data.split(",")[1]) if data else None
        if ffmpeg:
            ffmpeg.stdin.write(jpg)
        if name == "full" and i % 30 == 0 and page.evaluate("window.__lab.done()"):
            break
        if i == still:
            with open(f"{path}.jpg", "wb") as f:
                f.write(jpg)
    if ffmpeg:
        ffmpeg.stdin.close()
        ffmpeg.wait()
    info = page.evaluate("window.__lab.info()")
    print(f"{path}.jpg", json.dumps(info), f"{time.time() - began:.0f}s", flush=True)
    page.evaluate("window.__lab.scene.dispose()")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5241/")
    ap.add_argument("--tag", required=True)
    ap.add_argument("--moments", default=",".join(m for m in MOMENTS if m != "full"))
    ap.add_argument("--course", default="", help="film every moment on this course instead")
    ap.add_argument("--players", type=int, default=6)
    ap.add_argument("--size", default="1516x916", help="the board's window on a 1080p TV")
    ap.add_argument("--quality", default="high")
    ap.add_argument("--no-tv", action="store_true")
    ap.add_argument("--clips", action="store_true")
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    w, h = map(int, a.size.split("x"))
    errors = []
    with sync_playwright() as pw:
        browser = launch(pw)
        for name in a.moments.split(","):
            page = browser.new_context(viewport={"width": w, "height": h}).new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: print("CONSOLE", m.text) if m.type == "error" else None)
            page.add_init_script(CLOCK)
            try:
                film(page, name, a)
            except Exception as e:  # one bad moment must not cost the others
                errors.append(f"{name}: {e}")
            page.context.close()
        browser.close()
    for e in errors:
        print("ERROR", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
