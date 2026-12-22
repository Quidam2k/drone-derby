"""Headless check for G3b (#16450/#16452): board tooltips + phase badges.

    <venv python with playwright> scripts/e2e/g3b_tooltips.py --base http://localhost:5231/

For each game (classic: The Gauntlet; hex: Millpond — both have pushers),
in 2D and 3D: start a hot-seat game, find a pusher cell, mouse-hover it and
read the tooltip; then on a 420px touch viewport (3D) TAP it and read again.
Prints each tooltip and exits 1 if any is missing or does not name its
registers. Shots: screengrab/glowup/g3b-*.png. HEADLESS ONLY.
"""
import argparse
import os
import sys

from browser import launch
from playwright.sync_api import sync_playwright

# A 3D board's cell -> a viewport point, by scanning the scene's own cellAt.
SCAN = """([hook, want]) => {
  const scene = window[hook];
  const canvas = document.querySelector('.board-view canvas');
  if (!scene || !canvas) return null;
  const r = canvas.getBoundingClientRect();
  let best = null;
  for (let y = r.top + 4; y < r.bottom - 4; y += 4) {
    for (let x = r.left + 4; x < r.right - 4; x += 4) {
      const c = scene.cellAt(x, y);
      if (!c) continue;
      const hit = 'q' in want ? c.q === want.q && c.r === want.r : c.x === want.x && c.y === want.y;
      if (!hit) continue;
      const el = document.elementFromPoint(x, y);
      if (el !== canvas) continue;
      if (!best) best = { x, y, n: 0, sx: 0, sy: 0 };
      best.n++; best.sx += x; best.sy += y;
    }
  }
  return best && { x: best.sx / best.n, y: best.sy / best.n };
}"""


def start(page, base: str, game: str, render: str) -> None:
    if game == "classic":
        page.goto(f"{base}?render={render}#/")
        guest = page.get_by_test_id("guest-signin")
        link = page.get_by_test_id("hotseat-link")
        guest.or_(link).first.wait_for(timeout=30000)
        if guest.is_visible():
            guest.click()
        link.click()
        page.get_by_test_id("board-option-the-gauntlet").click()
    else:
        page.goto(f"{base}?render={render}#/hex")
        page.get_by_test_id("hex-course-millpond").click()
        page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=30000)
    page.wait_for_timeout(3500 if render == "3d" else 800)
    if game == "hex" and render == "3d":
        # The opening flyover (#8436) moves every hex under the pointer; wait it out.
        page.wait_for_function("window.__hexBoard3d && window.__hexBoard3d.settled()", timeout=60000)


def pusher_point(page, game: str, render: str):
    """Viewport point over a pusher cell, and that cell."""
    if game == "classic":
        cell = {"x": 5, "y": 5}  # The Gauntlet: pusher at (5,5), registers 1,3,5
        if render == "dom":
            return page.evaluate(
                """(c) => { const b = document.querySelector('[data-testid=board]');
                const r = b.getBoundingClientRect(); const w = b.clientWidth / 12, h = b.clientHeight / 12;
                return { x: r.left + b.clientLeft + (c.x + 0.5) * w, y: r.top + b.clientTop + (c.y + 0.5) * h }; }""",
                cell,
            ), cell
        hook = "__board3d"
    else:
        g = page.locator("[data-phase=pusher]").first if render == "dom" else None
        if render == "dom":
            g.scroll_into_view_if_needed()
            box = g.bounding_box()
            return {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}, None
        cell = None
        hook = "__hexBoard3d"
    if cell is None:
        cell = page.evaluate("() => window.__g3bPusher")
    pt = page.evaluate(SCAN, [hook, cell])
    return pt, cell


def fill_and_submit(page, game: str) -> None:
    hand = page.get_by_test_id("hand")
    hand.wait_for(timeout=60000)
    if game == "hex":
        page.get_by_test_id("fill-rest").click()
    else:
        for reg in range(1, 6):
            hand.locator("button.hand-card:not([disabled])").first.click()
            page.get_by_test_id(f"register-{reg}").click()
    page.get_by_test_id("submit-program").click()


