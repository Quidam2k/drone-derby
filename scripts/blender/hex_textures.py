"""Hedgerow Hustle -- the hex board's surface textures, generated in Blender.

Run headless (never opens a window, never renders):

    blender --background --python scripts/blender/hex_textures.py -- --out-dir public/textures/hex

(or `npm run art:hex-textures`.)

Each texture is a NEAR-WHITE detail pass, not a colour. hexScene.ts puts it
on the tile material and the tile's rule colour (hexBoardShared.tileLook)
multiplies in through the instance colour -- so a belt is still belt-brown, a
pit still black, water still blue, and the texture only adds grain. That is
the legibility contract: art may never hide a rule.

The cap of a three.js hex prism maps the texture's inscribed circle onto the
hex, so a texture does not need to tile; the board rotates each instance by a
multiple of 60 degrees (a hex is symmetric under that) to break repetition.

    grass   meadow floor, flags, wrenches: blades and clover speckle
    dirt    ant trails (belts), spawn burrows, trapdoors: packed earth, pebbles
    water   streams and whirlpools: ripple bands and glints
    stone   gears, read as millstones: radial dressing grooves and rings
    moss    everything else: soft mottled ground
    earth   the soil under the board, seen between and beside the hexes

Deterministic: numpy's seeded generator only, no clock.
"""

import bpy
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import arg  # noqa: E402

OUT_DIR = arg('--out-dir', 'public/textures/hex')
N = int(arg('--size', '192'))

yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N


def fbm(x, y, seed):
    """Tiling value noise from summed sines with seeded phases."""
    r = np.random.default_rng(seed)
    v = np.zeros_like(x)
    for f, a in ((2, 0.5), (5, 0.27), (11, 0.15), (23, 0.08), (47, 0.04)):
        px, py = r.random(2)
        v += a * np.sin((x * f + px) * 2 * np.pi) * np.sin((y * f + py) * 2 * np.pi)
    return v


def stamp_line(img, x0, y0, x1, y1, delta, width=1):
    n = int(max(abs(x1 - x0), abs(y1 - y0)) * N) + 2
    for t in np.linspace(0, 1, n):
        px = int((x0 + (x1 - x0) * t) * N) % N
        py = int((y0 + (y1 - y0) * t) * N) % N
        img[py:py + width, px:px + width] += delta * (1 - 0.5 * t)


def stamp_disc(img, cx, cy, r, delta):
    d = np.sqrt(((xx - cx + 0.5) % 1 - 0.5) ** 2 + ((yy - cy + 0.5) % 1 - 0.5) ** 2)
    img += delta * np.clip(1 - d / r, 0, 1) ** 0.6


def grass():
    rng = np.random.default_rng(11)
    lum = 0.88 + fbm(xx, yy, 1) * 0.14
    blades = np.zeros_like(lum)
    for _ in range(1400):
        x, y = rng.random(2)
        a = rng.normal(0, 0.45)
        ln = rng.uniform(0.025, 0.06)
        stamp_line(blades, x, y, x + np.sin(a) * ln, y - np.cos(a) * ln, rng.choice([0.2, -0.17]))
    lum = lum + blades
    # Clover speckle: a few soft pale dots.
    for _ in range(18):
        stamp_disc(lum, *rng.random(2), 0.018, 0.08)
    # Warm the highlights, cool the shadows, so the green tint gets some life.
    return np.stack([lum * 1.02, lum, lum * 0.86 + 0.08], axis=-1)


def dirt():
    rng = np.random.default_rng(23)
    lum = 0.86 + fbm(xx, yy, 2) * 0.14
    for _ in range(90):
        cx, cy = rng.random(2)
        r = rng.uniform(0.008, 0.022)
        stamp_disc(lum, cx, cy, r * 1.4, -0.08)
        stamp_disc(lum, cx, cy, r, 0.16)
    lum += (np.random.default_rng(5).random(lum.shape) - 0.5) * 0.06
    return np.stack([lum, lum * 0.97, lum * 0.92], axis=-1)


def water():
    n = fbm(xx, yy, 3)
    bands = np.sin((yy * 9 + n * 1.4) * 2 * np.pi)
    lum = 0.84 + n * 0.05 + np.clip(bands - 0.75, 0, 1) * 0.6
    rng = np.random.default_rng(31)
    for _ in range(30):
        stamp_disc(lum, *rng.random(2), 0.01, 0.18)
    return np.stack([lum * 0.95, lum, lum * 1.03], axis=-1)


def stone():
    dx, dy = xx - 0.5, yy - 0.5
    r = np.sqrt(dx * dx + dy * dy)
    a = np.arctan2(dy, dx)
    n = fbm(xx, yy, 4)
    # Millstone dressing: radial furrows in a few sectors, and an eye ring.
    furrow = np.abs(np.sin(a * 10 + r * 6)) ** 6
    ring = np.exp(-((r - 0.1) / 0.012) ** 2) + np.exp(-((r - 0.42) / 0.01) ** 2)
    lum = 0.9 + n * 0.07 - furrow * 0.16 * (r > 0.12) - ring * 0.25
    lum += (np.random.default_rng(6).random(lum.shape) - 0.5) * 0.08
    return np.stack([lum, lum, lum * 0.97], axis=-1)


def moss():
    lum = 0.88 + fbm(xx, yy, 7) * 0.14 + fbm(xx * 3 % 1, yy * 3 % 1, 8) * 0.04
    return np.stack([lum, lum, lum * 0.94], axis=-1)


def earth():
    rng = np.random.default_rng(41)
    lum = 0.8 + fbm(xx, yy, 9) * 0.12
    for _ in range(60):
        stamp_disc(lum, *rng.random(2), rng.uniform(0.006, 0.016), 0.14)
    roots = np.zeros_like(lum)
    for _ in range(14):
        x, y = rng.random(2)
        for _ in range(5):
            a = rng.uniform(0, 2 * np.pi)
            nx, ny = x + np.cos(a) * 0.05, y + np.sin(a) * 0.05
            stamp_line(roots, x, y, nx, ny, -0.12, width=2)
            x, y = nx, ny
    lum += roots
    return np.stack([lum, lum * 0.93, lum * 0.85], axis=-1)


def save(name, rgb):
    rgb = np.clip(rgb, 0, 1).astype(np.float32)
    img = bpy.data.images.new(name, N, N, alpha=False)
    img.colorspace_settings.name = 'sRGB'
    px = np.ones((N, N, 4), dtype=np.float32)
    px[:, :, :3] = rgb
    img.pixels.foreach_set(px.ravel())
    out = os.path.join(OUT_DIR, name + '.png')
    out = out if os.path.isabs(out) else os.path.join(os.getcwd(), out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    img.filepath_raw = out
    img.file_format = 'PNG'
    img.save()
    print('HH_WROTE %s' % out)


for name, make in (('grass', grass), ('dirt', dirt), ('water', water), ('stone', stone),
                   ('moss', moss), ('earth', earth)):
    save(name, make())
