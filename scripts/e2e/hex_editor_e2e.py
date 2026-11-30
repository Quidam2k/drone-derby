"""Headless Hedgerow Hustle course-editor e2e (H5b-1): build a course, test play it.

Run against a dev server (no backend needed - the editor keeps a local draft):
    npx vite --port 5199 --strictPort
    <venv python with playwright> scripts/e2e/hex_editor_e2e.py [--base URL]

It opens #/hex/editor on a fresh 12 x 10 slab, checks the course is not yet
playable, then paints two spawns and a flag, walls one side of a hex (picked by
where the click lands inside the hex), drags a belt across three hexes (one
undo step), removes a hex and paints it back, and watches the validation panel
go green. Test play must land on the hot-seat setup with the "Editor draft"
card selected; a two-player race on it plays one full turn.

--online (H5b-2) also needs dev Convex (`npx convex dev --once`, never prod): it
saves a course online, reloads #/hex/editor/<id>, re-saves to the same id, checks
the classic editor and myBoards never see it, picks it in hot-seat, creates an
online game on it, and asks the server directly to refuse a classic game on it,
a saved+starter course at once, and another player's use of the private course.

HEADLESS ONLY - never opens a window. Screenshots land in screengrab/hex-editor/.
Exits non-zero on the first failed step.
"""
import argparse
import json
import math
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

VIEW = {"width": 1280, "height": 900}
DRAFT_KEY = "hedgerow.editorDraft"
GAME_KEY = "hh-hotseat"
NAME = "E2E Glade"


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def fail(msg: str) -> None:
    log(f"FAIL: {msg}")
    sys.exit(1)


def slab(col: int, row: int) -> tuple:
    """Odd-q offset -> axial (board.ts slabHex)."""
    return col, row - col // 2


def draft(page) -> dict:
    page.wait_for_timeout(600)  # the draft is saved 400 ms after the last edit
    raw = page.evaluate(f"() => localStorage.getItem('{DRAFT_KEY}')")
    if not raw:
        fail("no editor draft in localStorage")
    return json.loads(raw)["board"]


def cell(page, q: int, r: int):
    return page.locator(f"[data-testid=hex-board-svg] g[data-q='{q}'][data-r='{r}'][data-kind]")


def centre(page, q: int, r: int) -> tuple:
    # The palette makes the page taller than the window: bring the hex on screen first.
    cell(page, q, r).scroll_into_view_if_needed()
    box = cell(page, q, r).bounding_box()
    if not box:
        fail(f"hex ({q},{r}) is not on screen")
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, box["height"]


def click_hex(page, q: int, r: int) -> None:
    x, y, _ = centre(page, q, r)
    page.mouse.click(x, y)


def click_side(page, q: int, r: int, side: int) -> None:
    """Click inside hex (q,r), most of the way towards its side `side` (0 = north, clockwise)."""
    x, y, h = centre(page, q, r)
    a = math.radians(side * 60)
    page.mouse.click(x + math.sin(a) * h * 0.35, y - math.cos(a) * h * 0.35)


def tool(page, tool_id: str) -> None:
    page.get_by_test_id(f"tool-{tool_id}").click()


