"""Films real moments of a Hedgerow race on the bare 3D board, frame by frame (#8436).

    <venv python with playwright> scripts/e2e/hedgerow_lab.py --tag before [--moments rest,hit,win] [--clips] [--strips]

A seeded bot race (engine/__tests__/courseSim.ts) is played by the real engine; the lab finds a
turn that holds each moment, feeds its events to hexScene with the replay's own timings, and
steps a fake clock, so the same command films the same frames before and after a change.

--strips writes <tag>-<moment>-strip.jpg: ten frames across the effect, cropped to the hexes it
touches, with the milliseconds since its event on each. Judge an effect from these, never one still.
A staged moment (STAGED) feeds hand-written events to the scene, for what no bot race contains.

One browser for the whole run, on the graphics card, only while it is ours (browser.py).
Needs `npm run dev -- --port 5241`. HEADLESS ONLY.
Lands in screengrab/hedgerow/lab/<tag>-<moment>.png (and .mp4 with --clips).
"""
import argparse
import base64
import io
import json
import os
import shutil
import subprocess
import sys
import time

from browser import launch
from PIL import Image, ImageDraw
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
    "miss": ("ant-trails", "e.type === 'laser-fired' && !e.hit && e.path.length > 2", 300, 1600, 130),
    "missile": ("millpond", "e.type === 'laser-fired' && e.source === 'board' && e.path.length > 2", 300, 1600, 130),
    "blocked": ("hedge-garden", "e.type === 'racer-blocked'", 500, 1500, 130),
    "hedge": ("hedge-garden", "e.type === 'racer-blocked' && board.walls.some((w) => w.q === e.at.q && w.r === e.at.r && w.side === e.dir)", 500, 1500, 130),
    "bumped": ("ant-trails", "e.type === 'conveyor-bumped'", 500, 1500, 260),
    "pusher": ("millpond", "e.type === 'pusher-fired'", 500, 1500, 130),
    "pit": ("ant-trails", "e.type === 'racer-fell' && e.cause === 'pit'", 700, 2200, 500),
    "destroyed": ("millpond", "e.type === 'racer-destroyed'", 500, 2600, 200),
    "respawn": ("ant-trails", "e.type === 'racer-respawned'", 300, 1800, 260),
    "portal": ("millpond", "e.type === 'racer-teleported' && e.via === 'portal'", 500, 1800, 200),
    "repair": ("millpond", "e.type === 'repair'", 300, 1500, 200),
    "whirlpool": ("millpond", "e.type === 'damage' && e.source === 'whirlpool'", 300, 1500, 160),
    "run": ("first-meadow", "e.type === 'racer-moved' && !e.leap && !e.pushed", 300, 1200, 100),
    "leap": ("first-meadow", "e.type === 'racer-moved' && e.leap", 300, 1500, 160),
    # Six racers, six ways to face, dealt by --deal: the picture a stranger has to read.
    "facings": ("hedge-garden", "facings", 0, 300, 100),
    "wade": ("millpond", "e.type === 'conveyor-moved' && board.cells[e.from.q + ',' + e.from.r].kind === 'water'", 300, 1200, 130),
}

# What no bot race on a built-in course contains: events by hand, from a racer `a` and a neighbour `b`.
# moment: (course, events, ms after, ms for the still). The first event is the one filmed.
_hurt = "[{ type: 'damage', player: a.player, amount: 1, total: 3, source: '%s' }]"
STAGED = {
    "crusher": ("hedge-garden", "[{ type: 'crusher-crushed', player: a.player, at: a.pos }, { type: 'racer-destroyed', player: a.player, at: a.pos }]", 2400, 160),
    "flamer": ("hedge-garden", _hurt % "flamer", 1600, 200),
    "radiation": ("hedge-garden", _hurt % "radiation", 1600, 200),
    "waste": ("hedge-garden", _hurt % "waste", 1600, 200),
    "spines": ("hedge-garden", _hurt % "spines", 1400, 130),
    "bully": ("hedge-garden", _hurt % "bully", 1400, 130),
    "repulsed": ("hedge-garden", "[{ type: 'repulsed', player: a.player, from: a.pos, to: a.pos }]", 1400, 130),
}

