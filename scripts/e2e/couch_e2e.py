"""Headless couch-mode e2e: one TV + N phones play a few turns.

Run against a dev server wired to the DEV Convex deployment (never prod):
    npx convex dev --once ; npm run dev
    <venv python with playwright> scripts/e2e/couch_e2e.py [--base URL] [--players 4] [--turns 2]
    ... --game hex      the same couch flow for Hedgerow Hustle (racer pick on a
                        phone shows on the TV lobby; cards via "Fill the rest")
    ... --seatless-host the host runs the game from a TV-sized screen without a
                        seat (#8387): every phone joins through the couch link,
                        seats start at 0, and the host's screen turns into the
                        TV view once the game starts

HEADLESS ONLY - never opens a window. Screenshots land in screengrab/couch/.
Exits non-zero on the first failed step.
"""
import argparse
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright, expect

from browser import launch

PHONE = {"width": 390, "height": 844}
TV_SIZES = {"540p": {"width": 960, "height": 540}, "720p": {"width": 1280, "height": 720}, "900p": {"width": 1600, "height": 900},
            "1080p": {"width": 1920, "height": 1080}, "4k": {"width": 3840, "height": 2160}}


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def guest(page) -> None:
    btn = page.get_by_test_id("guest-signin")
    try:
        btn.wait_for(timeout=8000)
        btn.click()
    except Exception:
        pass  # already signed in


def hex_program_and_submit(page, name: str) -> None:
    page.wait_for_selector("[data-testid=hand], [data-testid=powered-down-choice]", timeout=60000)
    if page.get_by_test_id("powered-down-choice").count():
        page.get_by_test_id("wake-up").click()
        log(f"{name} got up")
        return
    if page.get_by_test_id("respawn-facing").count():
        page.get_by_test_id("respawn-facing-2").click()
    fill = page.get_by_test_id("fill-rest")
    if fill.is_enabled():  # disabled when every open register is already set
        fill.click()
    page.get_by_test_id("submit-program").click()
    log(f"{name} submitted")