def run(browser, base: str, out: str) -> None:
    ctx = browser.new_context(viewport=VIEW)
    page = ctx.new_page()
    errors: list = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("dialog", lambda d: d.accept())
    page.goto(f"{base}?render=dom#/hex")
    page.evaluate("() => localStorage.clear()")

    # The hot-seat setup links to the editor.
    page.reload()
    page.get_by_test_id("hex-build-course").click()
    page.get_by_test_id("hex-board-svg").wait_for(timeout=30000)
    if page.get_by_test_id("validation-ok").count():
        fail("an empty slab already reads as playable")
    if not page.get_by_test_id("hex-test-play").is_disabled():
        fail("Test play is enabled on a course with errors")
    page.get_by_test_id("board-name").fill(NAME)

    # Two spawns (auto-numbered) and a flag.
    tool(page, "spawn")
    s1, s2, flag = slab(2, 8), slab(4, 8), slab(7, 2)
    click_hex(page, *s1)
    click_hex(page, *s2)
    tool(page, "checkpoint")
    click_hex(page, *flag)
    b = draft(page)
    got = {k: t for k, t in b["cells"].items() if t["kind"] != "floor"}
    want = {f"{s1[0]},{s1[1]}": {"kind": "spawn", "n": 1}, f"{s2[0]},{s2[1]}": {"kind": "spawn", "n": 2},
            f"{flag[0]},{flag[1]}": {"kind": "checkpoint", "n": 1}}
    if got != want:
        fail(f"after painting spawns + flag the draft has {got}")
    page.get_by_test_id("validation-ok").wait_for(timeout=5000)
    log("spawns + flag painted, validation green")

    # A wall: the side comes from where in the hex the click lands.
    tool(page, "wall")
    wq, wr = slab(5, 5)
    for side in (1, 4):
        click_side(page, wq, wr, side)
    walls = sorted((w["q"], w["r"], w["side"]) for w in draft(page)["walls"])
    if walls != [(wq, wr, 1), (wq, wr, 4)]:
        fail(f"walls after clicking sides 1 and 4 of ({wq},{wr}): {walls}")
    click_side(page, wq, wr, 4)  # again: removes it
    walls = [(w["q"], w["r"], w["side"]) for w in draft(page)["walls"]]
    if walls != [(wq, wr, 1)]:
        fail(f"clicking side 4 again should remove that wall; walls now {walls}")
    log(f"wall placed on side 1 of ({wq},{wr}); side 4 toggled on and off")

    # A belt dragged across three hexes, facing south (3): one undo step.
    tool(page, "conveyor")
    page.get_by_test_id("facing-3").click()
    belt = [slab(9, r) for r in (4, 5, 6)]
    x0, y0, _ = centre(page, *belt[0])
    page.mouse.move(x0, y0)
    page.mouse.down()
    for q, r in belt[1:]:
        x, y, _ = centre(page, q, r)
        page.mouse.move(x, y, steps=6)
    page.mouse.up()
    belts = sorted(k for k, t in draft(page)["cells"].items() if t == {"kind": "conveyor", "dir": 3, "express": False})
    if belts != sorted(f"{q},{r}" for q, r in belt):
        fail(f"drag-painted belts: {belts}")
    page.keyboard.press("Control+z")
    if any(t["kind"] == "conveyor" for t in draft(page)["cells"].values()):
        fail("one undo did not take back the whole belt stroke")
    page.keyboard.press("Control+y")
    if sum(t["kind"] == "conveyor" for t in draft(page)["cells"].values()) != 3:
        fail("redo did not bring the belt back")
    log("belt stroke painted, undone and redone as one step")

    # Remove a hex, then paint it back as a pit.
    hq, hr = slab(11, 0)
    tool(page, "eraseHex")
    click_hex(page, hq, hr)
    if f"{hq},{hr}" in draft(page)["cells"]:
        fail("Remove hex left the cell on the board")
    if cell(page, hq, hr).get_attribute("data-kind") != "hole":
        fail("the removed hex is not drawn as a hole")
    tool(page, "pit")
    click_hex(page, hq, hr)
    if draft(page)["cells"].get(f"{hq},{hr}") != {"kind": "pit"}:
        fail("painting a pit on the hole did not bring the hex back")
    log("hex removed and painted back as a pit")

    page.get_by_test_id("validation-ok").wait_for(timeout=5000)
    page.screenshot(path=os.path.join(out, "editor.png"))

    # A malformed import is refused and leaves the draft alone (it would crash the board).
    before = draft(page)
    bad = {"name": "bad", "cells": {"0,0": {"kind": "trapdoor"}}, "walls": []}
    page.get_by_test_id("hex-import-file").set_input_files(
        files=[{"name": "bad.hex.json", "mimeType": "application/json", "buffer": json.dumps(bad).encode()}])
    page.get_by_text("Not a playable course").wait_for(timeout=5000)
    if draft(page) != before:
        fail("a refused import still changed the draft")
    log("malformed import refused")

    # Test play: hot-seat setup with the draft preselected.
    page.get_by_test_id("hex-test-play").click()
    page.get_by_test_id("hex-course-draft").wait_for(timeout=15000)
    if page.get_by_test_id("hex-course-draft").get_attribute("aria-checked") != "true":
        fail("Test play did not preselect the editor draft")
    for i in range(2):
        page.get_by_test_id(f"name-{i}").fill(f"P{i + 1}")
    page.get_by_test_id("seat-racer-0").click()
    page.get_by_test_id("racer-pick-hare").click()
    page.get_by_test_id("surprise-me").click()
    page.screenshot(path=os.path.join(out, "setup.png"))
    page.get_by_test_id("start-game").click()
    game = json.loads(page.evaluate(f"() => localStorage.getItem('{GAME_KEY}')"))["game"]
    if game["board"]["name"] != NAME:
        fail(f"the race started on {game['board']['name']!r}, not the draft")
    if [r["pos"] for r in game["racers"]] != [{"q": s1[0], "r": s1[1]}, {"q": s2[0], "r": s2[1]}]:
        fail(f"racers did not start on the draft's spawns: {[r['pos'] for r in game['racers']]}")
    for _ in range(2):
        page.get_by_test_id("handoff-ready").click()
        page.get_by_test_id("hand").wait_for(timeout=30000)
        page.get_by_test_id("fill-rest").click()
        page.get_by_test_id("submit-program").click()
    page.get_by_test_id("replay-caption").wait_for(timeout=30000)
    page.get_by_test_id("skip-to-end").click()
    page.wait_for_timeout(600)
    page.screenshot(path=os.path.join(out, "replay.png"))
    page.get_by_test_id("replay-continue").click()
    turn = json.loads(page.evaluate(f"() => localStorage.getItem('{GAME_KEY}')"))["game"]["turn"]
    if turn != 2:
        fail(f"after one played turn the game is on turn {turn}")
    log("test play: one turn played on the draft")
    if errors:
        fail(f"page errors: {errors[:5]}")
    ctx.close()


