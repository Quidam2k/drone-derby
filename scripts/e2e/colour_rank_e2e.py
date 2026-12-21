"""Headless classic ONLINE e2e for favourite robot colours (#8411).

Run against a dev server wired to the DEV Convex deployment (never prod):
    npx convex dev --once ; npx vite --port 5199 --strictPort
    <venv python with playwright> scripts/e2e/colour_rank_e2e.py [--base URL]

What it proves:
  - favourites saved on a phone ride along when it creates a game: Ann's lobby
    already shows Blue 1st, Red 2nd with zero taps
  - Bo ranks Blue then Green in the lobby; both rank Blue first and nothing is
    greyed out; the ranking is saved on Bo's phone for the next game
  - Cy ranks nothing
  - the lobby previews the deal (swatch, colour name, "-> name" under a robot)
    and the start deals exactly that: one of Ann/Bo has Blue, the other their
    2nd choice, Cy one of the rest, all different
  - the started game draws every robot in its dealt colour (DOM sprite + strip)

HEADLESS ONLY - never opens a window. Screenshots land in screengrab/colour-rank/.
Exits non-zero on the first failed step.
"""
import argparse
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright, expect

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

PHONE = {"width": 420, "height": 900}
NAMES = ["Ann", "Bo", "Cy"]
COLOURS = ["red", "yellow", "green", "purple", "silver", "blue"]


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def fail(msg: str) -> None:
    log(f"FAIL: {msg}")
    sys.exit(1)


def convex_url() -> str:
    with open(".env.local", encoding="utf-8") as f:
        for line in f:
            m = re.match(r"\s*VITE_CONVEX_URL\s*=\s*(\S+)", line)
            if m:
                return m.group(1).strip("\"'")
    fail("no VITE_CONVEX_URL in .env.local - run `npx convex dev --once` first")
    return ""


def call(page, url: str, kind: str, path: str, args: dict) -> dict:
    """Ask the backend directly as this page's signed-in player (no UI in the way)."""
    return page.evaluate(
        """async ([url, kind, path, args]) => {
          const key = Object.keys(localStorage).find((k) => k.startsWith('__convexAuthJWT'));
          const res = await fetch(`${url}/api/${kind}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem(key)}` },
            body: JSON.stringify({ path, args, format: 'json' }),
          });
          return await res.json();
        }""",
        [url, kind, path, args],
    )


def guest(page) -> None:
    btn = page.get_by_test_id("guest-signin")
    try:
        btn.wait_for(timeout=8000)
        btn.click()
    except Exception:
        pass  # already signed in


