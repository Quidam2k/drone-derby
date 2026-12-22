"""Proves nothing grows over a pit, on every Hedgerow course and from every side (#8436).

    <venv python with playwright> scripts/e2e/hedgerow_pits.py [--courses a,b] [--qualities high,low]

Lays a bright plate just under the lip of every pit, draws the course, and counts the plate's
pixels with the scenery and without it. Prints how much of each view's pits is hidden and by
which mesh; fails if any plant, stone or grass hides more than --allow percent.
Hedges, stiles, flags, machines and falling water are rules of the course and not scenery: listed, never a failure.

Needs `npm run dev -- --port 5241`. HEADLESS ONLY.
Lands in screengrab/hedgerow/pits/<course>-<quality>.jpg (the untouched picture, pits as the player sees them).
"""
import argparse
import base64
import os
import sys

from browser import launch
from hedgerow_lab import CLOCK
from playwright.sync_api import sync_playwright

OUT = "screengrab/hedgerow/pits"
VIEWS = [(0, 42), (0, 30), (60, 42), (-60, 42), (130, 42), (180, 42)]

SETUP = """async ({ course }) => {
  document.body.innerHTML = '<div class="stage stage-meadow" style="position:fixed;inset:0;border-radius:0"><canvas id="c" style="width:100vw;height:100vh;display:block"></canvas></div>';
  document.documentElement.classList.add('hedgerow');
  const src = await (await fetch('/src/hex/components/hexScene.ts')).text();
  const THREE = await import(src.match(/from "([^"]*\\/three\\.js[^"]*)"/)[1]);
  const { HEX_BOARDS, createGame, parseKey } = await import('/src/hex/engine/index.ts');
  const { simulateRace } = await import('/src/hex/engine/__tests__/courseSim.ts');
  const { initialVisual } = await import('/src/hex/components/hexVisualState.ts');
  const { hexToWorld } = await import('/src/hex/components/hexLayout.ts');
  const { createHexScene } = await import('/src/hex/components/hexScene.ts');
  const { setView } = await import('/src/services/viewSettings.ts');
  const board = HEX_BOARDS.find((b) => b.name === course);
  const pits = Object.keys(board.cells).filter((k) => board.cells[k].kind === 'pit');
  if (!pits.length) return null;
  let scene = null, camera = null;
  const add = THREE.Object3D.prototype.add;
  const aim = THREE.PerspectiveCamera.prototype.updateProjectionMatrix;
  THREE.Object3D.prototype.add = function (...a) { if (this.isScene && a.some((o) => o.isGroup)) scene = this; return add.apply(this, a); };
  THREE.PerspectiveCamera.prototype.updateProjectionMatrix = function () { if (this.far === 200) camera = this; return aim.call(this); };
  const canvas = document.getElementById('c');
  const visual = initialVisual(simulateRace(board, 2, 0).turns[0].prevState);
  // Out of the way; and with nobody at the start there is no opening shot.
  visual.racers.forEach((r) => { r.visible = false; });
  const hex = await createHexScene(canvas, { board, visual });
  THREE.Object3D.prototype.add = add;
  THREE.PerspectiveCamera.prototype.updateProjectionMatrix = aim;
  await window.__clock.freeze();
  const plates = new THREE.Group();
  const geom = new THREE.CircleGeometry(0.5774 * 0.9, 6).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: '#ff00ff', toneMapped: false, fog: false });
  for (const k of pits) { const c = hexToWorld(parseKey(k)); const p = new THREE.Mesh(geom, mat); p.position.set(c.x, -0.03, c.z); plates.add(p); }
  // The same scene and camera, drawn plain: no light effects to blur the plate's edge.
  const plain = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  plain.setSize(canvas.clientWidth, canvas.clientHeight, false);
  const gl = plain.getContext();
  const px = new Uint8Array(plain.domElement.width * plain.domElement.height * 4);
  const count = () => {
    plain.render(scene, camera);
    gl.readPixels(0, 0, plain.domElement.width, plain.domElement.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 240 && px[i + 2] > 240 && px[i + 1] < 15) n++;
    return n;
  };
  const settle = () => { for (let i = 0; i < 45; i++) window.__clock.step(50); };
  const GROUND = ['tiles', 'cliff', 'pit floors'];
  const drawn = () => {
    const out = [];
    const walk = (o) => { if (!o.visible) return; if (o.isMesh || o.isPoints || o.isLine) out.push(o); o.children.forEach(walk); };
    walk(scene);
    return out;
  };
  const without = (list) => { list.forEach((o) => { o.visible = false; }); const n = count(); list.forEach((o) => { o.visible = true; }); return n; };
  window.__pits = {
    shot() { settle(); return canvas.toDataURL('image/jpeg', 0.92); },
    look([yaw, tilt]) {
      setView({ yaw, tilt, zoom: 1, follow: 'board' });
      settle();
      const env = scene.environment;
      scene.environment = null;
      // What flies past is not growing there.
      const loose = drawn().filter((o) => o.isPoints || ['butterflies', 'seeds'].includes(o.name));
      loose.forEach((o) => { o.visible = false; });
      const rest = drawn().filter((o) => !GROUND.includes(o.name));
      scene.add(plates);
      const shown = count();
      const bare = without(rest);
      const by = [];
      if (shown < bare) for (const o of rest) {
        const n = without([o]) - shown;
        if (n > 0) by.push([o.name || o.parent?.name || o.geometry.type + ':' + (o.count ?? ''), +(100 * n / bare).toFixed(2)]);
      }
      scene.remove(plates);
      loose.forEach((o) => { o.visible = true; });
      scene.environment = env;
      return { yaw, tilt, hidden: +(100 * (1 - shown / bare)).toFixed(2), bare, by: by.sort((a, b) => b[1] - a[1]) };
    },
  };
  return { pits: pits.length, names: drawn().map((o) => o.name) };
}"""

