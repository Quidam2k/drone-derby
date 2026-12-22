"""Bakes the derby deck's plate atlas (#8435): 8x8 worn steel plates of 256 px.

    <venv python with numpy, scipy, PIL> scripts/art/deck_plates.py

public/textures/derby/deck-color.webp   colour as painted (sRGB)
public/textures/derby/deck-relief.webp  R,G = slope across and down, B = roughness, all linear

Each plate is a height map first; its slopes, edge wear and grime all come from
that one height, so light, dirt and bare metal agree about where the rivets are.
No arrows, digits or hazard stripes: on a board those mean something.
"""
import os

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

N, S = 8, 256
OUT = os.path.join(os.path.dirname(__file__), "../../public/textures/derby")
rng = np.random.default_rng(8435)
V, U = np.mgrid[0:S, 0:S] / (S - 1)


def noise(scale, octaves=4, stretch=(1, 1)):
    out = np.zeros((S, S))
    amp = 1.0
    for o in range(octaves):
        g = rng.standard_normal((S, S))
        s = scale / 2**o
        f = gaussian_filter(g, (max(0.4, s * stretch[0]), max(0.4, s * stretch[1])), mode="wrap")
        out += amp * f / (f.std() + 1e-9)
        amp *= 0.55
    return out / 1.4


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def box(x0, y0, x1, y1, soft=0.012):
    """1 inside a rounded panel, 0 outside, with a bevel."""
    d = np.minimum(np.minimum(U - x0, x1 - U), np.minimum(V - y0, y1 - V))
    return step(0, soft, d)


def rivets(h, points, r=0.022, tall=0.5):
    for x, y in points:
        d = np.hypot(U - x, V - y)
        h += tall * np.sqrt(np.clip(1 - (d / r) ** 2, 0, 1))
        h -= 0.25 * step(r * 1.5, r * 1.05, d) * (d > r)
    return h


CORNERS = [(a, b) for a in (0.1, 0.9) for b in (0.1, 0.9)]


def plain(h):
    return rivets(h, CORNERS)


def halves(h):
    h *= 1 - 0.8 * step(0.012, 0.004, abs(U - 0.5))
    return rivets(h, [(x, y) for x in (0.1, 0.43, 0.57, 0.9) for y in (0.1, 0.9)])


def tread(h):
    p = 11
    a, b = (U + V) * p, (U - V) * p
    cell = np.floor(a) + np.floor(b)
    fa, fb = abs(a % 1 - 0.5), abs(b % 1 - 0.5)
    bar = np.where(cell % 2 == 0, step(0.42, 0.3, fa) * step(0.17, 0.08, fb), step(0.42, 0.3, fb) * step(0.17, 0.08, fa))
    return h + 0.3 * bar * box(0.07, 0.07, 0.93, 0.93)


def vent(h):
    inside = box(0.2, 0.2, 0.8, 0.8)
    slot = step(0.28, 0.36, abs((V * 11) % 1 - 0.5) + 0.0)
    return rivets(h - 0.95 * inside * (1 - slot) + 0.15 * (box(0.17, 0.17, 0.83, 0.83) - inside), CORNERS)


def patch(h):
    x, y = rng.uniform(0.2, 0.4, 2)
    w, t = rng.uniform(0.35, 0.45, 2)
    b = box(x, y, x + w, y + t)
    seam = b * (1 - box(x + 0.015, y + 0.015, x + w - 0.015, y + t - 0.015))
    return rivets(h + 0.35 * b + seam * 0.35 * (0.6 + 0.4 * np.sin((U + V) * 260)), CORNERS)


def trench(h):
    lid = box(-0.1, 0.36, 1.1, 0.64)
    h = h - 0.7 * (box(-0.1, 0.345, 1.1, 0.655) - lid)
    return rivets(h, CORNERS + [(x, y) for x in (0.12, 0.37, 0.63, 0.88) for y in (0.41, 0.59)], 0.016)


def hatch(h):
    d = np.hypot(U - 0.5, V - 0.5)
    h = h - 0.8 * step(0.02, 0.008, abs(d - 0.3)) + 0.2 * step(0.3, 0.29, d)
    ring = [(0.5 + 0.25 * np.cos(t), 0.5 + 0.25 * np.sin(t)) for t in np.arange(8) * np.pi / 4]
    return rivets(h, CORNERS + ring, 0.018)


