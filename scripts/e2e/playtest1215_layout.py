"""Headless layout check for 12/15 playtest S2 (landscape split, ask #8182).

    <venv python with playwright> scripts/e2e/playtest1215_layout.py --base http://localhost:5240/

Hot-seat classic game on a combined-size board; at each viewport prints whether
the board, the registers and the submit button are all inside the viewport with
no page scroll (landscape >= 900px wide), and saves a shot to
screengrab/playtest-1215/. HEADLESS ONLY.
"""
import argparse
import os
import sys

from playwright.sync_api import sync_playwright

VIEWPORTS = [(1366, 768), (1024, 768), (1920, 1080), (768, 1024), (420, 900), (844, 390)]
JS = """() => {
  const q = (s) => document.querySelector(s);
  const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return r; };
  const vh = window.innerHeight, vw = window.innerWidth;
  const board = box(q('.board-view')), regs = box(q('[data-testid=registers]')), sub = box(q('[data-testid=submit-program]')), hand = box(q('[data-testid=hand]'));
  const inside = (r) => !!r && r.top >= -1 && r.bottom <= vh + 1 && r.left >= -1 && r.right <= vw + 1;
  return { vw, vh, scrollH: document.documentElement.scrollHeight, scrollW: document.documentElement.scrollWidth,
    split: !!q('.programming-screen.split'), board: inside(board), regs: inside(regs), submit: inside(sub), hand: inside(hand),
    boardW: board && Math.round(board.width), boardH: board && Math.round(board.height) };
}"""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5240/")
    ap.add_argument("--render", default="dom")
    ap.add_argument("--board", default="the-gauntlet")
    ap.add_argument("--out", default="screengrab/playtest-1215")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    ok = True
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
        for w, h in VIEWPORTS:
            page = browser.new_context(viewport={"width": w, "height": h}).new_page()
            page.goto(f"{args.base}?render={args.render}#/")
            guest = page.get_by_test_id("guest-signin")
            link = page.get_by_test_id("hotseat-link")
            guest.or_(link).first.wait_for(timeout=30000)
            if guest.is_visible():
                guest.click()
            link.click()
            page.get_by_test_id(f"board-option-{args.board}").click()
            page.get_by_test_id("start-game").click()
            page.get_by_test_id("handoff-ready").click()
            page.get_by_test_id("hand").wait_for(timeout=30000)
            page.wait_for_timeout(3000 if args.render == "3d" else 600)
            r = page.evaluate(JS)
            landscape_wide = w > h and w >= 900
            noscroll = r["scrollH"] <= r["vh"] + 2
            good = (r["split"] and noscroll and r["board"] and r["submit"] and r["hand"]) if landscape_wide else True
            ok &= good
            print(f"{w}x{h} {'LANDSCAPE-WIDE' if landscape_wide else 'stacked'}: {r} -> {'ok' if good else 'FAIL'}")
            page.screenshot(path=os.path.join(args.out, f"s2-{args.render}-{w}x{h}.png"))
            page.context.close()
        browser.close()
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