RULES = ("hedges", "hedge hearts", "hedge roses", "stiles", "flag cloth", "poles", "waterfalls", "missile stone", "battering log", "burrow")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5241/")
    ap.add_argument("--courses", default="")
    ap.add_argument("--qualities", default="high,standard")
    ap.add_argument("--allow", type=float, default=0.3)
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    bad = 0
    with sync_playwright() as pw:
        browser = launch(pw)
        for quality in a.qualities.split(","):
            size = {"width": 1516, "height": 916} if quality == "high" else {"width": 780, "height": 900}
            page = browser.new_context(viewport=size).new_page()
            page.on("pageerror", lambda e: print("ERROR", e))
            page.add_init_script(CLOCK)
            page.goto(f"{a.base}?quality={quality}#/lab", wait_until="domcontentloaded")
            names = page.evaluate("async () => (await import('/src/hex/engine/index.ts')).HEX_BOARDS.map((b) => b.name)")
            for course in [n for n in names if not a.courses or n.lower().replace(" ", "-") in a.courses.split(",")]:
                page.goto("about:blank")
                page.goto(f"{a.base}?quality={quality}#/lab", wait_until="domcontentloaded")
                info = page.evaluate(SETUP, {"course": course})
                if not info:
                    print(f"{course} [{quality}]: no pits")
                    continue
                slug = course.lower().replace(" ", "-")
                with open(f"{OUT}/{slug}-{quality}.jpg", "wb") as f:
                    f.write(base64.b64decode(page.evaluate("window.__pits.shot()").split(",")[1]))
                for view in VIEWS:
                    r = page.evaluate("(v) => window.__pits.look(v)", view)
                    grown = [x for x in r["by"] if x[0] not in RULES]
                    fail = any(x[1] > a.allow for x in grown)
                    bad += fail
                    print("FAIL" if fail else "ok  ", f"{course} [{quality}] yaw {r['yaw']} tilt {r['tilt']}: {r['hidden']}% hidden", r["by"][:6], flush=True)
            page.context.close()
        browser.close()
    print(f"{bad} views with something growing over a pit")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