# Milliseconds after its event that a strip runs to, where 900 is not right.
STRIP_TO = {"flag": 2400, "win": 5000, "fall": 1700, "pit": 1700, "destroyed": 1700, "crusher": 1700, "run": 600, "wade": 600, "spines": 700, "bully": 700}
STRIP_FRAMES = 10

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

SETUP = """async ({ course, test, players, tv, before, staged, deal }) => {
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
  const wants = test && test !== 'opening' && test !== 'facings' ? new Function('e', 'prev', 'board', 'return ' + test) : null;
  let found = null;
  for (let g = 0; g < 40 && !found; g++) {
    for (const turn of simulateRace(board, players, g).turns) {
      const at = wants ? turn.events.findIndex((e, i) => wants(e, turn.events[i - 1], board)) : 0;
      if (at >= 0) { found = { ...turn, at, g }; break; }
    }
  }
  if (!found) throw new Error('no race on ' + course + ' has this moment');
  let { prevState, events, at } = found;
  if (staged) {
    // Mid-race, so the racers stand about the course; then only the events asked for.
    prevState = simulateRace(board, players, 0).turns[3].prevState;
    const up = prevState.racers.filter((r) => !r.eliminated && !r.destroyed);
    events = [{ type: 'turn-started', turn: prevState.turn }, ...new Function('a', 'b', 'return ' + staged)(up[1], up[2]), { type: 'turn-ended', turn: prevState.turn }];
    at = 1;
  }
  if (test === 'facings') prevState = simulateRace(board, players, deal).turns[3].prevState;
  const initial = initialVisual(prevState);
  if (test === 'facings') {
    initial.racers.forEach((r, i) => { r.facing = (i * (deal % 2 ? 5 : 1) + deal) % 6; });
    console.log('FACINGS', JSON.stringify(initial.racers.map((r) => [r.species, r.pos, r.facing, r.visible])));
  }
  // When each event lands, as the replay plays them.
  const start = [];
  let t = 0;
  events.forEach((e) => { t += eventDuration(e); start.push(t); });
  const input = (cursor) => wants
    ? { board, visual: visualAt(initial, events, cursor), currentEvent: cursor ? events[cursor - 1] : null, events, cursor }
    : { board, visual: initial };
  const t0 = wants ? Math.max(0, start[at] - before) : 0;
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
    /** The box on the canvas, in 0-1, round every hex the event touches. */
    box() {
      const e = events[at];
      const v = visualAt(initial, events, at + 1);
      const who = v.racers.find((r) => r.player === (e.player ?? e.hit));
      const hexes = [e.at, e.pos, e.from, e.to, e.origin, ...(e.path ?? []), ...(e.riders ?? []).flatMap((r) => [r.from, r.to]), who?.pos];
      const want = new Set(hexes.filter((h) => h && h.q !== undefined).map((h) => h.q + ',' + h.r));
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      const r = canvas.getBoundingClientRect();
      for (let y = 4; y < r.height; y += 10) for (let x = 4; x < r.width; x += 10) {
        const h = scene.cellAt(r.left + x, r.top + y);
        if (!h || !want.has(h.q + ',' + h.r)) continue;
        x0 = Math.min(x0, x / r.width); x1 = Math.max(x1, x / r.width);
        y0 = Math.min(y0, y / r.height); y1 = Math.max(y1, y / r.height);
      }
      return x1 > x0 ? [x0, y0, x1, y1] : null;
    },
    /** Nothing left to play, and a moment's grace after it. */
    done: () => !!wants && now > start[start.length - 1] + 1800,
    info: () => ({ race: found.g, turn: prevState.turn, event: events[at]?.type, stats: scene.stats(), at: scene.probe().filter((p) => p.visible).length }),
  };
  return window.__lab.info();
}"""


