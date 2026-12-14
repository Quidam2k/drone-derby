"""Headless before/after shots for the glow-up (#7555): landing, classic and hex boards.

    <venv python with playwright> scripts/e2e/glowup_shots.py --base URL --tag before|after [--only landing,classic,hex]

Classic: guest sign-in -> pass & play -> start -> first programming screen.
Hex: #/hex -> start with the default course -> first programming screen.
Each at 1280x900 and 420x900, 3D renderer. HEADLESS ONLY - never opens a window.
Shots land in screengrab/glowup/<tag>-*.png.
"""
import argparse
import os
import sys

from playwright.sync_api import sync_playwright

SIZES = [(1280, 900), (420, 900)]


def landing(page, base: str) -> None:
    page.goto(f"{base}#/")
    page.wait_for_timeout(1500)


def classic(page, base: str) -> None:
    page.goto(f"{base}?render=3d#/")
    guest = page.get_by_test_id("guest-signin")
    link = page.get_by_test_id("hotseat-link")
    guest.or_(link).first.wait_for(timeout=30000)
    if guest.is_visible():
        guest.click()
    link.click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=30000)
    page.wait_for_timeout(4000)


def hexgame(page, base: str) -> None:
    page.goto(f"{base}?render=3d#/hex")
    page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=30000)
    page.wait_for_timeout(4000)


def lobby(page, base: str) -> None:
    page.goto(f"{base}#/")
    guest = page.get_by_test_id("guest-signin")
    link = page.get_by_test_id("hotseat-link")
    guest.or_(link).first.wait_for(timeout=30000)
    if guest.is_visible():
        guest.click()
    link.wait_for(timeout=30000)
    page.wait_for_timeout(1500)


def _classic_program(page) -> None:
    """Tap the first hand card twice, five times: fills registers 1-5."""
    for _ in range(5):
        card = page.locator("[data-testid=hand] button:not([disabled])").first
        card.click()
        card.click()
    page.get_by_test_id("submit-program").click()


def classic_replay(page, base: str) -> None:
    classic(page, base)
    _classic_program(page)
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=30000)
    _classic_program(page)
    page.get_by_test_id("replay-caption").wait_for(timeout=30000)
    page.wait_for_timeout(5000)


def hex_replay(page, base: str) -> None:
    hexgame(page, base)
    page.get_by_test_id("fill-rest").click()
    page.get_by_test_id("submit-program").click()
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=30000)
    page.get_by_test_id("fill-rest").click()
    page.get_by_test_id("submit-program").click()
    page.get_by_test_id("replay-caption").wait_for(timeout=30000)
    page.wait_for_timeout(5000)


def classic_gameover(page, base: str) -> None:
    """Rewrite the hot-seat save so seat 0 has won, then reload onto game over."""
    classic(page, base)
    page.evaluate(
        """() => {
          const s = JSON.parse(localStorage.getItem('dd-hotseat'));
          s.game.winner = s.game.robots[0].player;
          s.screen = 'gameover';
          localStorage.setItem('dd-hotseat', JSON.stringify(s));
        }"""
    )
    page.reload()
    page.get_by_test_id("gameover-stats").wait_for(timeout=30000)
    page.wait_for_timeout(1400)


def classic_close(page, base: str) -> None:
    """Round 2 (#7970): the camera locked to my robot, a low close look at the pieces."""
    classic(page, base)
    page.get_by_test_id("follow-robot").click()
    page.wait_for_timeout(2500)


SCENES = {"landing": landing, "lobby": lobby, "classic": classic, "hex": hexgame,
          "classic-replay": classic_replay, "hex-replay": hex_replay, "classic-gameover": classic_gameover,
          "classic-close": classic_close}

# Round 2 (#7970): scenes shot as the board alone (an element crop), and the sizes they use.
# 1920x1080 stands in for the couch TV.
BOARD_ONLY = {"classic-close"}
SCENE_SIZES = {"classic-close": [(1920, 1080), (1280, 900)]}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5199/")
    ap.add_argument("--tag", default="before")
    ap.add_argument("--out", default="screengrab/glowup")
    ap.add_argument("--only", default="landing,classic,hex")
    ap.add_argument("--full", action="store_true", help="full-page shots")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    errors: list = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=["--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for name in args.only.split(","):
            for w, h in SCENE_SIZES.get(name, SIZES):
                ctx = browser.new_context(viewport={"width": w, "height": h})
                page = ctx.new_page()
                page.on("pageerror", lambda e, n=name: errors.append(f"{n}: {e}"))
                SCENES[name](page, args.base)
                path = os.path.join(args.out, f"{args.tag}-{name}-w{w}.png")
                if name in BOARD_ONLY:
                    page.get_by_test_id("board-3d").screenshot(path=path)
                else:
                    page.screenshot(path=path, full_page=args.full)
                print(path, flush=True)
                ctx.close()
        browser.close()
    for e in errors:
        print("PAGE ERROR:", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
