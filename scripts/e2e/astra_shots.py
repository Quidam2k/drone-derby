"""Headless review shots for the Astra seat robots (#8197).

    <venv python with playwright> scripts/e2e/astra_shots.py --base URL [--only a,b]

Scenes (screengrab/astra-wiring/<scene>-w<width>.png):
  landing   - the front door's robot lineup (HeroLineup)
  six3d     - a six-seat pass & play game, first programming screen, 3D board
  sixdom    - the same on the flat board (?render=dom): the sprites
  replay    - all six programmed, the replay caught mid-move (several frames)
  gameover  - seat 5 (Zephyr) wins: the game-over portrait
HEADLESS ONLY - never opens a window. Page errors fail the run.
"""
import argparse
import os
import sys

from playwright.sync_api import sync_playwright

PHONE = (420, 900)
DESK = (1280, 900)


def to_setup(page, base: str, render: str) -> None:
    page.goto(f"{base}?render={render}#/")
    guest = page.get_by_test_id("guest-signin")
    link = page.get_by_test_id("hotseat-link")
    guest.or_(link).first.wait_for(timeout=30000)
    if guest.is_visible():
        guest.click()
    link.click()
    page.get_by_test_id("start-game").wait_for(timeout=30000)


def six_seats(page, base: str, render: str) -> None:
    """Pass & play with six racers, on the first programming screen."""
    to_setup(page, base, render)
    for _ in range(4):
        page.locator("button.add-player").click()
    # The default board seats four; take the first board that seats six.
    for option in page.locator("[data-testid^=board-option-]").all():
        option.click()
        if page.get_by_test_id("start-game").is_enabled():
            break
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=30000)
    page.wait_for_timeout(4000)


def program_and_submit(page) -> None:
    """Fill registers 1-5 from the hand and submit."""
    for _ in range(5):
        card = page.locator("[data-testid=hand] button:not([disabled])").first
        card.click()
        card.click()
    page.get_by_test_id("submit-program").click()


def landing(page, base: str, shoot) -> None:
    page.goto(f"{base}#/")
    page.wait_for_timeout(2500)
    shoot("landing")


def six3d(page, base: str, shoot) -> None:
    six_seats(page, base, "3d")
    shoot("six3d")


def sixdom(page, base: str, shoot) -> None:
    six_seats(page, base, "dom")
    shoot("sixdom")


def replay(page, base: str, shoot) -> None:
    six_seats(page, base, "3d")
    program_and_submit(page)
    for _ in range(5):
        page.get_by_test_id("handoff-ready").click()
        page.get_by_test_id("hand").wait_for(timeout=30000)
        program_and_submit(page)
    page.get_by_test_id("replay-caption").wait_for(timeout=30000)
    for i, wait in enumerate((900, 700, 700, 700)):
        page.wait_for_timeout(wait)
        shoot(f"replay-{i}")


def gameover(page, base: str, shoot) -> None:
    six_seats(page, base, "3d")
    page.evaluate(
        """() => {
          const s = JSON.parse(localStorage.getItem('dd-hotseat'));
          s.game.winner = s.game.robots[5].player;
          s.screen = 'gameover';
          localStorage.setItem('dd-hotseat', JSON.stringify(s));
        }"""
    )
    page.reload()
    page.get_by_test_id("gameover-stats").wait_for(timeout=30000)
    page.wait_for_timeout(1500)
    shoot("gameover")


SCENES = {"landing": landing, "six3d": six3d, "sixdom": sixdom, "replay": replay, "gameover": gameover}
SIZES = {"landing": [DESK, PHONE], "six3d": [DESK, PHONE], "sixdom": [DESK, PHONE],
         "replay": [DESK], "gameover": [DESK]}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5199/")
    ap.add_argument("--out", default="screengrab/astra-wiring")
    ap.add_argument("--only", default=",".join(SCENES))
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    errors: list = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            headless=True, args=["--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
        )
        for name in args.only.split(","):
            for w, h in SIZES[name]:
                ctx = browser.new_context(viewport={"width": w, "height": h})
                page = ctx.new_page()
                page.on("pageerror", lambda e, n=name: errors.append(f"{n}: {e}"))
                page.on("console", lambda m, n=name: errors.append(f"{n} console: {m.text}")
                        if m.type == "error" else None)

                def shoot(tag, page=page, w=w):
                    path = os.path.join(args.out, f"{tag}-w{w}.png")
                    page.screenshot(path=path)
                    print(path)

                SCENES[name](page, args.base, shoot)
                ctx.close()
        browser.close()
    for e in errors:
        print("ERROR", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
