"""Headless shots of Hedgerow Hustle for the show-friends pass (#8436).

    <venv python with playwright> scripts/e2e/hedgerow_shots.py --base URL --tag before --shot board --course millpond [--size 1920x1080]

One shot per process. HEADLESS ONLY.
Shots land in screengrab/hedgerow/<tag>-<shot>-<course>-w<width>.png.
"""
import argparse
import os
import sys

from browser import launch
from playwright.sync_api import sync_playwright


QUALITY = "high"
TAG = "before"


def setup(page, base, course):
    page.goto(f"{base}?render=3d&quality={QUALITY}#/hex")
    page.get_by_test_id(f"hex-course-{course}").wait_for(timeout=60000)
    page.get_by_test_id(f"hex-course-{course}").click()


def board(page, base, course):
    setup(page, base, course)
    page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=60000)
    page.wait_for_timeout(6000)


def replay(page, base, course):
    board(page, base, course)
    for last in (False, True):
        page.get_by_test_id("fill-rest").click()
        page.get_by_test_id("submit-program").click()
        if not last:
            page.get_by_test_id("handoff-ready").click()
            page.get_by_test_id("hand").wait_for(timeout=60000)
    page.get_by_test_id("replay-caption").wait_for(timeout=60000)
    page.wait_for_timeout(6000)


def picked(page, base, course):
    """Setup with four seats, three of them holding a racer."""
    setup(page, base, course)
    for _ in range(2):
        page.get_by_test_id("add-player").click()
    for seat, racer in enumerate(("hare", "fox", "badger")):
        page.get_by_test_id(f"seat-racer-{seat}").click()
        page.get_by_test_id(f"racer-pick-{racer}").click()
    page.get_by_test_id("racer-roster").scroll_into_view_if_needed()
    page.wait_for_timeout(500)


def gameover(page, base, course):
    """Rewrite the hot-seat save so seat 0 has won with everyone placed, then reload."""
    setup(page, base, course)
    for _ in range(4):
        page.get_by_test_id("add-player").or_(page.get_by_text("+ Add player")).first.click()
    page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").wait_for(timeout=60000)
    page.evaluate("""() => {
      const s = JSON.parse(localStorage.getItem('hh-hotseat'));
      const g = s.game ?? s.state?.game;
      g.winner = g.racers[0].player;
      g.racers.forEach((r, i) => { r.checkpoints = Math.max(0, 3 - i); });
      (s.game ? s : s.state).screen = 'gameover';
      localStorage.setItem('hh-hotseat', JSON.stringify(s));
    }""")
    page.reload()
    page.locator('[data-testid=hex-podium][data-state=ready]').wait_for(timeout=60000)
    page.wait_for_timeout(2500)


def moments(page, base, course):
    """The flyover's first second, then a flag claim and a win, fired straight at the scene."""
    setup(page, base, course)
    page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").click()
    page.wait_for_function("window.__hexBoard3d")
    for i in range(3):
        page.get_by_test_id("hex-board-3d").screenshot(path=f"screengrab/hedgerow/{TAG}-flyover{i}-{course}.png")
    # A flag claimed, then the race won, handed to the live scene as the replay would.
    for name, kind in (("claim", "checkpoint-claimed"), ("win", "game-won")):
        page.evaluate("""async (kind) => {
          const { HEX_BOARDS, parseKey } = await import('/src/hex/engine/index.ts');
          const board = HEX_BOARDS.find((b) => b.name === 'Millpond');
          const flag = parseKey(Object.keys(board.cells).find((k) => board.cells[k].kind === 'checkpoint' && board.cells[k].n === 2));
          const racer = (player, pos) => ({ player, species: 'fox', pos, facing: 3, damage: 0, lives: 3, checkpoints: 2, visible: true, eliminated: false });
          const players = window.__hexBoard3d.probe().map((p) => p.player);
          window.__hexBoard3d.update({
            board, visual: { racers: [racer(players[0], flag), racer(players[1], { q: 4, r: 5 })], register: 3, winner: null },
            currentEvent: { type: kind, player: players[0], checkpoint: 2 },
          });
        }""", kind)
        page.wait_for_timeout(5000 if name == "claim" else 3000)
        page.get_by_test_id("hex-board-3d").screenshot(path=f"screengrab/hedgerow/{TAG}-{name}-{course}.png")