SAVED = {
    "name": "E2E Saved Glade",
    "cells": {"0,0": {"kind": "spawn", "n": 1}, "1,0": {"kind": "spawn", "n": 2},
              "2,0": {"kind": "floor"}, "3,0": {"kind": "checkpoint", "n": 1}, "2,1": {"kind": "floor"}},
    "walls": [],
}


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


def refused(res: dict, needle: str) -> bool:
    return res.get("status") == "error" and needle in res.get("errorMessage", "")


def run_online(browser, base: str, out: str, api: str) -> None:
    """H5b-2: Save online, reopen at #/hex/editor/<id>, pick it in hot-seat and online."""
    ctx = browser.new_context(viewport=VIEW)
    page = ctx.new_page()
    errors: list = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(f"{base}?render=dom#/hex/editor")
    page.evaluate("() => localStorage.clear()")
    page.reload()
    page.get_by_test_id("hex-import-file").set_input_files(
        files=[{"name": "saved.hex.json", "mimeType": "application/json", "buffer": json.dumps(SAVED).encode()}])
    page.get_by_test_id("validation-ok").wait_for(timeout=5000)

    # First save signs in anonymously, mints an id and moves the URL.
    page.get_by_test_id("hex-save-online").click()
    page.wait_for_function("() => /^#\\/hex\\/editor\\/[a-z0-9]+$/.test(location.hash)", timeout=30000)
    # (No "Saved" note to wait for: the new route remounts the editor, as in classic.)
    board_id = page.evaluate("() => location.hash.split('/').pop()")
    log(f"saved online as {board_id}")

    # Reload with the local draft gone: the course comes back from the server.
    page.evaluate(f"() => localStorage.removeItem('{DRAFT_KEY}')")
    page.reload()
    page.wait_for_function(
        f"() => document.querySelector('[data-testid=board-name]')?.value === {json.dumps(SAVED['name'])}",
        timeout=30000)
    if len(draft(page)["cells"]) != len(SAVED["cells"]):
        fail("the reloaded course does not match the saved one")
    log("reload restored the course from the server")

    # Edit and save again: same id, server copy updated.
    renamed = SAVED["name"] + " II"
    page.get_by_test_id("board-name").fill(renamed)
    if page.get_by_test_id("hex-save-online").inner_text().strip() != "Save":
        fail("a cloud course's button should read Save")
    page.get_by_test_id("hex-save-online").click()
    page.get_by_text("Saved ✓").wait_for(timeout=10000)
    if page.evaluate("() => location.hash.split('/').pop()") != board_id:
        fail("a second save moved to a new id")
    got = call(page, api, "query", "boards:get", {"boardId": board_id, "gameKind": "hex"})["value"]
    if not got or got["name"] != renamed:
        fail(f"server copy after re-save: {got}")
    mine_hex = call(page, api, "query", "boards:myBoards", {"gameKind": "hex"})["value"]
    mine_classic = call(page, api, "query", "boards:myBoards", {})["value"]
    if board_id not in [b["boardId"] for b in mine_hex] or board_id in [b["boardId"] for b in mine_classic]:
        fail("the hex course is missing from myBoards(hex) or leaks into the classic list")
    if call(page, api, "query", "boards:get", {"boardId": board_id})["value"] is not None:
        fail("classic boards.get returned a hex course")
    page.screenshot(path=os.path.join(out, "online-editor.png"))
    log("re-save kept the id; kinds stay apart in myBoards/get")

    # Off to the local draft, a different course in it, then back: the saved
    # course must reload rather than show (and later save over it) the draft.
    page.goto(f"{base}?render=dom#/hex/editor")
    other_course = dict(SAVED, name="E2E Other Draft")
    page.get_by_test_id("hex-import-file").set_input_files(
        files=[{"name": "o.hex.json", "mimeType": "application/json", "buffer": json.dumps(other_course).encode()}])
    page.wait_for_function("() => document.querySelector('[data-testid=board-name]')?.value === 'E2E Other Draft'")
    page.go_back()
    page.wait_for_function(
        f"() => document.querySelector('[data-testid=board-name]')?.value === {json.dumps(renamed)}", timeout=30000)
    log("back to the saved course reloads it over the other draft")

    # The classic editor never opens it.
    page.goto(f"{base}?render=dom#/editor/{board_id}")
    page.get_by_text("wasn't found").wait_for(timeout=20000)
    log("classic #/editor/<id> says not found")

    # Hot-seat offers it as "mine".
    page.goto(f"{base}?render=dom#/hex")
    page.reload()
    card = page.get_by_test_id(f"hex-course-custom:{board_id}")
    card.wait_for(timeout=20000)
    if "mine" not in card.inner_text():
        fail("the saved course card has no 'mine' badge")
    card.click()
    if card.get_attribute("aria-checked") != "true":
        fail("the saved course could not be picked in hot-seat")
    log("hot-seat picker offers the saved course")

    # Online: create a game on it from the lobby.
    page.goto(f"{base}?render=dom#/")
    page.get_by_test_id("lobby-name").fill("Ann")
    page.get_by_test_id("game-kind-hex").click()
    if page.get_by_test_id("hex-course-draft").count():
        fail("the online create card offers the unsaved draft")
    page.get_by_test_id(f"hex-course-custom:{board_id}").click()
    page.get_by_test_id("hex-create-note").get_by_text(renamed).wait_for(timeout=5000)
    page.get_by_test_id("create-game").click()
    page.get_by_test_id("invite-code").wait_for(timeout=20000)
    game_id = page.evaluate("() => location.hash.split('/').pop()")
    game = call(page, api, "query", "games:game", {"gameId": game_id})["value"]
    if game["board"]["name"] != renamed or game["gameKind"] != "hex":
        fail(f"the online game is on {game['board']['name']!r} ({game['gameKind']})")
    page.screenshot(path=os.path.join(out, "online-lobby.png"))
    log("online game created on the saved course")

    # The server keeps the kinds apart, asked directly.
    classic = call(page, api, "mutation", "games:createGame", {"name": "Ann", "boardId": board_id})
    if not refused(classic, "Hedgerow Hustle course"):
        fail(f"classic createGame accepted a hex course: {classic}")
    both = call(page, api, "mutation", "games:createGame",
                {"name": "Ann", "gameKind": "hex", "boardId": board_id, "hexCourse": "ant-trails"})
    if not refused(both, "Pick one"):
        fail(f"createGame accepted a saved course AND a starter course: {both}")

    # Someone else cannot play (or open) the private course.
    other = browser.new_context(viewport=VIEW).new_page()
    other.goto(f"{base}?render=dom#/")
    other.get_by_test_id("guest-signin").click()
    other.get_by_test_id("lobby-name").wait_for(timeout=20000)
    theirs = call(other, api, "mutation", "games:createGame", {"name": "Bo", "gameKind": "hex", "boardId": board_id})
    if not refused(theirs, "Course not found"):
        fail(f"another player played a private hex course: {theirs}")
    if call(other, api, "query", "boards:get", {"boardId": board_id, "gameKind": "hex"})["value"] is not None:
        fail("another player could read a private hex course")
    log("server refused: classic on a hex course, course+starter, someone else's private course")
    if errors:
        fail(f"page errors: {errors[:5]}")
    ctx.close()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5199/")
    ap.add_argument("--out", default="screengrab/hex-editor")
    ap.add_argument("--online", action="store_true", help="also save online against DEV Convex (.env.local)")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
        run(browser, args.base, args.out)
        if args.online:
            run_online(browser, args.base, args.out, convex_url())
        browser.close()
    log("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