# Mostly quiet plates; the odd ones are what stops the floor reading as a pattern.
MIX = [plain] * 26 + [halves] * 12 + [tread] * 10 + [patch] * 6 + [vent] * 3 + [trench] * 4 + [hatch] * 3
rng.shuffle(MIX)

# Dark graphite paint in a few neighbouring greys, a little warm so the blue hall doesn't own it.
PAINT = np.array([[62, 63, 67], [70, 69, 69], [54, 57, 62], [77, 73, 70], [65, 61, 59]]) / 255
BARE = np.array([158, 152, 144]) / 255
RUST = np.array([92, 52, 30]) / 255


def plate(kind):
    panel = box(0.012, 0.012, 0.988, 0.988, 0.03)
    dents = noise(26, 2) * 0.05
    h = kind(panel.copy()) + dents * panel
    # Curvature: what stands proud loses its paint, what sits low holds dirt.
    proud = h - gaussian_filter(h, 5)
    rough = noise(9, 4)
    wear = step(0.1, 0.26, proud * (0.75 + 0.35 * noise(22, 3)) + 0.045 * rough)
    # Scuffs: long shallow drags in one main direction.
    ang = rng.uniform(0, np.pi)
    scuff = np.zeros((S, S))
    for _ in range(rng.integers(5, 13)):
        a = ang + rng.normal(0, 0.35)
        cx, cy, length = *rng.uniform(0, 1, 2), rng.uniform(0.1, 0.5)
        along = (U - cx) * np.cos(a) + (V - cy) * np.sin(a)
        across = -(U - cx) * np.sin(a) + (V - cy) * np.cos(a) + 0.02 * along**2
        scuff = np.maximum(scuff, step(0.0035, 0.0012, abs(across)) * step(length, length * 0.4, abs(along)) * rng.uniform(0.25, 0.9))
    scuff *= step(-0.6, 0.6, noise(5, 2))
    bare = np.clip(np.maximum(wear * 0.8, scuff), 0, 1) * panel
    grime = np.clip(step(-0.02, -0.16, proud) + 0.5 * step(0.4, 1.6, noise(34, 3)), 0, 1)
    rust = step(0.9, 1.9, noise(16, 4) + 2.2 * np.clip(-proud, 0, 0.3)) * (1 - bare)

    base = PAINT[rng.integers(len(PAINT))] * rng.uniform(0.88, 1.12)
    col = base * (1 + 0.1 * noise(20, 5))[..., None]
    col = col * (1 - 0.6 * grime[..., None])
    col += (RUST - col) * (0.45 * rust)[..., None]
    metal = BARE * (1 + 0.12 * noise(3, 3, (0.4, 6)))[..., None]
    col += (metal - col) * bare[..., None]
    col *= (0.18 + 0.82 * step(0.0, 0.6, panel))[..., None]
    ro = 0.56 + 0.09 * noise(12, 4) - 0.27 * bare + 0.22 * grime + 0.2 * rust
    # Oil that never dried: smooth and dark.
    if rng.random() < 0.3:
        oil = 0.8 * step(0.7, 1.7, noise(30, 2)) * panel
        ro += (0.2 - ro) * oil
        col *= 1 - 0.3 * oil[..., None]
    h = h + 0.012 * rough - 0.03 * scuff
    gy, gx = np.gradient(h, edge_order=1)
    return col, gx * 9, gy * 9, ro


color = np.zeros((N * S, N * S, 3))
relief = np.zeros((N * S, N * S, 3))
for i, kind in enumerate(MIX):
    y, x = divmod(i, N)
    at = np.s_[y * S : (y + 1) * S, x * S : (x + 1) * S]
    c, gx, gy, ro = plate(kind)
    color[at] = c
    relief[at] = np.dstack([gx * 0.5 + 0.5, gy * 0.5 + 0.5, ro])

os.makedirs(OUT, exist_ok=True)
for name, data, q in (("deck-color", color, 84), ("deck-relief", relief, 88)):
    path = os.path.join(OUT, name + ".webp")
    Image.fromarray((np.clip(data, 0, 1) * 255).round().astype(np.uint8)).save(path, quality=q, method=6)
    print(path, os.path.getsize(path) // 1024, "KB")