def save_strip(path, frames, box, wide) -> None:
    """Ten frames in one picture, cropped to the action and enlarged, each marked with its time."""
    w, h = frames[0][1].size
    x0, y0, x1, y1 = [v * s for v, s in zip(box or (0, 0, 1, 1), (w, h, w, h))]
    # Effects rise and spread, so leave room; and keep one shape, so strips compare.
    cw = min(w, max(330, (x1 - x0) + 150, ((y1 - y0) + 150) * 1.35) * wide)
    ch = min(h, cw / 1.35)
    left = min(max(0, (x0 + x1) / 2 - cw / 2), w - cw)
    top = min(max(0, (y0 + y1) / 2 - ch * 0.56), h - ch)
    tile = (560, round(560 * ch / cw))
    sheet = Image.new("RGB", (tile[0] * 5, tile[1] * 2))
    for i, (ms, im) in enumerate(frames[:STRIP_FRAMES]):
        cell = im.crop((round(left), round(top), round(left + cw), round(top + ch))).resize(tile, Image.LANCZOS)
        d = ImageDraw.Draw(cell)
        d.rectangle((0, 0, 74, 18), fill="black")
        d.text((5, 3), f"{ms:.0f} ms", fill="white")
        sheet.paste(cell, (tile[0] * (i % 5), tile[1] * (i // 5)))
    sheet.save(f"{path}-strip.jpg", quality=90)


def film(page, name, a) -> None:
    staged = None
    if name in STAGED:
        course, staged, after, still_at = STAGED[name]
        test, before = "true", 300
    else:
        course, test, before, after, still_at = MOMENTS[name]
    began = time.time()
    page.goto(f"{a.base}?quality={a.quality}#/lab", wait_until="domcontentloaded")
    info = page.evaluate(SETUP, {"course": a.course or course, "test": test, "players": a.players, "tv": not a.no_tv, "before": before, "staged": staged, "deal": a.deal})
    box = page.evaluate("window.__lab.box()") if a.strips and test != "opening" else None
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
    strip = set()
    if a.strips:
        end = a.strip_to or STRIP_TO.get(name, 900)
        strip = {round((before + end * i / (STRIP_FRAMES - 1)) / ms) + 1 for i in range(STRIP_FRAMES)}
    frames = []
    peak = 0
    for i in range(max(strip | {round((before + (after if a.clips else still_at)) / ms)}) + 1):
        data = page.evaluate("([ms, grab]) => window.__lab.frame(ms, grab)", [ms, bool(ffmpeg) or i == still or i in strip])
        jpg = base64.b64decode(data.split(",")[1]) if data else None
        if i in strip:
            frames.append(((i + 1) * ms - before, Image.open(io.BytesIO(jpg)).convert("RGB")))
            peak = max(peak, page.evaluate("window.__lab.info().stats.calls"))
        if ffmpeg:
            ffmpeg.stdin.write(jpg)
        if name == "full" and i % 30 == 0 and page.evaluate("window.__lab.done()"):
            break
        if i == still:
            with open(f"{path}.jpg", "wb") as f:
                f.write(jpg)
    if frames:
        save_strip(path, frames, box, a.wide)
    if ffmpeg:
        ffmpeg.stdin.close()
        ffmpeg.wait()
    info = {**page.evaluate("window.__lab.info()"), "peakCalls": peak}
    print(f"{path}.jpg", json.dumps(info), f"{time.time() - began:.0f}s", flush=True)
    page.evaluate("window.__lab.scene.dispose()")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5241/")
    ap.add_argument("--tag", required=True)
    ap.add_argument("--moments", default=",".join(m for m in MOMENTS if m not in ("full", "facings")))
    ap.add_argument("--course", default="", help="film every moment on this course instead")
    ap.add_argument("--deal", type=int, default=0, help="which race and facings the `facings` picture shows")
    ap.add_argument("--players", type=int, default=6)
    ap.add_argument("--size", default="1516x916", help="the board's window on a 1080p TV")
    ap.add_argument("--quality", default="high")
    ap.add_argument("--dpr", type=float, default=1, help="a phone's pixel density")
    ap.add_argument("--no-tv", action="store_true")
    ap.add_argument("--clips", action="store_true")
    ap.add_argument("--strips", action="store_true", help="ten cropped frames across each effect, in one picture")
    ap.add_argument("--strip-to", type=int, default=0, help="end every strip this many ms after its event")
    ap.add_argument("--wide", type=float, default=1, help="crop this much wider than the hexes the event touches")
    ap.add_argument("--still", action="store_true", help="as a player with reduced motion sees it")
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    w, h = map(int, a.size.split("x"))
    errors = []
    with sync_playwright() as pw:
        browser = launch(pw)
        for name in a.moments.split(","):
            page = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=a.dpr, reduced_motion="reduce" if a.still else None).new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: print("CONSOLE", m.text) if m.type == "error" or m.text.startswith("FACINGS") else None)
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
