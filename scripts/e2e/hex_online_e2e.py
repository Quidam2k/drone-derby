"""Headless Hedgerow Hustle ONLINE e2e: three phones play a hex game over Convex.

Run against a dev server wired to the DEV Convex deployment (never prod):
    npx convex dev --once ; npx vite --port 5199 --strictPort
    <venv python with playwright> scripts/e2e/hex_online_e2e.py [--base URL]

What it proves:
  - the lobby's game switch offers the course picker; a non-default course
    (Ant Trails) is picked, and the created game is on that course
  - each phone picks its own racer; a racer someone holds is greyed out for the
    others, and the SERVER refuses it too (asked directly, past the UI)
  - a player who never picks is dealt a random free racer when the host starts
  - two turns programmed on every phone, replay watched, everyone on turn 3
  - nobody programs turn 3: the turn timer fills the programs and runs the turn

The flat board is forced (?render=dom) to keep three headless pages quick; the
3D hex board has its own e2e (hex_e2e.py).

HEADLESS ONLY - never opens a window. Screenshots land in screengrab/hex-online/.
Exits non-zero on the first failed step.
"""
import argparse
import json
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright, expect

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

PHONE = {"width": 420, "height": 900}
NAMES = ["Ann", "Bo", "Cy"]
RACER_IDS = {"hare", "badger", "otter", "mouse", "squirrel", "mole", "hedgehog", "fox", "shrew", "stoat"}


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


def program_and_submit(page, name: str) -> None:
    page.wait_for_selector("[data-testid=hand], [data-testid=powered-down-choice]", timeout=60000)
    if page.get_by_test_id("powered-down-choice").count():
        page.get_by_test_id("wake-up").click()
        log(f"{name} got up")
        return
    if page.get_by_test_id("respawn-facing").count():
        page.get_by_test_id("respawn-facing-2").click()
    page.get_by_test_id("fill-rest").click()
    page.get_by_test_id("submit-program").click()
    log(f"{name} submitted")


