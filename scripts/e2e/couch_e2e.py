"""Headless couch-mode e2e: one TV + N phones play a few turns.

Run against a dev server wired to the DEV Convex deployment (never prod):
    npx convex dev --once ; npm run dev
    <venv python with playwright> scripts/e2e/couch_e2e.py [--base URL] [--players 4] [--turns 2]

HEADLESS ONLY - never opens a window. Screenshots land in screengrab/couch/.
Exits non-zero on the first failed step.
"""
import argparse
import os
import sys
import time

from playwright.sync_api import sync_playwright, expect

PHONE = {"width": 390, "height": 844}
TV_SIZES = {"1080p": {"width": 1920, "height": 1080}, "4k": {"width": 3840, "height": 2160}}


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def guest(page) -> None:
    btn = page.get_by_test_id("guest-signin")
    try:
        btn.wait_for(timeout=8000)
        btn.click()
    except Exception:
        pass  # already signed in


def program_and_submit(page, name: str) -> None:
    hand = page.get_by_test_id("hand")
    hand.wait_for(timeout=60000)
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
    ap.add_argument("--players", type=int, default=4)
    ap.add_argument("--turns", type=int, default=2)
    ap.add_argument("--board", default="", help="built-in board key, e.g. hot-zone (default: lobby default)")
    ap.add_argument("--out", default="screengrab/couch")
    ap.add_argument("--tvs", default="1080p,4k", help="comma list of TV sizes to open")
    ap.add_argument("--replay-timeout", type=int, default=480, help="seconds; headless WebGL is slow")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    base = args.base.rstrip("/") + "/"

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        errors: list[str] = []

        def new_page(viewport, label):
            ctx = browser.new_context(viewport=viewport)
            page = ctx.new_page()
            page.on("pageerror", lambda e, l=label: errors.append(f"{l}: {e}"))
            return page

        phones = [new_page(PHONE, f"phone{i}") for i in range(args.players)]
        host = phones[0]
        host.goto(base + "#/")
        guest(host)
        host.get_by_test_id("lobby-name").fill("Ann")
        if args.board:
            host.locator(f"[data-value='builtin:{args.board}'], [data-board='{args.board}']").first.click()
        host.get_by_test_id("create-game").click()
        code = host.get_by_test_id("invite-code").inner_text(timeout=20000).strip()
        log(f"game created, code {code}")

        tvs = {k: new_page(TV_SIZES[k], f"tv-{k}") for k in args.tvs.split(",")}
        for k, tv in tvs.items():
            tv.goto(base + f"#/tv/{code}")
            expect(tv.get_by_test_id("tv-qr")).to_be_visible(timeout=20000)

        names = ["Ann", "Bo", "Cy", "Di", "Ed", "Fay"]
        for i, ph in enumerate(phones[1:], start=1):
            ph.goto(base + f"#/join/{code}/couch")  # what the TV's QR encodes
            guest(ph)
            ph.get_by_test_id("join-name").fill(names[i])
            ph.get_by_test_id("join-game").click()
            log(f"{names[i]} joined")

        # Phones that came in through the couch link are controllers for this
        # game already; the host ticks it. Neither touches the all-games setting.
        for i, ph in enumerate(phones):
            box = ph.get_by_test_id("controller-mode")
            if i == 0:
                box.check()
            else:
                expect(box).to_be_checked(timeout=20000)
            view = ph.evaluate("localStorage.getItem('dd-view')")
            if view and '"controllerMode":true' in view:
                errors.append(f"{names[i]}: global controllerMode was switched on")
        for k, tv in tvs.items():
            expect(tv.locator(".setup-players .setup-row:not(.open-seat)")).to_have_count(
                args.players, timeout=20000
            )
            tv.screenshot(path=f"{args.out}/tv-lobby-{k}.png")

        expect(host.get_by_test_id("start-online-game")).to_be_enabled(timeout=20000)
        host.get_by_test_id("start-online-game").click()
        log("game started")

        for turn in range(1, args.turns + 1):
            time.sleep(1)
            for k, tv in tvs.items():
                expect(tv.locator(".tv-header h2")).to_have_text(f"Turn {turn}", timeout=60000)
                tv.screenshot(path=f"{args.out}/tv-turn{turn}-programming-{k}.png")
            phones[0].screenshot(path=f"{args.out}/phone-turn{turn}.png")
            for i, ph in enumerate(phones):
                program_and_submit(ph, names[i])
            # TV replays the turn, then returns to the status board.
            time.sleep(25)  # past "Loading turn N…" into the replay
            for k, tv in tvs.items():
                tv.screenshot(path=f"{args.out}/tv-turn{turn}-replay-{k}.png")
            # The replay ends and the TV returns to the board on the next turn.
            for k, tv in tvs.items():
                expect(tv.locator(".tv-header h2")).to_have_text(f"Turn {turn + 1}", timeout=args.replay_timeout * 1000)
            log(f"turn {turn} played on TV")

        if errors:
            log("PAGE ERRORS:\n  " + "\n  ".join(errors))
            return 1
        log("PASS")
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
