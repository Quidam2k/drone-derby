"""Render the Astra robot game sprites headlessly and save them as PNGs.

Loads scripts/sprites/astra-sprites.html from the Vite dev server, which
renders one transparent 192x192 sprite per seat plus a six-bot "hero" strip
(for review) with three.js. The resulting data URLs are decoded and written to
disk. This replaces the retired Blender sprite render.

Usage (needs `npm run dev` running):
    <venv python with playwright> scripts/e2e/astra_sprites.py --base http://localhost:5173/

Outputs:
    <out>/robot-<i>.png   one per seat, from above (the flat board)
    <out>/portrait-<i>.webp  one per seat, three-quarter view (player cards, TV, winner)
    <hero>                the contact-sheet strip
    <gaits>               (with --gaits) each bot mid-move, four frames apart
"""

import argparse
import base64
import os
import sys

from playwright.sync_api import sync_playwright

from browser import launch


def decode_data_url(data_url: str) -> bytes:
    """Return the raw bytes of a base64 PNG or WebP data URL."""
    header, _, payload = data_url.partition(",")
    if header not in ("data:image/png;base64", "data:image/webp;base64"):
        raise ValueError(f"unexpected data URL header: {header[:40]!r}")
    return base64.b64decode(payload)


def write_file(path: str, data: bytes) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    print(path)


def main() -> int:
    parser = argparse.ArgumentParser(description="Render Astra robot sprites.")
    parser.add_argument("--base", default="http://localhost:5173/")
    parser.add_argument("--out", default="public/robots")
    parser.add_argument("--hero", default="screengrab/astra-wiring/sprite-strip.png")
    parser.add_argument("--gaits", default="", help="also write the gait filmstrip (review only) to this PNG")
    args = parser.parse_args()

    base = args.base if args.base.endswith("/") else args.base + "/"
    url = base + "scripts/sprites/astra-sprites.html"

    problems: list[str] = []

    with sync_playwright() as p:
        browser = launch(p)
        try:
            page = browser.new_page()
            page.on(
                "console",
                lambda msg: problems.append(f"console error: {msg.text}")
                if msg.type == "error"
                else None,
            )
            page.on("pageerror", lambda err: problems.append(f"pageerror: {err}"))

            page.goto(url)
            page.wait_for_function(
                "window.__astraSprites || window.__astraSpritesError", timeout=60000
            )

            error = page.evaluate("window.__astraSpritesError || null")
            if error:
                print(f"Sprite page reported an error: {error}")
                return 1

            result = page.evaluate("window.__astraSprites")

            gaits = None
            if args.gaits:
                page.goto(base + "scripts/sprites/astra-gaits.html")
                page.wait_for_function("window.__astraGaits || window.__astraGaitsError", timeout=60000)
                error = page.evaluate("window.__astraGaitsError || null")
                if error:
                    print(f"Gait page reported an error: {error}")
                    return 1
                gaits = page.evaluate("window.__astraGaits")
        finally:
            browser.close()

    for i, data_url in enumerate(result["sprites"]):
        write_file(os.path.join(args.out, f"robot-{i}.png"), decode_data_url(data_url))
    for i, data_url in enumerate(result["portraits"]):
        write_file(os.path.join(args.out, f"portrait-{i}.webp"), decode_data_url(data_url))
    write_file(args.hero, decode_data_url(result["hero"]))
    if gaits:
        write_file(args.gaits, decode_data_url(gaits))

    if problems:
        print("Page errors were logged:")
        for line in problems:
            print(f"  {line}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
