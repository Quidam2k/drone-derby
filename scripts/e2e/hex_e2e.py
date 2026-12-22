"""Headless Hedgerow Hustle e2e: a hot-seat game at #/hex, in 3D and in 2D.

Run against a dev server (no backend needed - the hex game is hot-seat only):
    npx vite --port 5199 --strictPort
    <venv python with playwright> scripts/e2e/hex_e2e.py [--base URL] [--players 2] [--turns 2] [--course ant-trails]

For each renderer it: picks the course (--course, a key from the course picker;
default first-meadow), picks racers at setup (seat 0 takes the Hare, the card
is then greyed out for the others, "Surprise me" fills the rest), starts a
game, programs every seat for a few turns
("Fill the rest for me"), checks the racers on screen stand where the saved
game says they do, then rigs the save so seat 0 is one Move 1 from the last
flag, plays that card through the UI and expects the game-over screen.

HEADLESS ONLY - never opens a window. Screenshots land in screengrab/hex/.
Exits non-zero on the first failed step.
"""
import argparse
import json
import math
import os
import sys
import time

from browser import launch
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # the win line carries a trophy

VIEW = {"width": 1280, "height": 900}
SAVE_KEY = "hh-hotseat"
STACK_SHIFT = 0.22  # src/components/replay/stacking.ts


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def fail(msg: str) -> None:
    log(f"FAIL: {msg}")
    sys.exit(1)


def saved(page) -> dict:
    return json.loads(page.evaluate(f"() => localStorage.getItem('{SAVE_KEY}')"))


def world(pos: dict) -> tuple:
    """hexLayout.hexToWorld: flat-top, neighbours 1 apart."""
    return (math.sqrt(3) / 2 * pos["q"], pos["r"] + pos["q"] / 2)


def check_board(page, renderer: str, label: str) -> None:
    """Every live racer on screen is on the hex the saved game puts it on."""
    game = saved(page)["game"]
    live = [(i, r) for i, r in enumerate(game["racers"]) if not r["destroyed"] and not r["eliminated"]]
    if renderer == "dom":
        for seat, r in live:
            el = page.get_by_test_id(f"racer-{seat}")
            got = (int(el.get_attribute("data-q")), int(el.get_attribute("data-r")), int(el.get_attribute("data-facing")))
            want = (r["pos"]["q"], r["pos"]["r"], r["facing"])
            if got != want:
                fail(f"{label}: seat {seat} drawn at {got}, game says {want}")
    else:
        page.wait_for_function("() => window.__hexBoard3d && window.__hexBoard3d.settled()", timeout=120000)
        probe = {p["player"]: p for p in page.evaluate("() => window.__hexBoard3d.probe()")}
        for seat, r in live:
            p = probe.get(r["player"])
            wx, wz = world(r["pos"])
            # Racers may share a hex (virtual ones, #8405): each later one is nudged aside.
            shift = STACK_SHIFT * sum(1 for i, o in live if i < seat and o["pos"] == r["pos"])
            wx, wz = wx + shift, wz - shift
            if not p or not p["visible"] or abs(p["x"] - wx) > 0.02 or abs(p["z"] - wz) > 0.02 or abs(p["height"]) > 0.02:
                fail(f"{label}: seat {seat} rig at {p}, game says world ({wx:.2f}, {wz:.2f})")
    log(f"{label}: {len(live)} racers where the game says")


def program_seat(page, name: str) -> None:
    page.get_by_test_id("handoff-ready").click()
    if page.get_by_test_id("powered-down-choice").count():
        page.get_by_test_id("wake-up").click()
        return
    page.get_by_test_id("hand").wait_for(timeout=30000)
    if page.get_by_test_id("respawn-facing").count():
        page.get_by_test_id("respawn-facing-2").click()
    page.get_by_test_id("fill-rest").click()
    page.get_by_test_id("submit-program").click()
    log(f"{name} submitted")