def watch_replay(page) -> None:
    page.get_by_test_id("replay-caption").wait_for(timeout=60000)
    page.get_by_test_id("skip-to-end").click()
    page.get_by_test_id("replay-continue").click()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5199/")
    ap.add_argument("--out", default="screengrab/hex-online")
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

        phones = [new_page(n) for n in NAMES]
        host, bo, cy = phones

        # Host: the game switch, then create.
        host.goto(base + "#/")
        guest(host)
        host.get_by_test_id("lobby-name").fill(NAMES[0])
        host.get_by_test_id("game-kind-hex").click()
        for key in ("first-meadow", "ant-trails", "millpond"):
            expect(host.get_by_test_id(f"hex-course-{key}")).to_be_visible()
        expect(host.get_by_test_id("hex-course-first-meadow")).to_have_attribute("aria-checked", "true")
        host.get_by_test_id("hex-course-ant-trails").click()
        expect(host.get_by_test_id("hex-course-ant-trails")).to_have_attribute("aria-checked", "true")
        expect(host.get_by_test_id("hex-create-note")).to_contain_text("Ant Trails")
        if host.locator(".board-picker, [data-testid^=board-option-]").count():
            fail("the classic board picker is still showing with Hedgerow Hustle selected")
        host.screenshot(path=f"{args.out}/create-card.png")
        host.get_by_test_id("create-game").click()
        code = host.get_by_test_id("invite-code").inner_text(timeout=20000).strip()
        game_id = host.evaluate("() => location.hash.split('/').pop()")
        expect(host.get_by_test_id("racer-roster")).to_be_visible()
        created = call(host, api, "query", "games:game", {"gameId": game_id})["value"]
        if created["board"]["name"] != "Ant Trails":
            fail(f"picked Ant Trails, the game was created on {created['board']['name']!r}")
        log(f"hex game created on Ant Trails, code {code}")

        host.get_by_test_id("racer-pick-hare").click()
        expect(host.get_by_test_id("lobby-racer-0")).to_have_text("Hare", timeout=15000)

        # Bo joins: the Hare is greyed out, and the server refuses it when asked directly.
        bo.goto(base + f"#/join/{code}")
        guest(bo)
        expect(bo.locator("h1.title")).to_have_text("Join the hustle", timeout=20000)
        bo.get_by_test_id("join-name").fill(NAMES[1])
        bo.get_by_test_id("join-game").click()
        expect(bo.get_by_test_id("racer-pick-hare")).to_be_disabled(timeout=20000)
        refused = call(bo, api, "mutation", "games:pickRacer", {"gameId": game_id, "species": "hare"})
        if refused.get("status") != "error" or "already picked" not in refused.get("errorMessage", ""):
            fail(f"server let Bo take the Hare Ann holds: {refused}")
        unknown = call(bo, api, "mutation", "games:pickRacer", {"gameId": game_id, "species": "dragon"})
        if unknown.get("status") != "error":
            fail(f"server accepted an unknown racer: {unknown}")
        log("server refused a taken racer and an unknown one")
        bo.get_by_test_id("racer-pick-fox").click()
        expect(bo.get_by_test_id("lobby-racer-1")).to_have_text("Fox", timeout=15000)
        # Everyone sees everyone's pick live.
        expect(host.get_by_test_id("lobby-racer-1")).to_have_text("Fox", timeout=15000)
        expect(host.get_by_test_id("racer-pick-fox")).to_be_disabled()

        # Cy joins and never picks.
        cy.goto(base + f"#/join/{code}")
        guest(cy)
        cy.get_by_test_id("join-name").fill(NAMES[2])
        cy.get_by_test_id("join-game").click()
        expect(cy.get_by_test_id("lobby-racer-2")).to_have_text("no racer yet", timeout=20000)
        expect(host.get_by_test_id("unpicked-note")).to_contain_text("1 player has no racer yet", timeout=20000)

        host.get_by_test_id("timer-60000").click()
        expect(cy.get_by_test_id("timer-note")).to_contain_text("1 min", timeout=15000)
        host.screenshot(path=f"{args.out}/lobby-host.png", full_page=True)
        cy.screenshot(path=f"{args.out}/lobby-unpicked.png", full_page=True)
        host.get_by_test_id("start-online-game").click()
        log("race started")

        # The saved racers: picks kept, the gap filled, all different.
        host.get_by_test_id("hand").wait_for(timeout=60000)
        view = call(host, api, "query", "games:game", {"gameId": game_id})["value"]
        species = [p["species"] for p in view["players"]]
        if species[:2] != ["hare", "fox"] or species[2] not in RACER_IDS or len(set(species)) != 3:
            fail(f"racers after start are {species}; want hare, fox and a third, different one")
        in_state = [r.get("species") for r in view["state"]["racers"]]
        if in_state != species or view["gameKind"] != "hex":
            fail(f"game state racers {in_state} do not match the players' {species}")
        if list(view["state"]["hands"].keys()) != ["Ann"] or view["state"]["deck"]["drawPile"]:
            fail("the host's view leaks other hands or the deck")
        if len(view["state"]["hands"]["Ann"]) != 8:
            fail(f"the Hare holds {len(view['state']['hands']['Ann'])} cards, want 8")
        log(f"racers: {', '.join(species)} (Cy was dealt the {species[2]})")
        expect(cy.get_by_test_id("racer-traits")).to_be_visible(timeout=60000)
        expect(host.get_by_test_id("turn-timer")).to_be_visible()

        for turn in (1, 2):
            if turn == 1:
                host.get_by_test_id("fill-rest").click()
                host.get_by_test_id("ghost-caption").wait_for(timeout=10000)
                host.screenshot(path=f"{args.out}/turn1-programming.png", full_page=True)
                host.get_by_test_id("submit-program").click()
                log("Ann submitted")
                expect(host.get_by_test_id("waiting-note")).to_contain_text("Waiting on", timeout=20000)
                host.screenshot(path=f"{args.out}/turn1-waiting.png", full_page=True)
                rest = list(zip(phones[1:], NAMES[1:]))
            else:
                rest = list(zip(phones, NAMES))
            for ph, name in rest:
                program_and_submit(ph, name)
            for ph in phones:
                watch_replay(ph)
            for ph, name in zip(phones, NAMES):
                expect(ph.locator(".programming-header h2")).to_contain_text(f"turn {turn + 1}", timeout=60000)
            log(f"turn {turn} played; everyone is on turn {turn + 1}")

        # History: a past turn replays without disturbing the game.
        view = call(host, api, "query", "games:game", {"gameId": game_id})["value"]
        if view["currentTurn"] != 3 or view["myLastSeenTurn"] != 2:
            fail(f"after two turns the server says turn {view['currentTurn']}, seen {view['myLastSeenTurn']}")

        # Turn 3: nobody programs. The one-minute clock fills the programs and runs it.
        log("waiting out the turn timer (up to 100 s)...")
        deadline = time.time() + 100
        while time.time() < deadline:
            view = call(host, api, "query", "games:game", {"gameId": game_id})["value"]
            if view["currentTurn"] >= 4 or view["status"] == "finished":
                break
            time.sleep(3)
        else:
            fail("the turn timer never ran turn 3")
        for ph in phones:
            ph.get_by_test_id("replay-caption").wait_for(timeout=60000)
        host.screenshot(path=f"{args.out}/turn3-timeout-replay.png", full_page=True)
        log(f"timer ran turn 3; server is on turn {view['currentTurn']} ({view['status']})")

        # The lobby list tags the game.
        watch_replay(host)
        host.goto(base + "#/")
        expect(host.get_by_test_id("game-tag-hex").first).to_be_visible(timeout=20000)

        if errors:
            fail("page errors:\n  " + "\n  ".join(errors[:8]))
        browser.close()
    log("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