def armed_shots(browser, base: str, out: str, game: str, failures: list) -> None:
    """Play one hot-seat turn, pause the replay, step until a piece is armed; shoot 2D then 3D."""
    steps = None
    for render in ("dom", "3d"):
        ctx = browser.new_context(viewport={"width": 1280, "height": 900})
        page = ctx.new_page()
        start(page, base, game, render)
        fill_and_submit(page, game)
        page.get_by_test_id("handoff-ready").click()
        fill_and_submit(page, game)
        pause = page.locator("button[title=pause]")
        pause.wait_for(timeout=30000)
        pause.click()
        page.locator("button[title=play]").wait_for(timeout=5000)
        back = page.locator('button[title="step back"]')
        for _ in range(200):
            if back.is_disabled():
                break
            back.click()
        fwd = page.locator('button[title="step forward"]')
        if render == "dom":
            for n in range(1, 120):
                fwd.click()
                page.wait_for_timeout(60)
                if page.locator(".phase-armed").count():
                    steps = n
                    break
            if steps is None:
                failures.append(f"{game}-armed: no piece armed within 120 steps")
                ctx.close()
                return
        else:
            for _ in range(steps or 0):
                fwd.click()
                page.wait_for_timeout(60)
            page.wait_for_timeout(2500)
        caption = page.get_by_test_id("replay-caption").inner_text() if page.get_by_test_id("replay-caption").count() else ""
        print(f"{game}-{render}-armed after {steps} steps: {caption!r}", flush=True)
        page.screenshot(path=os.path.join(out, f"g3b-{game}-{render}-armed.png"))
        ctx.close()


def read_tip(page) -> str:
    tip = page.get_by_test_id("board-tooltip")
    try:
        tip.wait_for(timeout=2500)
    except Exception:
        return ""
    return tip.inner_text()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5231/")
    ap.add_argument("--out", default="screengrab/glowup")
    ap.add_argument("--armed", action="store_true", help="replay shots of an armed piece instead of tooltips")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    failures: list = []
    errors: list = []
    with sync_playwright() as pw:
        browser = launch(pw)
        for game in (("classic", "hex") if args.armed else ()):
            armed_shots(browser, args.base, args.out, game, failures)
        for game in (() if args.armed else ("classic", "hex")):
            hex_cell = None
            for render, touch in (("dom", False), ("3d", False), ("3d", True)):
                label = f"{game}-{render}-{'tap' if touch else 'hover'}"
                ctx = browser.new_context(
                    viewport={"width": 420, "height": 900} if touch else {"width": 1280, "height": 900},
                    has_touch=touch,
                    is_mobile=touch,
                )
                page = ctx.new_page()
                page.on("pageerror", lambda e, n=label: errors.append(f"{n}: {e}"))
                start(page, args.base, game, render)
                if game == "hex" and render == "dom":
                    g = page.locator("[data-phase=pusher]").first
                    hex_cell = {"q": int(g.get_attribute("data-q")), "r": int(g.get_attribute("data-r"))}
                if game == "hex" and render == "3d":
                    page.evaluate("(c) => { window.__g3bPusher = c; }", hex_cell)
                pt, _ = pusher_point(page, game, render)
                if not pt:
                    failures.append(f"{label}: pusher cell not found on screen")
                    ctx.close()
                    continue
                if touch:
                    page.touchscreen.tap(pt["x"], pt["y"])
                else:
                    page.mouse.move(pt["x"] - 3, pt["y"] - 3)
                    page.mouse.move(pt["x"], pt["y"])
                text = read_tip(page)
                print(f"{label}: {text!r}", flush=True)
                if "Pusher" not in text or "register" not in text:
                    failures.append(f"{label}: tooltip {text!r}")
                page.screenshot(path=os.path.join(args.out, f"g3b-{label}.png"))
                ctx.close()
        browser.close()
    for e in errors:
        print("PAGE ERROR:", e)
    for f in failures:
        print("FAIL:", f)
    return 1 if failures or errors else 0


if __name__ == "__main__":
    sys.exit(main())