def play_turn(page, renderer: str, out: str, shot: str | None) -> None:
    game = saved(page)["game"]
    seats = [r["player"] for r in game["racers"] if not r["eliminated"]]
    for i, name in enumerate(seats):
        if shot and i == 0:
            # Programming screenshot: the first seat, with ghosts on the board.
            page.get_by_test_id("handoff-ready").click()
            page.get_by_test_id("hand").wait_for(timeout=30000)
            traits = page.get_by_test_id("racer-traits").inner_text()
            if "Leap" not in traits or "8 cards" not in traits:
                fail(f"programming screen does not show the Hare's perk and flaw: {traits!r}")
            page.get_by_test_id("fill-rest").click()
            page.get_by_test_id("ghost-caption").wait_for(timeout=10000)
            if renderer == "3d":
                page.wait_for_function("() => window.__hexBoard3d && window.__hexBoard3d.settled()", timeout=120000)
            page.screenshot(path=os.path.join(out, f"{shot}-programming.png"))
            if renderer == "3d":
                # Whoever is programming is "me": the My-racer lock is on offer
                # and frames that racer's area. Back to Action afterwards (the
                # follow mode is a persisted setting).
                mine = page.get_by_test_id("follow-robot")
                if mine.is_disabled():
                    fail("My racer is greyed out on the programming screen")
                mine.click()
                page.wait_for_function("() => window.__hexBoard3d && window.__hexBoard3d.settled()", timeout=120000)
                page.screenshot(path=os.path.join(out, f"{shot}-programming-myracer.png"))
                page.get_by_test_id("follow-action").click()
            page.get_by_test_id("submit-program").click()
            log(f"{name} submitted")
        else:
            program_seat(page, name)
    page.get_by_test_id("replay-caption").wait_for(timeout=30000)
    if renderer == "3d" and page.get_by_test_id("follow-robot").count():
        fail("a pass-and-play replay offers My racer, with no local player to lock onto")
    if shot:
        page.wait_for_timeout(2500)
        page.screenshot(path=os.path.join(out, f"{shot}-replay.png"))
    page.get_by_test_id("skip-to-end").click()
    page.get_by_test_id("replay-continue").click()


def rig_win(page) -> None:
    """Rewrite the save: seat 0 holds flags 1-2 and stands one Move 1 north of flag 3."""
    page.evaluate(
        """(key) => {
          const s = JSON.parse(localStorage.getItem(key));
          const g = s.game;
          const flag = Object.entries(g.board.cells).find(([, t]) => t.kind === 'checkpoint' && t.n === 3)[0];
          const [q, r] = flag.split(',').map(Number);
          const me = g.racers[0];
          Object.assign(me, { pos: { q, r: r - 1 }, facing: 3, checkpoints: 2, damage: 0, destroyed: false,
            lockedRegisters: [null, null, null, null, null] });
          delete me.poweredDown; delete me.justRespawned;
          // Park everyone else on their spawns, out of the way.
          g.racers.slice(1).forEach((o, i) => {
            const spawn = Object.entries(g.board.cells).find(([, t]) => t.kind === 'spawn' && t.n === i + 2)[0];
            const [sq, sr] = spawn.split(',').map(Number);
            o.pos = { q: sq, r: sr }; o.destroyed = false;
          });
          // Make sure the hand holds a Move 1, swapping with the deck so all 84 cards stay accounted for.
          const hand = g.hands[me.player];
          if (!hand.some((c) => c.type === 'move1')) {
            for (const pile of [g.deck.drawPile, g.deck.discardPile]) {
              const i = pile.findIndex((c) => c.type === 'move1');
              if (i !== -1) { const [c] = pile.splice(i, 1, hand[0]); hand[0] = c; break; }
            }
          }
          s.screen = 'handoff'; s.currentSeat = 0;
          s.pendingPrograms = {}; s.pendingFacings = {}; s.pendingPowerDown = [];
          localStorage.setItem(key, JSON.stringify(s));
        }""",
        SAVE_KEY,
    )


COURSE_NAMES = {"first-meadow": "First Meadow", "ant-trails": "Ant Trails", "millpond": "Millpond",
                "hedge-garden": "Hedge Garden"}


