"""Headless shots of a virtual robot (#8405): classic (3D and DOM) and hex (3D and SVG).

    <venv python with playwright> scripts/e2e/virtual_shots.py --base http://localhost:5173/

Starts a pass & play game, then rewrites the saved hot-seat game so seat 2
stands on seat 1's square, virtual, and reloads to the programming screen.
HEADLESS ONLY - never opens a window. Shots land in screengrab/virtual/.
"""
import argparse
import os

from playwright.sync_api import sync_playwright

OUT = os.path.join("screengrab", "virtual")

# Put seat 2 on seat 1's square, virtual, in the saved hot-seat game.
STACK_JS = """([key, list]) => {
  const saved = JSON.parse(localStorage.getItem(key));
  const units = saved.game[list];
  units[1].pos = { ...units[0].pos };
  units[1].virtual = true;
  localStorage.setItem(key, JSON.stringify(saved));
}"""


def to_programming(page) -> None:
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=30000)
    page.wait_for_timeout(4000)


def classic(page, base: str, render: str) -> None:
    page.goto(f"{base}?render={render}#/")
    guest = page.get_by_test_id("guest-signin")
    link = page.get_by_test_id("hotseat-link")
    guest.or_(link).first.wait_for(timeout=30000)
    if guest.is_visible():
        guest.click()
    link.click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").wait_for(timeout=30000)
    page.evaluate(STACK_JS, ["dd-hotseat", "robots"])
    page.reload()
    to_programming(page)


def hexgame(page, base: str, render: str) -> None:
    page.goto(f"{base}?render={render}#/hex")
    page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").wait_for(timeout=30000)
    page.evaluate(STACK_JS, ["hh-hotseat", "racers"])
    page.reload()
    to_programming(page)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5173/")
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio", "--use-angle=swiftshader"])
        for name, fn, render in [
            ("classic-3d", classic, "3d"),
            ("classic-dom", classic, "dom"),
            ("hex-3d", hexgame, "3d"),
            ("hex-svg", hexgame, "dom"),
        ]:
            ctx = browser.new_context(viewport={"width": 1280, "height": 900})
            page = ctx.new_page()
            try:
                fn(page, a.base, render)
                path = os.path.join(OUT, f"{name}.png")
                page.screenshot(path=path)
                print("shot", path)
            except Exception as e:  # report and keep going
                print("FAILED", name, repr(e)[:300])
            ctx.close()
        browser.close()


if __name__ == "__main__":
    main()
