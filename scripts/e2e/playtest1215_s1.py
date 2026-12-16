"""Headless check for the 12/15 playtest S1 fixes (ask #8182).

    <venv python with playwright> scripts/e2e/playtest1215_s1.py --base http://localhost:5240/

1. Normal load: the boot fallback stays hidden.
2. Main bundle blocked: the "Tap to reload" fallback appears right away.
3. Online game created from a localhost page: the invite box warns that the
   link only works on this computer.

HEADLESS ONLY - never opens a window. Step 3 writes one guest game to the
backend the page points at (the local dev deployment for a localhost base).
"""
import argparse
import sys

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5240/")
    args = ap.parse_args()
    ok = True
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)

        page = browser.new_context().new_page()
        page.goto(args.base)
        page.wait_for_timeout(9000)
        shown = page.eval_on_selector("#boot-fallback", "e => getComputedStyle(e).display")
        print(f"normal load: fallback display={shown}")
        ok &= shown == "none"

        page = browser.new_context().new_page()
        page.route("**/src/main.tsx*", lambda r: r.abort())
        page.route("**/assets/index-*.js", lambda r: r.abort())
        page.goto(args.base)
        page.wait_for_timeout(1500)
        shown = page.eval_on_selector("#boot-fallback", "e => getComputedStyle(e).display")
        print(f"bundle blocked: fallback display={shown}")
        ok &= shown == "flex"

        page = browser.new_context().new_page()
        page.goto(args.base)
        guest = page.get_by_test_id("guest-signin")
        create = page.get_by_test_id("create-game")
        guest.or_(create).first.wait_for(timeout=30000)
        if guest.is_visible():
            guest.click()
        create.wait_for(timeout=30000)
        create.click()
        page.get_by_test_id("invite-code").wait_for(timeout=30000)
        warned = page.get_by_test_id("invite-local-warning").is_visible()
        print(f"localhost invite warning visible={warned}")
        page.screenshot(path="screengrab/playtest-1215/s1-invite-local.png")
        ok &= warned
        browser.close()
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
