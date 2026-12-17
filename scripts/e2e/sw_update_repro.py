"""Headless repro for #8234: does an open tab learn about a new build?

Needs two production builds of the app that differ (A = what the tab runs, B =
the newer one), each in its own directory:
    <venv python with playwright> scripts/e2e/sw_update_repro.py \
        --dist-a DIR_A --dist-b DIR_B --label old|new [--shots screengrab/sw-update]
Each build must set `window.__mark` ('A' / 'B') so the script can tell which
JS the tab is running. HEADLESS ONLY. Exit 1 if any scenario fails.

Scenarios (a tab that was ALREADY controlled by the service worker, then B ships):
  S1 untouched   fresh load, nothing touched      -> tab reloads onto B
  S2 touched     player clicked something          -> banner, still on A
  S3 held        hot-seat register filled           -> banner, still on A
"""
import argparse
import functools
import http.server
import os
import shutil
import sys
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def publish(src: str, dst: str) -> None:
    for name in os.listdir(dst):
        p = os.path.join(dst, name)
        shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
    shutil.copytree(src, dst, dirs_exist_ok=True)


def mark(page) -> str:
    return page.evaluate("window.__mark")


def controlled_load(page, url: str) -> None:
    """Load, wait for the SW to control the page, reload so THIS page load starts controlled."""
    page.goto(url)
    page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller", timeout=20000)
    page.reload()
    page.wait_for_function("navigator.serviceWorker.controller && window.__mark", timeout=20000)


def check_for_update(page) -> None:
    page.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dist-a", required=True)
    ap.add_argument("--dist-b", required=True)
    ap.add_argument("--label", required=True)
    ap.add_argument("--shots", default="screengrab/sw-update")
    a = ap.parse_args()
    os.makedirs(a.shots, exist_ok=True)
    serve = tempfile.mkdtemp(prefix="dd-sw-serve-")
    handler = functools.partial(Quiet, directory=serve)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    results = {}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        def scenario(name, prepare, want_banner, want_mark):
            publish(a.dist_a, serve)
            ctx = browser.new_context(viewport={"width": 900, "height": 700})
            page = ctx.new_page()
            controlled_load(page, url)
            prepare(page)
            publish(a.dist_b, serve)
            check_for_update(page)
            time.sleep(4)
            try:
                got = mark(page)
            except Exception:  # mid-navigation
                page.wait_for_function("window.__mark", timeout=10000)
                got = mark(page)
            banner = page.locator(".update-banner").count() > 0
            ok = got == want_mark and banner == want_banner
            results[name] = ok
            print(f"{name}: mark={got} (want {want_mark}) banner={banner} (want {want_banner}) -> {'PASS' if ok else 'FAIL'}", flush=True)
            page.screenshot(path=os.path.join(a.shots, f"{a.label}-{name}.png"))
            if banner and want_mark == "A":
                # The banner's Reload button must actually land on B.
                page.locator(".update-banner button").click()
                page.wait_for_function("window.__mark === 'B'", timeout=15000)
                print(f"{name}: banner Reload -> mark=B", flush=True)
            ctx.close()

        scenario("S1-untouched", lambda pg: None, want_banner=False, want_mark="B")

        scenario("S2-touched", lambda pg: pg.mouse.click(450, 350), want_banner=True, want_mark="A")

        def hold(pg):
            pg.goto(url + "#/hotseat")
            pg.get_by_test_id("start-game").click()
            pg.get_by_test_id("handoff-ready").click()
            pg.get_by_test_id("hand").wait_for(timeout=30000)
            pg.locator(".hand-card").first.click()
            pg.get_by_test_id("register-1").click()

        scenario("S3-held", hold, want_banner=True, want_mark="A")
        browser.close()

    srv.shutdown()
    shutil.rmtree(serve, ignore_errors=True)
    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
