"""Headless shots of a belt bump (#8413): classic (3D and DOM) and hex (3D and SVG).

    <venv python with playwright> scripts/e2e/belt_bump_shots.py --base http://localhost:5173/

Starts a pass & play game, then rewrites the saved hot-seat game so the first
two pieces sit on belts carrying them into the same square, and their hands
hold only turning cards (so nobody drives off first). Plays one turn and
shoots the replay while the caption says they bounced back.
HEADLESS ONLY - never opens a window. Shots land in screengrab/belt_bump/.
Exits non-zero if a replay never shows the bump.
"""
import argparse
import os
import sys
import time

from playwright.sync_api import sync_playwright

OUT = os.path.join("screengrab", "belt_bump")

CLASSIC_JS = """() => {
  const saved = JSON.parse(localStorage.getItem('dd-hotseat'));
  const g = saved.game;
  const y = 2;
  const put = (x, tile) => { g.board.tiles[y][x] = tile; };
  put(2, { kind: 'conveyor', dir: 'E', express: false });
  put(3, { kind: 'floor' });
  put(4, { kind: 'conveyor', dir: 'W', express: false });
  g.board.walls = (g.board.walls || []).filter((w) => w.y !== y || w.x < 1 || w.x > 5);
  g.robots[0].pos = { x: 2, y }; g.robots[0].facing = 'N';
  g.robots[1].pos = { x: 4, y }; g.robots[1].facing = 'N';
  for (const hand of Object.values(g.hands)) for (const c of hand) c.type = 'turnLeft';
  localStorage.setItem('dd-hotseat', JSON.stringify(saved));
}"""

HEX_JS = """() => {
  const saved = JSON.parse(localStorage.getItem('hh-hotseat'));
  const g = saved.game;
  const p = g.racers[0].pos;
  const at = (dq) => `${p.q + dq},${p.r}`;
  g.board.cells[at(0)] = { kind: 'conveyor', dir: 2, express: false };
  g.board.cells[at(1)] = { kind: 'floor' };
  g.board.cells[at(2)] = { kind: 'conveyor', dir: 5, express: false };
  g.board.walls = [];
  g.racers[1].pos = { q: p.q + 2, r: p.r };
  for (const hand of Object.values(g.hands)) for (const c of hand) c.type = 'softLeft';
  localStorage.setItem('hh-hotseat', JSON.stringify(saved));
}"""


def classic_program(page) -> None:
    for _ in range(5):
        card = page.locator("[data-testid=hand] button:not([disabled])").first
        card.click()
        card.click()
    page.get_by_test_id("submit-program").click()


def hex_program(page) -> None:
    page.get_by_test_id("fill-rest").click()
    page.get_by_test_id("submit-program").click()


def play(page, base: str, render: str, game: str) -> None:
    if game == "classic":
        page.goto(f"{base}?render={render}#/")
        guest = page.get_by_test_id("guest-signin")
        link = page.get_by_test_id("hotseat-link")
        guest.or_(link).first.wait_for(timeout=30000)
        if guest.is_visible():
            guest.click()
        link.click()
    else:
        page.goto(f"{base}?render={render}#/hex")
        page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").wait_for(timeout=30000)
    page.evaluate(CLASSIC_JS if game == "classic" else HEX_JS)
    page.reload()
    program = classic_program if game == "classic" else hex_program
    for _ in range(2):
        page.get_by_test_id("handoff-ready").click()
        page.get_by_test_id("hand").wait_for(timeout=30000)
        program(page)


def shoot_bump(page, name: str) -> bool:
    caption = page.get_by_test_id("replay-caption")
    caption.wait_for(timeout=60000)
    deadline = time.time() + 120
    while time.time() < deadline:
        if "bounce" in (caption.inner_text() or ""):
            for k, wait in enumerate([0, 180, 220, 400]):
                page.wait_for_timeout(wait)
                path = os.path.join(OUT, f"{name}-{k}.png")
                page.screenshot(path=path)
                print("shot", path)
            print(name, "caption:", caption.inner_text())
            return True
        page.wait_for_timeout(60)
    print("FAILED", name, "no bump caption; last:", caption.inner_text())
    return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5173/")
    ap.add_argument("--only", default="", help="comma list of runs, e.g. classic-dom")
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    runs = [
        ("classic-dom", "dom", "classic"),
        ("classic-3d", "3d", "classic"),
        ("hex-svg", "dom", "hex"),
        ("hex-3d", "3d", "hex"),
    ]
    if a.only:
        runs = [r for r in runs if r[0] in a.only.split(",")]
    ok = True
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-angle=swiftshader"])
        for name, render, game in runs:
            ctx = browser.new_context(viewport={"width": 1280, "height": 900})
            page = ctx.new_page()
            try:
                play(page, a.base, render, game)
                ok = shoot_bump(page, name) and ok
            except Exception as e:  # report and keep going
                print("FAILED", name, repr(e)[:300])
                ok = False
            ctx.close()
        browser.close()
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