def program_and_submit(page, name: str) -> None:
    hand = page.get_by_test_id("hand")
    hand.wait_for(timeout=60000)
    for reg in range(1, 6):
        slot = page.get_by_test_id(f"register-{reg}")
        if "locked" in (slot.get_attribute("class") or "") or "filled" in (slot.get_attribute("class") or ""):
            continue  # locked by damage, or already holding the card the layout check placed
        hand.locator("button.hand-card:not([disabled])").first.click()
        slot.click()
    page.get_by_test_id("submit-program").click()
    log(f"{name} submitted")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5173/")
    ap.add_argument("--players", type=int, default=4)
    ap.add_argument("--turns", type=int, default=2)
    ap.add_argument("--game", choices=["classic", "hex"], default="classic")
    ap.add_argument("--board", default="", help="built-in board key, e.g. hot-zone, or a hex course, e.g. millpond (default: lobby default)")
    ap.add_argument("--out", default="screengrab/couch")
    ap.add_argument("--tvs", default="1080p,4k", help="comma list of TV sizes to open: 540p, 720p, 900p, 1080p, 4k")
    ap.add_argument("--replay-timeout", type=int, default=480, help="seconds; headless WebGL is slow")
    ap.add_argument("--stop-in-replay", action="store_true", help="stop after the first replay screenshot (#8388 TV layout shots; skips waiting out the slow headless replay)")
    ap.add_argument("--tv-rejoin", action="store_true", help="in turn 1's replay, reload the first TV and open one more: both must play the turn, and the phones keep holding")
    ap.add_argument("--seatless-host", action="store_true", help="host runs the game without a seat (#8387)")
    args = ap.parse_args()
    hex_game = args.game == "hex"
    seatless = args.seatless_host
    if args.out == "screengrab/couch":
        args.out = "screengrab/couch" + ("-hex" if hex_game else "") + ("-seatless" if seatless else "")
    submit = hex_program_and_submit if hex_game else program_and_submit
    os.makedirs(args.out, exist_ok=True)
    base = args.base.rstrip("/") + "/"

    with sync_playwright() as pw:
        browser = launch(pw)
        errors: list[str] = []

        def new_page(viewport, label):
            ctx = browser.new_context(viewport=viewport)
            page = ctx.new_page()
            page.on("pageerror", lambda e, l=label: errors.append(f"{l}: {e}"))
            return page

        phones = [new_page(PHONE, f"phone{i}") for i in range(args.players)]
        # Seatless: the host is its own screen (the TV, say), not phone 0.
        host = new_page(TV_SIZES["1080p"], "host") if seatless else phones[0]
        host.goto(base + "#/")
        guest(host)
        if hex_game:
            host.get_by_test_id("game-kind-hex").click()
            if args.board:
                host.get_by_test_id(f"hex-course-{args.board}").click()
        elif args.board:
            host.get_by_test_id(f"board-option-builtin:{args.board}").click()
        if seatless:
            host.get_by_test_id("host-no-seat").check()
        else:
            host.get_by_test_id("lobby-name").fill("Ann")
        host.get_by_test_id("create-game").click()
        code = host.get_by_test_id("invite-code").inner_text(timeout=20000).strip()
        log(f"game created, code {code}" + (" (host has no seat)" if seatless else ""))
        if seatless:
            # Lobby with no seats taken; the host can still change their mind.
            expect(host.locator(".setup-players .setup-row:not(.open-seat)")).to_have_count(0)
            expect(host.get_by_test_id("take-seat")).to_be_visible()

        tvs = {k: new_page(TV_SIZES[k], f"tv-{k}") for k in args.tvs.split(",")}
        for k, tv in tvs.items():
            tv.goto(base + f"#/tv/{code}")
            expect(tv.get_by_test_id("tv-qr")).to_be_visible(timeout=20000)

        names = ["Ann", "Bo", "Cy", "Di", "Ed", "Fay"]
        joiners = list(enumerate(phones)) if seatless else list(enumerate(phones[1:], start=1))
        for i, ph in joiners:
            # #8389: phones 2-6 join on the DOM board. Seven software-WebGL pages
            # (headless has no GPU) starve the CPU and phone 1's rAF-based waits
            # time out; phone 1 and the TV stay on the real 3D path.
            dom = "?render=dom" if ph is not phones[0] else ""  # #8389
            ph.goto(base + dom + f"#/join/{code}/couch")  # what the TV's QR encodes
            guest(ph)
            ph.get_by_test_id("join-name").fill(names[i])
            ph.get_by_test_id("join-game").click()
            log(f"{names[i]} joined")

        # Phones that came in through the couch link are controllers for this
        # game already; the host ticks it. Neither touches the all-games setting.
        for i, ph in enumerate(phones):
            box = ph.get_by_test_id("controller-mode")
            if i == 0 and not seatless:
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
        if hex_game:
            # One phone ranks the Fox first (#8411); every TV lobby previews the
            # deal beside each seat: the Fox for them, a draw for the rest.
            phones[1].get_by_test_id("racer-pick-fox").click()
            phones[1].screenshot(path=f"{args.out}/phone-racer-pick.png", full_page=True)
            for k, tv in tvs.items():
                expect(tv.get_by_test_id("tv-racer-1")).to_have_text("Fox", timeout=20000)
                expect(tv.get_by_test_id("tv-racer-0")).not_to_have_text(re.compile(r"^$|^Fox$"))
        for k, tv in tvs.items():
            tv.screenshot(path=f"{args.out}/tv-lobby-{k}.png")
            over = tv.evaluate("document.documentElement.scrollHeight - innerHeight")
            if over > 0:
                errors.append(f"TV lobby is {over}px taller than a {k} screen")
        if seatless:
            # Every seat went to a joiner, first come first served from seat 0.
            for i in range(args.players):
                expect(host.get_by_test_id(f"lobby-seat-{i}")).to_contain_text(names[i], timeout=20000)
            if host.get_by_text("(you)").count():
                errors.append("seatless host's lobby marks a seat as (you)")
            host.screenshot(path=f"{args.out}/host-lobby.png")

        expect(host.get_by_test_id("start-online-game")).to_be_enabled(timeout=20000)
        host.get_by_test_id("start-online-game").click()
        log("game started")
        if seatless:
            # From here the host's screen is a TV: same checks as the others.
            tvs["host"] = host

        for turn in range(1, args.turns + 1):
            time.sleep(1)
            for k, tv in tvs.items():
                expect(tv.locator(".tv-header h2")).to_have_text(f"Turn {turn}", timeout=60000)
                tv.screenshot(path=f"{args.out}/tv-turn{turn}-programming-{k}.png")
            phones[0].screenshot(path=f"{args.out}/phone-turn{turn}.png")
            if turn == 1:
                # #8389: a controller phone shows the board AND the cards on one
                # screen (no Program | Board switch), ghosts included once a card is placed.
                ph0 = phones[0]
                ph0.get_by_test_id("hand").wait_for(timeout=60000)
                ph0.locator(".game-layout").wait_for(timeout=10000)
                if ph0.get_by_test_id("couch-view-switch").count():
                    errors.append("controller phone still has the Program | Board switch")
                if not ph0.locator(".compact-board").count():
                    errors.append("controller phone is not in the compact board+cards layout")
                ph0.locator("[data-testid=hand] button.hand-card").first.click()
                ph0.get_by_test_id("register-1").click()
                ph0.wait_for_timeout(2500)
                ph0.evaluate("window.scrollTo(0, 0)")
                ph0.screenshot(path=f"{args.out}/phone-board-and-cards.png")
            for i, ph in enumerate(phones):
                submit(ph, names[i])
            # #8414: until the TV has replayed the turn, no phone shows its
            # result (the new hand, damage, positions): it shows the hold screen.
            # Checked soon after the turn runs, while the TV is surely still on it.
            for i, ph in enumerate(phones):
                try:
                    ph.get_by_test_id("result-hold").wait_for(timeout=15000)
                except Exception:
                    tv0 = next(iter(tvs.values()))
                    if tv0.locator(".tv-header h2").inner_text() == f"Turn {turn + 1}":
                        log(f"{names[i]}: TV already finished turn {turn}; hold not checkable")
                        continue
                    errors.append(f"{names[i]}'s phone is not holding while the TV replays turn {turn}")
                if ph.get_by_test_id("hand").count():
                    errors.append(f"{names[i]}'s phone shows its next hand before the TV replay of turn {turn} ends")
            phones[0].screenshot(path=f"{args.out}/phone-turn{turn}-hold.png")
            # TV replays the turn, then returns to the status board.
            for k, tv in tvs.items():
                # Straight away: on the GPU a short turn is over in under 25 s.
                tv.locator(".replay-screen").wait_for(timeout=240000)
                tv.wait_for_timeout(6000)
                tv.screenshot(path=f"{args.out}/tv-turn{turn}-replay-{k}.png")
            if args.tv_rejoin and turn == 1:
                # Neither may count the turn as played, which would release the phones early.
                first = next(iter(tvs.values()))
                if not first.locator(".replay-screen").count():
                    errors.append("--tv-rejoin: the replay was over before the TV could reload; run it again")
                first.reload()
                late = new_page(TV_SIZES["720p"], "tv-late")
                late.goto(base + f"#/tv/{code}")
                for label, tv in (("reloaded", first), ("late", late)):
                    try:
                        tv.locator(".replay-screen").wait_for(timeout=30000)
                    except Exception:
                        errors.append(f"the {label} TV skipped the replay of turn 1")
                    tv.screenshot(path=f"{args.out}/tv-rejoin-{label}.png")
                if not phones[0].get_by_test_id("result-hold").count():
                    errors.append("a TV reload or a second TV released the phones mid-replay")
                tvs["late"] = late
            if args.stop_in_replay and turn == 1:
                log("stopping in the replay (--stop-in-replay)")
                break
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
