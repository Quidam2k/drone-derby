"""Headless "Play again" e2e (#8397): a finished game puts everyone in one new lobby.

Run against a dev server wired to the DEV Convex deployment (never prod):
    npx convex dev --once ; npm run dev
    <venv python with playwright> scripts/e2e/rematch_e2e.py [--base URL] [--players 3]
    ... --game hex       the same for Hedgerow Hustle
    ... --seatless-host  the host runs it without a seat (#8387) and presses Play again
    ... --no-tv          skip the TV (no TV page, a phone presses Play again)

Flow: host creates, phones join through the couch link, a TV watches, host
starts; the e2e hook `e2eHooks:finishGame` ends the game; then ONE screen (the
TV, or the seatless host, or phone 1) presses Play again and every other screen
must land in the SAME new lobby on its own, seated in the same order, with the
same host. Then the host starts the rematch, proving it is a real game.

HEADLESS ONLY - never opens a window. Screenshots land in screengrab/rematch/.
Exits non-zero on the first failed step.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright, expect

from browser import launch

PHONE = {"width": 390, "height": 844}
TV = {"width": 1920, "height": 1080}
NAMES = ["Ann", "Bo", "Cy", "Di", "Ed", "Fay"]


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def guest(page) -> None:
    btn = page.get_by_test_id("guest-signin")
    try:
        btn.wait_for(timeout=8000)
        btn.click()
    except Exception:
        pass  # already signed in


def finish_game(code: str) -> None:
    cmd = f"npx convex run e2eHooks:finishGame {json.dumps(json.dumps({'inviteCode': code}))}"
    subprocess.run(cmd, shell=True, check=True, cwd=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def game_id_of(page) -> str:
    m = re.search(r"#/game/([^/?]+)", page.url)
    return m.group(1) if m else ""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5173/")
    ap.add_argument("--players", type=int, default=3)
    ap.add_argument("--game", choices=["classic", "hex"], default="classic")
    ap.add_argument("--seatless-host", action="store_true")
    ap.add_argument("--no-tv", action="store_true")
    ap.add_argument("--out", default="screengrab/rematch")
    args = ap.parse_args()
    seatless, hex_game, with_tv = args.seatless_host, args.game == "hex", not args.no_tv
    os.makedirs(args.out, exist_ok=True)
    base = args.base.rstrip("/") + "/"

    with sync_playwright() as pw:
        browser = launch(pw)
        errors: list[str] = []

        def new_page(viewport, label):
            page = browser.new_context(viewport=viewport).new_page()
            page.on("pageerror", lambda e, l=label: errors.append(f"{l}: {e}"))
            return page

        phones = [new_page(PHONE, f"phone{i}") for i in range(args.players)]
        host = new_page(TV, "host") if seatless else phones[0]
        host.goto(base + "#/")
        guest(host)
        if hex_game:
            host.get_by_test_id("game-kind-hex").click()
        if seatless:
            host.get_by_test_id("host-no-seat").check()
        else:
            host.get_by_test_id("lobby-name").fill(NAMES[0])
        host.get_by_test_id("create-game").click()
        code = host.get_by_test_id("invite-code").inner_text(timeout=20000).strip()
        log(f"game created, code {code}")

        tv = new_page(TV, "tv") if with_tv else None
        if tv:
            tv.goto(base + f"#/tv/{code}")
            expect(tv.get_by_test_id("tv-qr")).to_be_visible(timeout=20000)

        joiners = list(enumerate(phones)) if seatless else list(enumerate(phones[1:], start=1))
        for i, ph in joiners:
            ph.goto(base + f"#/join/{code}/couch")
            guest(ph)
            ph.get_by_test_id("join-name").fill(NAMES[i])
            ph.get_by_test_id("join-game").click()
            log(f"{NAMES[i]} joined")
        for i in range(args.players):
            expect(host.get_by_test_id(f"lobby-seat-{i}")).to_contain_text(NAMES[i], timeout=20000)
        expect(host.get_by_test_id("start-online-game")).to_be_enabled(timeout=20000)
        host.get_by_test_id("start-online-game").click()
        log("game started")
        old_ids = {game_id_of(ph) for ph in phones}
        time.sleep(3)

        finish_game(code)
        log("game finished by the e2e hook")
        for i, ph in enumerate(phones):
            expect(ph.get_by_test_id("play-again")).to_be_visible(timeout=60000)
        phones[0].screenshot(path=f"{args.out}/phone-gameover.png")

        # The seatless host's screen embeds the TV view: one Play again, its own.
        if seatless:
            expect(host.get_by_test_id("play-again")).to_be_visible(timeout=60000)
            expect(host.get_by_test_id("tv-play-again")).to_have_count(0)

        # One screen presses Play again; everyone else must follow on their own.
        if tv:
            expect(tv.get_by_test_id("tv-play-again")).to_be_visible(timeout=60000)
            tv.screenshot(path=f"{args.out}/tv-gameover.png")
            presser, presser_name = tv, "tv"
            tv.get_by_test_id("tv-play-again").click()
        elif seatless:
            presser, presser_name = host, "host"
            host.get_by_test_id("play-again").click()
        else:
            presser, presser_name = phones[1], NAMES[1]
            phones[1].get_by_test_id("play-again").click()
        log(f"{presser_name} pressed Play again")

        new_code = ""
        if tv:
            expect(tv).to_have_url(re.compile(r"#/tv/(?!" + re.escape(code) + r")[a-z0-9]+"), timeout=20000)
            new_code = tv.url.rsplit("/", 1)[-1]
            expect(tv.get_by_test_id("tv-qr")).to_be_visible(timeout=20000)
            expect(tv.locator(".setup-players .setup-row:not(.open-seat)")).to_have_count(args.players, timeout=20000)
            tv.screenshot(path=f"{args.out}/tv-rematch-lobby.png")
            log(f"TV moved to the rematch lobby {new_code}")

        # Followers hop after REMATCH_FOLLOW_MS (4 s); the presser goes at once.
        screens = phones + ([host] if seatless else [])
        new_ids = set()
        for ph in screens:
            expect(ph.get_by_test_id("start-online-game").or_(ph.get_by_text("Waiting for"))).to_be_visible(timeout=30000)
            new_ids.add(game_id_of(ph))
        if len(new_ids) != 1 or new_ids & old_ids:
            errors.append(f"screens are not in one new lobby: {new_ids} (old {old_ids})")
        for i in range(args.players):
            expect(host.get_by_test_id(f"lobby-seat-{i}")).to_contain_text(NAMES[i], timeout=20000)
        # Couch-link phones were controllers for the TV; they still are.
        for i, ph in joiners:
            expect(ph.get_by_test_id("controller-mode")).to_be_checked(timeout=20000)
        if seatless and host.get_by_text("(you)").count():
            errors.append("seatless host got a seat in the rematch")
        if new_code:
            shown = host.get_by_test_id("invite-code").inner_text(timeout=20000).strip()
            if shown != new_code:
                errors.append(f"TV followed {new_code} but the lobby says {shown}")
        for i, ph in enumerate(phones):
            ph.screenshot(path=f"{args.out}/phone{i}-rematch-lobby.png")
        log(f"all {len(screens)} screens in rematch lobby {new_ids}")

        # The host changes the board in the rematch lobby and clears the last
        # seat (whoever went home); everyone else sees both.
        host.get_by_test_id("change-board").click()
        pick, new_board = ("hex-course-ant-trails", "Ant Trails") if hex_game else ("board-option-builtin:spin-cycle", "Spin Cycle")
        host.get_by_test_id(pick).click()
        host.get_by_test_id("change-board-use").click()
        expect(host.get_by_test_id("change-board-panel")).to_have_count(0, timeout=20000)
        for ph in phones:
            expect(ph.locator(".subtitle").first).to_contain_text(new_board, timeout=20000)
        log(f"host changed the board to {new_board}")
        host.on("dialog", lambda d: d.accept())
        last = args.players - 1
        host.get_by_test_id(f"seat-action-{last}").click()
        expect(host.locator(".setup-players .setup-row:not(.open-seat)")).to_have_count(last, timeout=20000)
        if tv:
            expect(tv.locator(".setup-players .setup-row:not(.open-seat)")).to_have_count(last, timeout=20000)
        host.screenshot(path=f"{args.out}/host-rematch-lobby-changed.png", full_page=True)
        log(f"host cleared seat {last} ({NAMES[last]})")

        host.get_by_test_id("start-online-game").click()
        if tv:
            expect(tv.locator(".tv-header h2")).to_have_text("Turn 1", timeout=60000)
        expect(phones[1].get_by_test_id("hand")).to_be_visible(timeout=60000)
        log("rematch started")

        browser.close()
        if errors:
            for e in errors:
                log("FAIL " + e)
            return 1
        log("PASS")
        return 0


if __name__ == "__main__":
    sys.exit(main())
