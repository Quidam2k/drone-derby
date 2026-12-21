"""Lobby input latency on a slow laptop (#8406): click-to-focus and keystrokes.

    <venv python with playwright> scripts/e2e/lobby_perf.py --base URL [--cpu 6] [--runs 3]

Signs in as a guest, throttles the CPU through CDP (6x ~ an ordinary laptop
on battery), then uses the browser's Event Timing API to read how long each
interaction took from input to the next paint (the same number INP uses):
  - clicking into the "Watch on a TV" code box (pointerdown/click)
  - typing 8 characters into it, and into the name box (keydown/keypress)
Also prints the lobby's DOM element count. HEADLESS ONLY - never a window.
"""
import argparse
import statistics
import sys

from playwright.sync_api import sync_playwright

OBSERVE = """
() => {
  window.__ev = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) window.__ev.push({ name: e.name, dur: e.duration });
  }).observe({ type: 'event', durationThreshold: 16, buffered: false });
}
"""


def take(page):
    page.wait_for_timeout(600)  # let the observer flush
    ev = page.evaluate("() => { const e = window.__ev; window.__ev = []; return e; }")
    return ev


def worst(ev, names):
    durs = [e["dur"] for e in ev if e["name"] in names]
    return max(durs) if durs else 0.0


def keys(ev):
    return [e["dur"] for e in ev if e["name"] in ("keydown", "keypress", "keyup", "beforeinput", "input")]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5173/")
    ap.add_argument("--cpu", type=float, default=6)
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--kind", default="classic", choices=["classic", "hex"])
    ap.add_argument("--inject-css", default="", help="A/B experiments: CSS added after load")
    args = ap.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
        ctx = browser.new_context(viewport={"width": 1366, "height": 768})
        page = ctx.new_page()
        page.goto(f"{args.base}?render=dom#/")
        guest = page.get_by_test_id("guest-signin")
        create = page.get_by_test_id("create-game")
        guest.or_(create).first.wait_for(timeout=60000)
        if guest.is_visible():
            guest.click()
        create.wait_for(timeout=60000)
        page.get_by_test_id(f"game-kind-{args.kind}").click()
        page.wait_for_timeout(1500)
        if args.inject_css:
            page.add_style_tag(content=args.inject_css)
            page.wait_for_timeout(500)
        nodes = page.evaluate("document.getElementsByTagName('*').length")
        cdp = ctx.new_cdp_session(page)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": args.cpu})
        page.evaluate(OBSERVE)
        tv = page.get_by_test_id("tv-code-input")
        name = page.get_by_test_id("lobby-name")
        clicks, tv_keys, name_keys = [], [], []
        for _ in range(args.runs):
            page.get_by_role("heading", name="Your games").click()  # blur
            take(page)
            tv.click()
            clicks.append(worst(take(page), ("pointerdown", "pointerup", "mousedown", "mouseup", "click")))
            tv.fill("")
            take(page)
            tv.press_sequentially("abcd1234", delay=120)
            tv_keys += keys(take(page))
            if args.kind == "classic":
                name.click()
                name.fill("")
                take(page)
                name.press_sequentially("Pilotxyz", delay=120)
                name_keys += keys(take(page))
        print(f"cpu x{args.cpu}  kind={args.kind}  DOM elements={nodes}")
        print(f"click->focus TV box, worst event per click (ms): {[round(c) for c in clicks]}")
        for label, ks in (("TV box", tv_keys), ("name box", name_keys)):
            if ks:
                print(f"keystrokes {label}: n>16ms={len(ks)} median={statistics.median(ks):.0f} max={max(ks):.0f} ms")
            else:
                print(f"keystrokes {label}: none over 16 ms")
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
