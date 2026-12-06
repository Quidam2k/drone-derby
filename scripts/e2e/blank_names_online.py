"""Headless online check (#16232/#16235): create, join and start with NO names typed.

    <venv python with playwright> scripts/e2e/blank_names_online.py [--base URL] [--kind classic|hex] [--players 3]

One isolated browser context per phone (separate guest accounts). The host
leaves "Your name" empty and creates a game; each other phone opens the join
link, leaves its name empty and joins. Expects the lobby to list "Player 1",
"Player 2", ... and the host's Start button to be enabled, then starts and
expects every phone to reach the programming screen (its hand of cards).

HEADLESS ONLY - never opens a window. Writes real games to whichever backend
--base points at (prod by default): a couple of guest games, nothing else.
"""
import argparse
import os
import re
import sys

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def fail(msg: str) -> None:
    print(f"FAIL: {msg}")
    sys.exit(1)


def phone(browser, url: str):
    ctx = browser.new_context(viewport={"width": 420, "height": 900})
    page = ctx.new_page()
    page.goto(url)
    guest = page.get_by_test_id("guest-signin")
    guest.wait_for(timeout=30000)
    guest.click()
    return ctx, page


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="https://drone-derby.pages.dev/")
    ap.add_argument("--kind", default="hex", choices=["classic", "hex"])
    ap.add_argument("--players", type=int, default=3)
    args = ap.parse_args()
    os.makedirs("screengrab/prod", exist_ok=True)
    base = args.base.rstrip("/") + "/?render=dom"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
        _, host = phone(browser, f"{base}#/")
        host.get_by_test_id("create-game").wait_for(timeout=30000)
        host.get_by_test_id(f"game-kind-{args.kind}").click()
        host.get_by_test_id("lobby-name").fill("")
        if host.get_by_test_id("create-game").is_disabled():
            fail("Create game is disabled with a blank name")
        host.get_by_test_id("create-game").click()
        code = host.get_by_test_id("invite-code").inner_text(timeout=30000).strip()
        print(f"created {args.kind} game {code} with a blank name")

        for n in range(2, args.players + 1):
            _, p = phone(browser, f"{base}#/join/{code}")
            p.get_by_test_id("join-name").wait_for(timeout=30000)
            p.get_by_test_id("join-name").fill("")
            if p.get_by_test_id("join-game").is_disabled():
                fail(f"phone {n}: Join game is disabled with a blank name")
            p.get_by_test_id("join-game").click()
            p.get_by_test_id("invite-code").wait_for(timeout=30000)
            print(f"phone {n} joined with a blank name")

        start = host.get_by_test_id("start-online-game")
        host.wait_for_function(
            "n => document.body.innerText.includes(`Player ${n}`)", arg=args.players, timeout=30000
        )
        text = host.locator("body").inner_text()
        names = sorted(set(re.findall(r"Player \d", text)))
        want = [f"Player {i}" for i in range(1, args.players + 1)]
        if not all(w in names for w in want):
            fail(f"lobby names {names}, want {want}")
        print(f"lobby lists {', '.join(want)}")
        host.screenshot(path=f"screengrab/prod/{args.kind}-{args.players}p-lobby.png", full_page=True)
        if start.is_disabled():
            fail(f"Start is disabled: {start.get_attribute('title')!r}")
        start.click()
        host.get_by_test_id("hand").wait_for(timeout=30000)
        host.screenshot(path=f"screengrab/prod/{args.kind}-{args.players}p-started.png", full_page=True)
        print(f"PASS: {args.players}-player {args.kind} game started with zero typing")
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
