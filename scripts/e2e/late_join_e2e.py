"""Headless late-join e2e (#8400): a game started too early still takes players until turn 1 plays.

Run against a dev server wired to the DEV Convex deployment (never prod):
    npx convex dev --once ; npm run dev
    <venv python with playwright> scripts/e2e/late_join_e2e.py [--base URL] [--game hex]

Flow: Ann hosts, Bo joins, Ann starts and SUBMITS turn 1. Cy then opens the
join link: it says the game has started but can still be joined; Cy joins.
Ann's sent program is gone (cards were dealt again) and her phone says so;
everyone programs, turn 1 plays, and a fourth phone is then refused.
All phones join through the couch link (controllers), so nobody waits out a
headless replay.

HEADLESS ONLY - never opens a window. Screenshots land in screengrab/late-join/.
"""
import argparse
import os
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
    ap.add_argument("--out", default="screengrab/late-join")
    ap.add_argument("--hard", action="store_true", help="hard mode (#8402): no ghost preview on any phone")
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

        ann, bo, cy, di = (new_page(n) for n in ("ann", "bo", "cy", "di"))
        ann.goto(base + "#/")
        guest(ann)
        if hex_game:
            ann.get_by_test_id("game-kind-hex").click()
        ann.get_by_test_id("lobby-name").fill("Ann")
        if args.hard:
            ann.get_by_test_id("hard-mode").check()
        ann.get_by_test_id("create-game").click()
        code = ann.get_by_test_id("invite-code").inner_text(timeout=20000).strip()
        ann.get_by_test_id("controller-mode").check()
        log(f"game created, code {code}")

        def join(page, name):
            page.goto(base + f"#/join/{code}/couch")
            guest(page)
            page.get_by_test_id("join-name").fill(name)
            page.get_by_test_id("join-game").click()
            log(f"{name} joined")

        join(bo, "Bo")
        if args.hard:
            expect(bo.get_by_test_id("hard-mode-note")).to_be_visible(timeout=20000)
            expect(ann.get_by_test_id("hard-mode")).to_be_checked(timeout=20000)
        expect(ann.get_by_test_id("start-online-game")).to_be_enabled(timeout=20000)
        ann.get_by_test_id("start-online-game").click()
        log("game started with 2")
        submit(ann, "Ann", hex_game)
        expect(ann.get_by_test_id("hand")).to_have_count(0, timeout=20000)  # waiting view

        cy.goto(base + f"#/join/{code}/couch")
        guest(cy)
        expect(cy.get_by_test_id("late-join-note")).to_be_visible(timeout=20000)
        cy.screenshot(path=f"{args.out}/cy-join-started-game.png")
        cy.get_by_test_id("join-name").fill("Cy")
        cy.get_by_test_id("join-game").click()
        log("Cy joined the started game")

        # Ann's program was dropped with the old deal: she is back to her cards.
        expect(ann.get_by_test_id("late-join-notice")).to_contain_text("Cy joined late", timeout=20000)
        expect(ann.get_by_test_id("hand")).to_be_visible(timeout=20000)
        ann.screenshot(path=f"{args.out}/ann-redealt.png")
        expect(cy.get_by_test_id("hand")).to_be_visible(timeout=60000)

        if args.hard or not hex_game:
            # A card in register 1: ghosts show normally, none in hard mode.
            bo.get_by_test_id("hand").wait_for(timeout=60000)
            if not hex_game:
                bo.locator("[data-testid=hand] button.hand-card").first.click()
                bo.get_by_test_id("register-1").click()
            else:
                bo.get_by_test_id("fill-rest").click()
            bo.wait_for_timeout(1500)
            ghost = bo.get_by_test_id("ghost-caption").count()
            hard = bo.get_by_test_id("hard-mode-caption").count()
            if args.hard and (ghost or not hard):
                errors.append(f"hard mode: ghost caption {ghost}, hard-mode caption {hard}")
            if not args.hard and not ghost:
                errors.append("normal mode: no ghost caption after placing a card")
            bo.screenshot(path=f"{args.out}/bo-programming{'-hard' if args.hard else ''}.png")
            if not hex_game:
                bo.get_by_test_id("register-1").click()  # take it back; submit() refills
            log(f"ghost preview {'absent (hard mode)' if args.hard else 'present'}")
        for page, name in ((ann, "Ann"), (bo, "Bo"), (cy, "Cy")):
            submit(page, name, hex_game)
        # Turn 1 plays; turn 2's cards arrive and the notice is gone.
        expect(cy.get_by_test_id("late-join-notice")).to_have_count(0, timeout=60000)
        expect(cy.get_by_test_id("hand")).to_be_visible(timeout=60000)
        log("turn 1 played with three")

        di.goto(base + f"#/join/{code}")
        guest(di)
        expect(di.get_by_text("past its first turn")).to_be_visible(timeout=20000)
        di.screenshot(path=f"{args.out}/di-refused.png")
        log("a fourth joiner is refused after turn 1")

        browser.close()
        if errors:
            for e in errors:
                log("FAIL " + e)
            return 1
        log("PASS")
        return 0


if __name__ == "__main__":
    sys.exit(main())
