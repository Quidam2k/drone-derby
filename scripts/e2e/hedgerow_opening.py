"""Times the opening shot and the frames of a real hot-seat Hedgerow game (#8436).

    <venv python with playwright> scripts/e2e/hedgerow_opening.py [--base URL] [--slow 4]

In the real app, as a phone (processor slowed --slow times) and as a 1080p TV:
the opening ends about 4 s after the board appears, at once when a card is tapped, and never
plays after a reload. Then a whole replayed turn, timing every frame. --frames-only skips the
opening checks, to time another build (the live one) the same way.

The slowed processor stands in for a phone's; the graphics card is this PC's own.
HEADLESS ONLY - never opens a window.
"""
import argparse
import json
import sys

from browser import launch
from playwright.sync_api import sync_playwright

SCREENS = {
    "phone": {"viewport": {"width": 390, "height": 844}, "device_scale_factor": 3, "has_touch": True, "is_mobile": True},
    "tv": {"viewport": {"width": 1920, "height": 1080}},
}
# A phone's is quicker: its cards are already up.
LONGEST = {"phone": 3.0, "tv": 5.0}

# Every animation frame: when it came, and how long the page's own work in it took.
WATCH = """(() => {
  const real = window.requestAnimationFrame.bind(window);
  const log = (window.__frames = []);
  let at = 0;
  window.requestAnimationFrame = (cb) => real((t) => {
    const a = performance.now();
    cb(t);
    const work = performance.now() - a;
    if (t === at) log[log.length - 1][1] += work;
    else log.push([t, work]);
    at = t;
  });
  // The board's first frame, and when it next stands still.
  window.__still = () => new Promise((done) => {
    const from = performance.now();
    let since = 0;
    const look = () => {
      const now = performance.now();
      if (window.__hexBoard3d?.settled()) since ||= now;
      else since = 0;
      if (since && now - since > 250) done((since - from) / 1000);
      else if (now - from > 30000) done(-1);
      else setTimeout(look, 20);
    };
    look();
  });
})();"""


def start(page, a, quality):
    page.goto(f"{a.base}?render=3d&quality={quality}#/hex")
    course = page.get_by_test_id(f"hex-course-{a.course}")
    course.wait_for(timeout=60000)
    course.click()
    page.get_by_test_id("surprise-me").click()
    page.get_by_test_id("start-game").click()
    to_board(page)


def to_board(page):
    page.get_by_test_id("handoff-ready").click()
    page.wait_for_function("window.__hexBoard3d", timeout=60000)


def frames(page, a) -> dict:
    """The rest of turn 1, played by filling in cards, then its replay timed frame by frame."""
    for last in (False, True):
        page.get_by_test_id("hand").wait_for(timeout=60000)
        page.get_by_test_id("fill-rest").click()
        page.get_by_test_id("submit-program").click()
        if not last:
            page.get_by_test_id("handoff-ready").click()
    page.get_by_test_id("replay-caption").wait_for(timeout=60000)
    page.wait_for_function("window.__hexBoard3d", timeout=60000)
    page.wait_for_timeout(1500)
    page.evaluate("window.__frames.length = 0")
    page.wait_for_timeout(a.seconds * 1000)
    log = page.evaluate("window.__frames.slice()")
    gaps = sorted(b[0] - x[0] for x, b in zip(log, log[1:]))
    work = sorted(f[1] for f in log)
    at = lambda v, q: round(v[min(len(v) - 1, int(len(v) * q))], 1)
    return {"frames": len(log), "fps": round(1000 * len(gaps) / sum(gaps), 1), "gap ms (half, 95%, worst)": [at(gaps, 0.5), at(gaps, 0.95), at(gaps, 1)],
            "work ms (half, 95%)": [at(work, 0.5), at(work, 0.95)], "drawn": page.evaluate("window.__hexBoard3d.stats()")}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5241/")
    ap.add_argument("--course", default="hedge-garden")
    ap.add_argument("--screens", default="phone,tv")
    ap.add_argument("--slow", type=float, default=4)
    ap.add_argument("--seconds", type=int, default=8)
    ap.add_argument("--frames-only", action="store_true")
    a = ap.parse_args()
    bad = []
    with sync_playwright() as pw:
        browser = launch(pw)

        def fresh(screen):
            page = browser.new_context(**SCREENS[screen]).new_page()
            page.on("pageerror", lambda e: bad.append(f"{screen}: {e}"))
            page.add_init_script(WATCH)
            if screen == "phone":
                page.context.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": a.slow})
            return page

        def check(name, took, limit, least=0.0):
            ok = least <= took <= limit
            print("ok  " if ok else "FAIL", f"{name}: {took:.2f} s", flush=True)
            if not ok:
                bad.append(name)

        for screen in a.screens.split(","):
            quality = "standard" if screen == "phone" else "high"
            page = fresh(screen)
            start(page, a, quality)
            if not a.frames_only:
                check(f"{screen}: opening left alone", page.evaluate("window.__still()"), LONGEST[screen], 1.5)
                page.reload()
                to_board(page)
                check(f"{screen}: after a reload", page.evaluate("window.__still()"), 1.5)
                tapped = fresh(screen)
                start(tapped, a, quality)
                tapped.wait_for_timeout(700)
                card = tapped.get_by_test_id("hand").locator("button").first
                still = tapped.evaluate_handle("(() => { const p = window.__still(); return { p }; })()")
                (card.tap if screen == "phone" else card.click)()
                check(f"{screen}: after a card is touched", still.evaluate("(h) => h.p"), 1.5)
                tapped.context.close()
            print(screen, "replay", json.dumps(frames(page, a)), flush=True)
            page.context.close()
        browser.close()
    for b in bad:
        print("FAILED", b)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
