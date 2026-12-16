"""Headless check for 12/15 playtest S3: a touch long-press tip survives iOS's pointercancel.

    <venv python with playwright> scripts/e2e/playtest1215_longpress.py --base http://localhost:5240/

WebKit with iPad emulation (NOT a real iPad): synthetic touch PointerEvents on The
Gauntlet's pusher cell: press 700 ms -> tooltip must show; then a pointercancel (what
iOS sends when its own long-press gesture takes over) must NOT close it. Also checks
the host opts out of the iOS callout. HEADLESS ONLY.
"""
import argparse
import sys

from playwright.sync_api import sync_playwright

FIRE = """([type, x, y]) => {
  const el = document.elementFromPoint(x, y);
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch',
    pointerId: 7, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
}"""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5240/")
    ap.add_argument("--browser", default="webkit", choices=["webkit", "chromium"])
    args = ap.parse_args()
    ok = True
    with sync_playwright() as pw:
        bt = getattr(pw, args.browser)
        kw = {}
        if args.browser == "webkit":
            kw = pw.devices["iPad (gen 7) landscape"]
        browser = bt.launch(headless=True)
        page = browser.new_context(**kw).new_page()
        page.goto(f"{args.base}?render=dom#/")
        guest = page.get_by_test_id("guest-signin")
        link = page.get_by_test_id("hotseat-link")
        guest.or_(link).first.wait_for(timeout=30000)
        if guest.is_visible():
            guest.click()
        link.click()
        page.get_by_test_id("board-option-the-gauntlet").click()
        page.get_by_test_id("start-game").click()
        page.get_by_test_id("handoff-ready").click()
        page.get_by_test_id("hand").wait_for(timeout=30000)
        page.wait_for_timeout(600)
        pt = page.evaluate(
            """() => { const b = document.querySelector('[data-testid=board]');
            const r = b.getBoundingClientRect(); const w = b.clientWidth / 12, h = b.clientHeight / 12;
            return { x: r.left + b.clientLeft + 5.5 * w, y: r.top + b.clientTop + 5.5 * h }; }"""
        )
        callout = page.eval_on_selector(
            "[data-testid=board-tooltip-host]", "e => getComputedStyle(e).webkitTouchCallout || getComputedStyle(e).getPropertyValue('-webkit-touch-callout')"
        )
        print(f"{args.browser}: touch-callout on host = {callout!r}")
        page.evaluate(FIRE, ["pointerdown", pt["x"], pt["y"]])
        page.wait_for_timeout(700)
        shown = page.get_by_test_id("board-tooltip").count() > 0
        print(f"tooltip after 700 ms press: {shown}")
        ok &= shown
        page.evaluate(FIRE, ["pointercancel", pt["x"], pt["y"]])
        page.wait_for_timeout(200)
        kept = page.get_by_test_id("board-tooltip").count() > 0
        print(f"tooltip kept after pointercancel: {kept}")
        ok &= kept
        if kept:
            print("text:", page.get_by_test_id("board-tooltip").inner_text().replace("\n", " | "))
        browser.close()
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
