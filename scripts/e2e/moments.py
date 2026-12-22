"""Films real moments of a Drone Derby turn on the bare 3D board, frame by frame (#8435, asg 19153).

    <venv python with playwright> scripts/e2e/moments.py --tag before [--moments rest,laser,win] [--clips] [--strip]

The real engine plays seeded turns until one holds each moment; its events go to scene.ts with the
replay's own timings on a fake clock and seeded chance, so the same command films the same frames
before and after a change. Same idea (and clock) as hedgerow_lab.py.

--time runs the busiest board on the real clock instead and prints what a frame costs.

One browser for the whole run, on the graphics card, only while it is ours (browser.py).
Needs `npm run dev -- --port 5252`. HEADLESS ONLY.
Lands in screengrab/wow/<tag>-<moment>.jpg (.mp4 with --clips, -strip.jpg with --strip).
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
from hedgerow_lab import CLOCK
from playwright.sync_api import sync_playwright

OUT = "screengrab/wow"
FPS = 30
CHANCE = """(() => { let a = 7; Math.random = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();"""

# moment: (board, event test, ms filmed before the event, ms after it, ms after it for the still)
MOMENTS = {
    "rest": ("Grand Circuit", None, 0, 2000, 1000),
    "open": ("Grand Circuit", "opening", 0, 4500, 900),
    "play": ("Grand Circuit", "e.type === 'robot-moved' && e.pushed", 1800, 2600, 200),
    "laser": ("Proving Grounds", "e.type === 'laser-fired' && e.source === 'robot' && e.hit && e.path.length >= 4", 1500, 2200, 130),
    "blast": ("Proving Grounds", "e.type === 'robot-destroyed'", 1500, 3200, 230),
    "fall": ("Pit Archipelago", "e.type === 'robot-fell' && e.cause === 'pit'", 1500, 2400, 330),
    "flag": ("Proving Grounds", "e.type === 'checkpoint-claimed'", 1500, 2600, 420),
    "turn": ("Grand Circuit", "e.type === 'turn-ended'", 40000, 1500, 0),  # a whole turn: only with --clips
    "win": ("Hot Zone", "e.type === 'game-won'", 1500, 5500, 1400),
}

SETUP = """async ({ boardName, test, tv, before, live, first }) => {
  document.body.innerHTML = '<canvas id="c" style="position:fixed;inset:0;width:100vw;height:100vh;display:block"></canvas>';
  document.body.style.background = '#12151f';
  if (tv) document.documentElement.classList.add('tv-mode');
  const E = await import('/src/engine/index.ts');
  const { initialVisual, visualAt } = await import('/src/components/replay/visualState.ts');
  const { eventDuration } = await import('/src/components/replay/eventPresentation.ts');
  const { createBoardScene } = await import('/src/components/board3d/scene.ts');
  const board = Object.values(E.BUILTIN_BOARDS).find((b) => b.name === boardName).factory();
  const names = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Fay'];
  const flags = E.countCheckpoints(board);
  const seats = names.slice(0, Array.from({ length: 6 }, (_, i) => E.spawnPos(board, i + 1)).filter(Boolean).length);
  const wants = test && test !== 'opening' ? new Function('e', 'return ' + test) : null;
  const goal = [];
  for (let y = 0; y < board.height; y++) for (let x = 0; x < board.width; x++) if (E.flagAt(board, { x, y }) === flags) goal.push({ x, y });
  // A mid-game turn: robots spread over the board (a few near the last flag), some hurt, random hands.
  let found = null, lastError = '';
  for (let seed = first; seed <= first + 3000 && !found; seed++) {
    const rng = E.createRng(seed);
    const pick = (k) => Math.floor(rng() * k);
    const s = E.createGame(board, seats, seed, [0, 1, 2, 3, 4, 5].slice(0, seats.length));
    const used = new Set();
    s.robots.forEach((r, i) => {
      for (let tries = 0; tries < 400; tries++) {
        const near = i < 3 && tries < 40 && goal[0];
        const p = near ? { x: goal[0].x + pick(7) - 3, y: goal[0].y + pick(7) - 3 } : { x: pick(board.width), y: pick(board.height) };
        const kind = board.tiles[p.y]?.[p.x]?.kind;
        if (used.has(p.x + ',' + p.y) || !['floor', 'conveyor', 'gear'].includes(kind)) continue;
        used.add(p.x + ',' + p.y);
        r.pos = p;
        break;
      }
      r.facing = 'NESW'[pick(4)];
      r.damage = i === 5 || i === 2 ? 9 : pick(5);
      r.checkpoints = Math.max(0, flags - 1 - (i % 2));
    });
    s.turn = 7;
    const programs = {};
    for (const r of s.robots) {
      const hand = s.hands[r.player];
      for (let i = 1; i <= 5; i++) if (E.isRegisterLocked(r.damage, i)) r.lockedRegisters[i - 1] = hand.pop();
      programs[r.player] = E.autoFillProgram(hand, r.damage, [null, null, null, null, null], rng);
    }
    try {
      const events = E.executeTurn(s, programs, seed).events;
      const at = wants ? events.findIndex(wants) : 0;
      if (at >= 0) found = { s, events, at, seed };
    } catch (err) { lastError = String(err); }
  }
  if (!found) throw new Error('no turn on ' + boardName + ' has this moment ' + lastError);
  const { s, events, at } = found;
  const initial = initialVisual(s);
  const start = [];
  let t = 0;
  events.forEach((e) => { t += eventDuration(e); start.push(t); });
  const input = (cursor) => wants
    ? { board, visual: visualAt(initial, events, cursor), currentEvent: cursor ? events[cursor - 1] : null, events, cursor }
    : { board, visual: initial };
  const t0 = wants ? start[at] - before : 0;
  let cursor = 0;
  if (wants) while (cursor < events.length && start[cursor] <= t0) cursor++;
  const canvas = document.getElementById('c');
  const scene = await createBoardScene(canvas, input(cursor));
  if (live) {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    await sleep(4500);
    const gaps = []; let prev = 0, on = true;
    const tick = (now) => { if (prev) gaps.push(now - prev); prev = now; if (on) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    let calls = 0, triangles = 0;
    for (let i = 1; i <= Math.min(events.length, 40); i++) {
      scene.update({ board, visual: visualAt(initial, events, i), currentEvent: events[i - 1], events, cursor: i });
      await sleep(eventDuration(events[i - 1]));
      const st = scene.stats(); calls = Math.max(calls, st.calls); triangles = Math.max(triangles, st.triangles);
    }
    on = false;
    gaps.sort((a, b) => a - b);
    const q = (p) => +gaps[Math.floor(gaps.length * p)].toFixed(2);
    return { frames: gaps.length, medianMs: q(0.5), p95Ms: q(0.95), p99Ms: q(0.99), calls, triangles };
  }
  await window.__clock.freeze();
  // The opening flight is a moment of its own; every other one starts after it.
  if (test !== 'opening') for (let i = 0; i < 260; i++) window.__clock.step(33);
  let now = t0;
  window.__lab = {
    scene,
    frame(ms, grab) {
      now += ms;
      if (wants) while (cursor < events.length && start[cursor] <= now) scene.update(input(++cursor));
      window.__clock.step(ms);
      return grab ? canvas.toDataURL('image/jpeg', 0.93) : null;
    },
    info: () => ({ seed: found.seed, event: events[at]?.type, stats: scene.stats(),
      began: s.robots.map((r) => r.player + ' ' + r.facing + ' at ' + r.pos.x + ',' + r.pos.y),
      lost: scene.probe().filter((p) => p.visible && !p.screen.onScreen).map((p) => p.player) }),
  };
  return window.__lab.info();
}"""


def film(page, name, a) -> None:
    board, test, before, after, still_at = MOMENTS[name]
    began = time.time()
    page.goto(f"{a.base}?quality={a.quality}{a.query}#/lab", wait_until="domcontentloaded")
    page.evaluate(SETUP, {"boardName": a.board or board, "test": test, "tv": not a.no_tv, "before": before, "live": False, "first": a.seed})
    path = f"{a.out}/{a.tag}-{name}"
    ms = 1000 / FPS
    w, h = (int(v) // 2 * 2 for v in a.size.split("x"))
    whole = a.clips or a.strip
    ffmpeg = None
    if a.clips:
        ffmpeg = subprocess.Popen(
            [shutil.which("ffmpeg"), "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-",
             "-vf", f"scale={w}:{h}", "-c:v", "libx264", "-threads", "4", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p", f"{path}.mp4"],
            stdin=subprocess.PIPE)
    still = round((before + still_at) / ms)
    # Eight frames from just before the moment to its aftermath: timing, which a still can't show.
    strip = [round((before + t) / ms) for t in (-100, 33, 100, 200, 330, 530, 900, 1500)] if a.strip else []
    kept = {}
    for i in range(round((before + (after if whole else still_at)) / ms) + 1):
        want = bool(ffmpeg) or i == still or i in strip
        data = page.evaluate("([ms, grab]) => window.__lab.frame(ms, grab)", [ms, want])
        jpg = base64.b64decode(data.split(",")[1]) if data else None
        if ffmpeg:
            ffmpeg.stdin.write(jpg)
        if i in strip:
            kept[i] = jpg
        if i == still:
            with open(f"{path}.jpg", "wb") as f:
                f.write(jpg)
    if ffmpeg:
        ffmpeg.stdin.close()
        ffmpeg.wait()
    if kept:
        subprocess.run([shutil.which("ffmpeg"), "-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-i", "-",
                        "-vf", "scale=960:-1,tile=2x4:padding=4", "-frames:v", "1", "-q:v", "3", f"{path}-strip.jpg"],
                       input=b"".join(kept[i] for i in sorted(kept)), check=True)
    info = page.evaluate("window.__lab.info()")
    print(f"{path}.jpg", json.dumps(info), f"{time.time() - began:.0f}s", flush=True)
    page.evaluate("window.__lab.scene.dispose()")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5252/")
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--tag", required=True)
    ap.add_argument("--moments", default=",".join(m for m in MOMENTS if m != "turn"))
    ap.add_argument("--board", default="", help="film every moment on this board instead")
    ap.add_argument("--size", default="1516x916", help="the board's window on a 1080p TV")
    ap.add_argument("--quality", default="high")
    ap.add_argument("--query", default="", help="more URL switches, e.g. &tone=agx")
    ap.add_argument("--seed", type=int, default=1, help="first turn to try: another one deals other places and facings")
    ap.add_argument("--dpr", type=float, default=1, help="screen pixels to a CSS pixel (phones: 2 or 3)")
    ap.add_argument("--no-tv", action="store_true")
    ap.add_argument("--clips", action="store_true")
    ap.add_argument("--strip", action="store_true", help="eight frames through each moment on one sheet")
    ap.add_argument("--time", action="store_true", help="real clock: print frame times and draw calls, film nothing")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    w, h = map(int, a.size.split("x"))
    errors = []
    with sync_playwright() as pw:
        browser = launch(pw)
        for name in ["play"] if a.time else a.moments.split(","):
            page = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=a.dpr).new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: print("CONSOLE", m.text) if m.type in ("error", "warning") else None)
            page.add_init_script(CLOCK + CHANCE)
            try:
                if a.time:
                    page.goto(f"{a.base}?quality={a.quality}{a.query}#/lab", wait_until="domcontentloaded")
                    board, test, *_ = MOMENTS[name]
                    print(a.quality, a.size, json.dumps(page.evaluate(SETUP, {
                        "boardName": a.board or board, "test": test, "tv": not a.no_tv, "before": 0, "live": True, "first": a.seed})))
                else:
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
