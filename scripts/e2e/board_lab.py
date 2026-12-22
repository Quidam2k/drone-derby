"""Headless close look at the classic 3D board on its own, without playing a game (#8435).

    <venv python with playwright> scripts/e2e/board_lab.py --out screengrab/glowup3/p1.png [--board "Hot Zone"]
        [--size 1515x965] [--tv] [--robots 6] [--query quality=standard] [--gpu] [--settle 1500]

Loads scene.ts straight from the dev server (npm run dev) onto a full-page canvas and prints
draw calls, triangles and, with --time, the mean frame time. HEADLESS ONLY - never opens a window.

--gpu draws on the real graphics card: that needs Todd's say-so each time, so the run refuses
unless `python Q:/Pantheon/src/solace_gpu.py status` says the card is ours.
"""
import argparse
import json
import subprocess
import sys

from playwright.sync_api import sync_playwright

JS = """async ({ board, tv, robots, view, settle, time, wrecks, event, after }) => {
  document.body.innerHTML = '<canvas id="c" style="position:fixed;inset:0;width:100vw;height:100vh;display:block"></canvas>';
  document.body.style.background = '#12151f';
  if (tv) document.documentElement.classList.add('tv-mode');
  const { BUILTIN_BOARDS } = await import('/src/engine/boards.ts');
  const { setView } = await import('/src/services/viewSettings.ts');
  const { createBoardScene } = await import('/src/components/board3d/scene.ts');
  const made = Object.values(BUILTIN_BOARDS).map((b) => b.factory());
  const def = made.find((b) => b.name === board) ?? made[0];
  if (view) setView(view);
  const spread = [[2, 3, 'E'], [5, 5, 'N'], [7, 2, 'W'], [4, 7, 'S'], [8, 8, 'N'], [1, 6, 'E']];
  const visual = {
    register: 2, winner: null,
    robots: Array.from({ length: robots }, (_, i) => ({
      player: 'p' + i, pos: { x: spread[i][0], y: spread[i][1] }, facing: spread[i][2],
      damage: wrecks ? i * 2 : 0, lives: 3, checkpoints: 0, visible: true, eliminated: false,
    })),
  };
  const canvas = document.getElementById('c');
  const scene = await createBoardScene(canvas, { board: def, visual });
  scene.update({ board: def, visual });
  await new Promise((r) => setTimeout(r, settle));
  if (event) {
    scene.update({ board: def, visual, currentEvent: event });
    await new Promise((r) => setTimeout(r, after));
  }
  let ms = null;
  if (time) {
    const t0 = performance.now();
    let n = 0;
    await new Promise((r) => { const f = () => { n++; performance.now() - t0 > 2000 ? r() : requestAnimationFrame(f); }; f(); });
    ms = (performance.now() - t0) / n;
  }
  return { board: def.name, stats: scene.stats(), view: scene.view(), ms };
}"""


EVENTS = {
    "blast": {"type": "robot-destroyed", "player": "p1", "at": {"x": 5, "y": 5}},
    "laser": {"type": "laser-fired", "source": "robot", "shooter": "p0", "hit": "p2", "strength": 1,
              "path": [{"x": 3, "y": 3}, {"x": 4, "y": 3}, {"x": 5, "y": 3}, {"x": 6, "y": 3}, {"x": 7, "y": 3}]},
    "flag": {"type": "checkpoint-claimed", "player": "p1", "checkpoint": 1},
    "win": {"type": "game-won", "player": "p1"},
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5251/")
    ap.add_argument("--out", required=True)
    ap.add_argument("--board", default="Proving Grounds")
    ap.add_argument("--size", default="1515x965")
    ap.add_argument("--tv", action="store_true")
    ap.add_argument("--gpu", action="store_true")
    ap.add_argument("--time", action="store_true")
    ap.add_argument("--wrecks", action="store_true", help="give the robots rising damage")
    ap.add_argument("--robots", type=int, default=6)
    ap.add_argument("--query", default="")
    ap.add_argument("--view", default="", help='JSON for setView, e.g. {"tilt":30,"yaw":35,"zoom":0.5}')
    ap.add_argument("--event", choices=sorted(EVENTS), help="play one moment, then shoot --after ms into it")
    ap.add_argument("--after", type=int, default=120)
    ap.add_argument("--settle", type=int, default=4500, help="ms, past the opening flyover")
    a = ap.parse_args()
    args = ["--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    if a.gpu:
        out = subprocess.run([sys.executable, "Q:/Pantheon/src/solace_gpu.py", "status"], capture_output=True, text=True)
        line = json.loads(out.stdout.strip().splitlines()[-1]).get("line", "")
        if "ours" not in line:
            print("REFUSED: graphics card is not ours right now:", line)
            return 2
        args = ["--mute-audio", "--use-angle=d3d11", "--ignore-gpu-blocklist"]
    w, h = (int(n) for n in a.size.split("x"))
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=args)
        page = browser.new_page(viewport={"width": w, "height": h})
        page.on("pageerror", lambda e: print("PAGEERROR", e))
        page.on("console", lambda m: print("CONSOLE", m.text) if m.type == "error" else None)
        page.goto(a.base + ("?" + a.query if a.query else "") + "#/lab", wait_until="domcontentloaded")
        info = page.evaluate(JS, {"board": a.board, "tv": a.tv, "robots": a.robots, "time": a.time, "wrecks": a.wrecks,
                                  "view": json.loads(a.view) if a.view else None, "settle": a.settle,
                                  "event": EVENTS.get(a.event), "after": a.after})
        page.screenshot(path=a.out)
        browser.close()
    print(json.dumps({k: info[k] for k in ("board", "stats", "ms")}), a.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