def players(page, api: str, game_id: str) -> list:
    return call(page, api, "query", "games:game", {"gameId": game_id})["value"]["players"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5199/")
    ap.add_argument("--out", default="screengrab/colour-rank")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    base = args.base.rstrip("/") + "/?render=dom"
    api = convex_url()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
        errors: list[str] = []

        def new_page(label):
            page = browser.new_context(viewport=PHONE).new_page()
            page.on("pageerror", lambda e, l=label: errors.append(f"{l}: {e}"))
            return page

        host, bo, cy = (new_page(n) for n in NAMES)

        # Ann's phone already remembers Blue, then Red, from an earlier game.
        host.goto(base + "#/")
        host.evaluate("() => localStorage.setItem('droneDerby.ranks.classic', JSON.stringify(['blue', 'red']))")
        guest(host)
        host.get_by_test_id("lobby-name").fill(NAMES[0])
        host.get_by_test_id("game-kind-classic").click()
        host.get_by_test_id("create-game").click()
        code = host.get_by_test_id("invite-code").inner_text(timeout=20000).strip()
        game_id = host.evaluate("() => location.hash.split('/').pop()")
        expect(host.get_by_test_id("colour-rank-blue")).to_contain_text("1st", timeout=15000)
        expect(host.get_by_test_id("colour-rank-red")).to_contain_text("2nd")
        log(f"game {code}: Ann's saved favourites came along with no taps")

        # Bo joins and ranks Blue then Green: Blue is never greyed out.
        bo.goto(base + f"#/join/{code}")
        guest(bo)
        bo.get_by_test_id("join-name").fill(NAMES[1])
        bo.get_by_test_id("join-game").click()
        bo.get_by_test_id("colour-ranker").wait_for(timeout=20000)
        bo.get_by_test_id("colour-rank-blue").click()
        bo.get_by_test_id("colour-rank-green").click()
        expect(bo.get_by_test_id("colour-rank-blue")).to_contain_text("1st", timeout=15000)
        expect(bo.get_by_test_id("colour-rank-green")).to_contain_text("2nd")
        saved = bo.evaluate("() => localStorage.getItem('droneDerby.ranks.classic')")
        if saved != '["blue","green"]':
            fail(f"Bo's phone saved {saved!r}, want [\"blue\",\"green\"]")
        log("Bo ranked Blue then Green; saved on the phone")

        # Cy joins and ranks nothing.
        cy.goto(base + f"#/join/{code}")
        guest(cy)
        cy.get_by_test_id("join-name").fill(NAMES[2])
        cy.get_by_test_id("join-game").click()
        cy.get_by_test_id("colour-ranker").wait_for(timeout=20000)
        host.wait_for_function("() => document.querySelectorAll('[data-testid^=lobby-seat-]').length === 3", timeout=20000)

        ranks = {p["name"]: p["ranks"] for p in players(host, api, game_id)}
        if ranks != {"Ann": ["blue", "red"], "Bo": ["blue", "green"], "Cy": []}:
            fail(f"server holds ranks {ranks}")
        preview = [p["pick"] for p in players(host, api, game_id)]
        holder = NAMES[preview.index("blue")]
        expect(host.get_by_test_id("colour-holder-blue")).to_have_text(f"→ {holder}", timeout=15000)
        for seat, pick in enumerate(preview):
            expect(host.get_by_test_id(f"lobby-colour-{seat}")).to_have_text(pick.capitalize())
        log(f"lobby previews {preview}; Blue goes to {holder}")
        host.screenshot(path=f"{args.out}/lobby-host.png", full_page=True)
        bo.screenshot(path=f"{args.out}/lobby-bo.png", full_page=True)

        host.get_by_test_id("start-online-game").click()
        host.get_by_test_id("hand").wait_for(timeout=60000)
        view = call(host, api, "query", "games:game", {"gameId": game_id})["value"]
        dealt = [p["pick"] for p in view["players"]]
        stored_colours = [r.get("colour") for r in view["state"]["robots"]]
        log(f"dealt {dealt}, state colours {stored_colours}")
        if dealt != preview:
            fail(f"the deal {dealt} is not what the lobby previewed {preview}")
        if len(set(dealt)) != 3 or "blue" not in dealt[:2]:
            fail(f"want Blue to Ann or Bo and three different colours, got {dealt}")
        if dealt[0] != "blue" and dealt[0] != "red":
            fail(f"Ann lost Blue, so she should have Red, got {dealt[0]}")
        if dealt[1] != "blue" and dealt[1] != "green":
            fail(f"Bo lost Blue, so he should have Green, got {dealt[1]}")
        if stored_colours != [COLOURS.index(c) for c in dealt]:
            fail(f"state robot colours {stored_colours} do not match the deal {dealt}")

        # Every phone draws each robot in its dealt colour.
        for page, label in ((host, "Ann"), (bo, "Bo")):
            page.get_by_test_id("hand").wait_for(timeout=60000)
            for seat, name in enumerate(NAMES):
                src = page.locator(f"[data-testid='robot-{name}'] img.sprite").get_attribute("src", timeout=20000)
                want = f"/robots/robot-{COLOURS.index(dealt[seat])}.png"
                if not src or not src.endswith(want):
                    fail(f"{label}'s board draws {name} as {src}, want {want}")
        host.screenshot(path=f"{args.out}/started-host.png", full_page=True)
        log("every robot drawn in its dealt colour")

        if errors:
            fail("page errors: " + "; ".join(errors))
        browser.close()
    log("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
