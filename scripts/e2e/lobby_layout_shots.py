"""Headless screenshots of the online lobby ("New online game") at three widths.

    <venv python with playwright> scripts/e2e/lobby_layout_shots.py --base URL --tag before|after

Signs in as a guest, waits for the lobby, then takes a full-page shot at
1920, 1366 and 420 px wide, and prints each page's height in screens so
"fits in 1-2 screens" can be checked as a number, not by eye.
HEADLESS ONLY - never opens a window. Shots land in screengrab/lobby/.
"""
import argparse
import os
import sys

from playwright.sync_api import sync_playwright

WIDTHS = [(1920, 1080), (1366, 768), (420, 900)]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="https://drone-derby.pages.dev/")
    ap.add_argument("--tag", default="before")
    ap.add_argument("--out", default="screengrab/lobby")
    ap.add_argument("--kind", default="classic", choices=["classic", "hex"])
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
        for w, h in WIDTHS:
            ctx = browser.new_context(viewport={"width": w, "height": h})
            page = ctx.new_page()
            page.goto(f"{args.base}?render=dom#/")
            guest = page.get_by_test_id("guest-signin")
            create = page.get_by_test_id("create-game")
            guest.or_(create).first.wait_for(timeout=30000)
            if guest.is_visible():
                guest.click()
            create.wait_for(timeout=30000)
            page.get_by_test_id(f"game-kind-{args.kind}").click()
            page.wait_for_timeout(800)
            total = page.evaluate("document.documentElement.scrollHeight")
            path = os.path.join(args.out, f"{args.tag}-{args.kind}-{w}.png")
            page.screenshot(path=path, full_page=True)
            print(f"{w}x{h}: page {total}px = {total / h:.1f} screens -> {path}")
            ctx.close()
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