def run(browser, base: str, renderer: str, players: int, turns: int, out: str, course: str,
        blank_names: bool = False) -> None:
    tag = renderer if course == "first-meadow" else f"{course}-{renderer}"
    ctx = browser.new_context(viewport=VIEW)
    page = ctx.new_page()
    errors: list = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(f"{base}?render={renderer}#/hex")
    # Course picker: every starter course is offered; the default is First Meadow.
    for key in COURSE_NAMES:
        page.get_by_test_id(f"hex-course-{key}").wait_for(timeout=30000)
    if page.get_by_test_id("hex-course-first-meadow").get_attribute("aria-checked") != "true":
        fail(f"[{renderer}] First Meadow is not the default course")
    page.get_by_test_id(f"hex-course-{course}").click()
    if page.get_by_test_id(f"hex-course-{course}").get_attribute("aria-checked") != "true":
        fail(f"[{renderer}] picking {course} did not select it")
    for i in range(players):
        if i >= 2:
            page.get_by_test_id("add-player").click()
        # --blank-names: leave every box empty; each seat plays as "Player N" (#16232).
        if not blank_names:
            page.get_by_test_id(f"name-{i}").fill(f"P{i + 1}")
    first = "Player 1" if blank_names else "P1"
    # Racer pick: seat 0 takes the Hare; nobody else may; the rest are dealt at random.
    if not page.get_by_test_id("start-game").is_disabled():
        fail(f"[{renderer}] the race can start before anyone picked a racer")
    page.get_by_test_id("seat-racer-0").click()
    page.get_by_test_id("racer-pick-hare").click()
    if "Hare" not in page.get_by_test_id("seat-racer-0").inner_text():
        fail(f"[{renderer}] seat 0 does not show the Hare after picking it")
    if not page.get_by_test_id("racer-pick-hare").is_disabled():
        fail(f"[{renderer}] the Hare is still pickable by seat 1 after seat 0 took it")
    page.get_by_test_id("surprise-me").click()
    page.screenshot(path=os.path.join(out, f"{tag}-setup.png"))
    page.get_by_test_id("start-game").click()
    board_name = saved(page)["game"]["board"]["name"]
    if board_name != COURSE_NAMES[course]:
        fail(f"[{renderer}] picked {course}, the saved game is on {board_name!r}")
    species = [r.get("species") for r in saved(page)["game"]["racers"]]
    if species[0] != "hare" or None in species or len(set(species)) != players:
        fail(f"[{renderer}] racers in the saved game are {species}; want the Hare first, all different")
    hand0 = len(saved(page)["game"]["hands"][first])
    if hand0 != 8:
        fail(f"[{renderer}] the Hare holds {hand0} cards, want 8")
    log(f"[{renderer}] game started on {board_name}, {players} players: {', '.join(species)}")

    for turn in range(1, turns + 1):
        play_turn(page, renderer, out, f"{tag}-turn{turn}" if turn == 1 else None)
        log(f"[{renderer}] turn {turn} done")

    # Board vs. saved game, on a programming screen (the board is live there).
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=30000)
    got = page.get_by_test_id("hex-board-view").get_attribute("data-renderer")
    if got != renderer:
        fail(f"asked for the {renderer} board, got {got} (errors: {errors})")
    check_board(page, renderer, f"[{renderer}] after {turns} turns")

    # The scripted win.
    rig_win(page)
    page.reload()
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=30000)
    page.locator("[data-testid=hand] button[data-card-type=move1]").first.click()
    page.get_by_test_id("register-1").click()
    page.get_by_test_id("fill-rest").click()
    page.get_by_test_id("submit-program").click()
    for name in [r["player"] for r in saved(page)["game"]["racers"][1:] if not r["eliminated"]]:
        program_seat(page, name)
    page.get_by_test_id("replay-caption").wait_for(timeout=30000)
    page.get_by_test_id("skip-to-end").click()
    page.wait_for_timeout(600)
    page.screenshot(path=os.path.join(out, f"{tag}-win-replay.png"))
    page.get_by_test_id("replay-continue").click()
    winner = page.get_by_test_id("hex-winner").inner_text(timeout=15000)
    if f"{first} the Hare wins" not in winner:
        fail(f"[{renderer}] expected {first} to win, game-over screen says: {winner!r}")
    page.screenshot(path=os.path.join(out, f"{tag}-gameover.png"))
    log(f"[{renderer}] {winner}")
    if errors:
        fail(f"[{renderer}] page errors: {errors[:5]}")
    ctx.close()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5199/")
    ap.add_argument("--players", type=int, default=2)
    ap.add_argument("--turns", type=int, default=2)
    ap.add_argument("--renderers", default="dom,3d")
    ap.add_argument("--out", default="screengrab/hex")
    ap.add_argument("--blank-names", action="store_true", help="type no names; seats play as Player N")
    ap.add_argument("--course", default="first-meadow", choices=sorted(COURSE_NAMES))
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    with sync_playwright() as pw:
        browser = launch(pw)
        for renderer in [r for r in args.renderers.split(",") if r]:
            run(browser, args.base, renderer, args.players, args.turns, args.out, args.course, args.blank_names)
        browser.close()
    log("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
