"""Headless shots of Hedgerow Hustle for the show-friends pass (#8436).

    <venv python with playwright> scripts/e2e/hedgerow_shots.py --base URL --tag before --shot board --course millpond [--size 1920x1080]

One shot per process so several can run side by side. HEADLESS ONLY.
Shots land in screengrab/hedgerow/<tag>-<shot>-<course>-w<width>.png.
"""
import argparse
import os
import sys

from playwright.sync_api import sync_playwright


QUALITY = "high"


def setup(page, base, course):
    page.goto(f"{base}?render=3d&quality={QUALITY}#/hex")
    page.get_by_test_id(f"hex-course-{course}").wait_for(timeout=60000)
    page.get_by_test_id(f"hex-course-{course}").click()


def board(page, base, course):
    setup(page, base, course)
    page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=60000)
    page.wait_for_timeout(6000)


def replay(page, base, course):
    board(page, base, course)
    for last in (False, True):
        page.get_by_test_id("fill-rest").click()
        page.get_by_test_id("submit-program").click()
        if not last:
            page.get_by_test_id("handoff-ready").click()
            page.get_by_test_id("hand").wait_for(timeout=60000)
    page.get_by_test_id("replay-caption").wait_for(timeout=60000)
    page.wait_for_timeout(6000)


SHOTS = {"setup": setup, "board": board, "replay": replay}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5241/")
    ap.add_argument("--tag", default="before")
    ap.add_argument("--shot", choices=SHOTS, default="board")
    ap.add_argument("--course", default="first-meadow")
    ap.add_argument("--size", default="1280x900")
    ap.add_argument("--full", action="store_true")
    ap.add_argument("--quality", default="high")
    a = ap.parse_args()
    global QUALITY
    QUALITY = a.quality
    w, h = map(int, a.size.split("x"))
    os.makedirs("screengrab/hedgerow", exist_ok=True)
    errors = []
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, args=["--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page = b.new_context(viewport={"width": w, "height": h}).new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        SHOTS[a.shot](page, a.base, a.course)
        path = f"screengrab/hedgerow/{a.tag}-{a.shot}-{a.course}-w{w}.png"
        page.screenshot(path=path, full_page=a.full)
        print(path, page.evaluate("window.__hexBoard3d ? JSON.stringify(window.__hexBoard3d.stats()) : ''"))
        b.close()
    for e in errors:
        print("PAGE ERROR:", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
