"""Headless rejoin e2e (#8401): a dropped player takes their seat back on another device.

Run against a dev server wired to the DEV Convex deployment (never prod):
    npx convex dev --once ; npm run dev
    <venv python with playwright> scripts/e2e/rejoin_e2e.py [--base URL] [--game hex]

Flow: Ann hosts, Bo joins, the game starts, Ann submits turn 1. Bo "drops":
a fresh browser (a new anonymous user) opens the join link, sees "Rejoin as",
taps Bo and gets Bo's seat with Bo's cards. Ann's sent program is untouched.
The old Bo device is told its seat moved and takes it back; then Bo submits
there and turn 1 plays.

HEADLESS ONLY - never opens a window. Screenshots land in screengrab/rejoin/.
"""
import argparse
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright, expect

PHONE = {"width": 390, "height": 844}


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def guest(page) -> None:
    btn = page.get_by_test_id("guest-signin")
    try:
        btn.wait_for(timeout=8000)
        btn.click()
    except Exception:
        pass


def submit(page, name: str, hex_game: bool) -> None:
    page.wait_for_selector("[data-testid=hand]", timeout=60000)
    if hex_game:
        fill = page.get_by_test_id("fill-rest")
        if fill.is_enabled():
            fill.click()
    else:
        hand = page.get_by_test_id("hand")
        for reg in range(1, 6):
            slot = page.get_by_test_id(f"register-{reg}")
            if "locked" in (slot.get_attribute("class") or ""):
                continue
            hand.locator("button.hand-card:not([disabled])").first.click()
            slot.click()
    page.get_by_test_id("submit-program").click()
    log(f"{name} submitted")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5173/")
    ap.add_argument("--game", choices=["classic", "hex"], default="classic")
    ap.add_argument("--out", default="screengrab/rejoin")
    args = ap.parse_args()
    hex_game = args.game == "hex"
    os.makedirs(args.out, exist_ok=True)
    base = args.base.rstrip("/") + "/"

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        errors: list[str] = []

        def new_page(label):
            page = browser.new_context(viewport=PHONE).new_page()
            page.on("pageerror", lambda e, l=label: errors.append(f"{l}: {e}"))
            return page

        ann, bo, bo2 = new_page("ann"), new_page("bo"), new_page("bo-new-device")
        ann.goto(base + "#/")
        guest(ann)
        if hex_game:
            ann.get_by_test_id("game-kind-hex").click()
        ann.get_by_test_id("lobby-name").fill("Ann")
        ann.get_by_test_id("create-game").click()
        code = ann.get_by_test_id("invite-code").inner_text(timeout=20000).strip()
        ann.get_by_test_id("controller-mode").check()
        bo.goto(base + f"#/join/{code}/couch")
        guest(bo)
        bo.get_by_test_id("join-name").fill("Bo")
        bo.get_by_test_id("join-game").click()
        expect(ann.get_by_test_id("start-online-game")).to_be_enabled(timeout=20000)
        ann.get_by_test_id("start-online-game").click()
        log(f"game {code} started")
        submit(ann, "Ann", hex_game)
        expect(bo.get_by_test_id("hand")).to_be_visible(timeout=60000)

        # Bo's phone "dies": a new device opens the join link.
        bo2.goto(base + f"#/join/{code}/couch")
        guest(bo2)
        expect(bo2.get_by_test_id("rejoin-box")).to_be_visible(timeout=20000)
        bo2.screenshot(path=f"{args.out}/new-device-rejoin-as.png")
        bo2.get_by_test_id("rejoin-seat-1").click()
        expect(bo2.get_by_test_id("hand")).to_be_visible(timeout=60000)
        log("Bo took the seat on a new device")

        # Ann's program survived the swap: she is still waiting, not re-programming.
        if ann.get_by_test_id("submit-program").count():
            errors.append("Ann's submitted program was lost when Bo's seat moved")

        expect(bo.get_by_test_id("seat-moved")).to_be_visible(timeout=20000)
        bo.screenshot(path=f"{args.out}/old-device-seat-moved.png")
        bo.get_by_test_id("seat-take-back").click()
        expect(bo.get_by_test_id("hand")).to_be_visible(timeout=60000)
        expect(bo2.get_by_test_id("seat-moved")).to_be_visible(timeout=20000)
        log("the old device took it back")

        submit(bo, "Bo", hex_game)
        # Turn 1 plays: both phones get turn 2's cards.
        if not hex_game:
            for page in (ann, bo):
                expect(page.get_by_text(re.compile(r"— turn 2"))).to_be_visible(timeout=60000)
        expect(bo.get_by_test_id("hand")).to_be_visible(timeout=60000)
        expect(ann.get_by_test_id("hand")).to_be_visible(timeout=60000)
        log("turn 1 played")

        browser.close()
        if errors:
            for e in errors:
                log("FAIL " + e)
            return 1
        log("PASS")
        return 0


if __name__ == "__main__":
    sys.exit(main())