def close(page, base, course):
    """The whole-board view pushed right in: one-way stiles, pusher logs, small decoration."""
    board(page, base, course)
    page.wait_for_function("window.__hexBoard3d.settled()", timeout=60000)
    page.evaluate("""async () => {
      const { setView } = await import('/src/services/viewSettings.ts');
      setView({ zoom: 0.4, follow: 'free' });
    }""")
    page.wait_for_timeout(1500)
    page.wait_for_function("window.__hexBoard3d.settled()", timeout=60000)


def flat(page, base, course):
    page.goto(f"{base}?render=dom#/hex")
    page.get_by_test_id(f"hex-course-{course}").click()
    page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("hand").wait_for(timeout=60000)
    page.wait_for_timeout(500)


def editor(page, base, course):
    page.goto(f"{base}#/hex/editor")
    page.get_by_test_id("board-name").wait_for(timeout=60000)
    page.wait_for_timeout(1000)


def veil(page, base, course):
    """A racer on the hex behind each of the first two flags: its banner must thin out.

    Also times an update carrying a fresh copy of the same board, which is what
    Convex sends whenever anybody submits: it must not rebuild the scene.
    """
    board(page, base, course)
    page.wait_for_function("window.__hexBoard3d.settled()", timeout=60000)
    print("same-board update ms:", page.evaluate("""async (name) => {
      const { HEX_BOARDS, parseKey, step } = await import('/src/hex/engine/index.ts');
      const board = HEX_BOARDS.find((b) => b.name.toLowerCase().replace(/ /g, '-') === name);
      const flags = Object.keys(board.cells).filter((k) => board.cells[k].kind === 'checkpoint').map(parseKey);
      if (board.flags) flags.push(...board.flags.map((f) => f.pos));
      const players = window.__hexBoard3d.probe().map((p) => p.player);
      const racers = players.map((player, i) => ({ player, species: i ? 'mouse' : 'fox', pos: step(flags[i], 0), facing: 3,
        damage: 0, lives: 3, checkpoints: 0, visible: true, eliminated: false }));
      const send = () => window.__hexBoard3d.update({ board: structuredClone(board), visual: { racers, register: null, winner: null }, currentEvent: null });
      send();
      const t = performance.now();
      send();
      return performance.now() - t;
    }""", course))
    page.wait_for_timeout(3000)


SHOTS = {"veil": veil, "close": close, "flat": flat, "editor": editor, "setup": setup, "board": board, "replay": replay, "gameover": gameover, "picked": picked, "moments": moments}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5241/")
    ap.add_argument("--tag", default="before")
    ap.add_argument("--shot", choices=SHOTS, default="board")
    ap.add_argument("--course", default="first-meadow")
    ap.add_argument("--size", default="1280x900")
    ap.add_argument("--full", action="store_true")
    ap.add_argument("--quality", default="high")
    ap.add_argument("--still", action="store_true", help="prefers-reduced-motion")
    a = ap.parse_args()
    global QUALITY, TAG
    TAG = a.tag
    QUALITY = a.quality
    w, h = map(int, a.size.split("x"))
    os.makedirs("screengrab/hedgerow", exist_ok=True)
    errors = []
    with sync_playwright() as pw:
        b = launch(pw)
        page = b.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce" if a.still else "no-preference").new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        SHOTS[a.shot](page, a.base, a.course)
        path = f"screengrab/hedgerow/{a.tag}-{a.shot}-{a.course}-w{w}.png"
        page.screenshot(path=path, full_page=a.full)
        print(path, page.evaluate("window.__hexBoard3d ? JSON.stringify(window.__hexBoard3d.stats()) : ''"))
        b.close()
    for e in errors:
        print("PAGE ERROR:", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
