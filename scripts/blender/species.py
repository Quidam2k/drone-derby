"""The ten racers of Hedgerow Hustle: proportions, palettes and markings for critters.py.

Each entry is a function returning a fresh table. Lengths are hexes before the
game's own scale; `hr` is the head's half-size, and heads are about a third
bigger than life so a face or a pair of ears still reads from above and behind.

    hip, chest   (y, z) of the two ends of the spine; rp, rc their half-sizes
    stance       front leg x, y; back leg x, y
    muzzle       length, radius at the face, radius at the nose, drop
    eye          degrees round from the nose, degrees up, radius
    paint        (critter, points, normals, colour) -> colour
"""

import math

import numpy as np

from sculpt import disc, leaf, lin, mix, step, triangle, tube, vec

# How each one runs, driven by distance so a planted foot never skates. `cycle` is the
# ground one full stride covers (whole strides fit a hex, so everyone lands square),
# `hop` how high the body rides, `flex` how much the back bends.
# `stride` / `lift` are what RobotRig reads to keep the lantern beam clear of the paws.
GAITS = {
    'trot': dict(stride=0.06, lift=0.05, life=dict(cycle=0.5, hop=0.05, flex=0.10)),
    'bound': dict(stride=0.09, lift=0.06, life=dict(cycle=1.0, hop=0.30, flex=0.42)),
    'lope': dict(stride=0.08, lift=0.05, life=dict(cycle=0.5, hop=0.13, flex=0.38)),
    'scurry': dict(stride=0.035, lift=0.03, life=dict(cycle=0.3333, hop=0.025, flex=0.06)),
}


def under(P, N, z, soft=0.04):
    """1 on the underside: below `z` and not facing up."""
    trunk = step(-0.20, -0.16, P[:, 1])  # not the tail
    return step(z + soft, z - soft, P[:, 2]) * step(0.25, -0.35, N[:, 2]) * trunk


def dorsal(P, N, wide=0.05):
    """1 along the top of the back."""
    return step(wide * 1.6, wide * 0.3, np.abs(P[:, 0])) * step(0.25, 0.75, N[:, 2])


def body(c, P):
    """1 on the trunk, 0 on the head."""
    return step(c.hc[1] - 0.05, c.hc[1] - 0.10, P[:, 1])


def local(c, P):
    """Points in head space, in head radii."""
    return (P - c.hc) / vec(*c.sp['hr'])


def tail_tip(c, P, col, tip, at, soft=0.12):
    """Colour the tail past the fraction `at` of its length, with a ragged edge."""
    T = np.array(c.tailpts)
    seg = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(T, axis=0), axis=1))])
    # The nearest point of the tail's centre line, as an arc length.
    best, along = np.full(len(P), 9.0), np.zeros(len(P))
    for i in range(len(T) - 1):
        ab = T[i + 1] - T[i]
        t = np.clip((P - T[i]) @ ab / (ab @ ab), 0, 1)
        d = np.linalg.norm(P - T[i] - t[:, None] * ab, axis=1)
        near = d < best
        best, along = np.where(near, d, best), np.where(near, seg[i] + t * np.linalg.norm(ab), along)
    along = along / seg[-1] + 0.03 * np.sin(P[:, 0] * 90) * np.sin(P[:, 2] * 70)
    on = (best < 0.13) & (P[:, 1] < T[0][1] + 0.02)
    return mix(col, tip, step(at - soft / 2, at + soft / 2, along) * on)


# --------------------------------------------------------------------- fox


def fox():
    def paint(c, P, N, col):
        h = local(c, P)
        col = mix(col, c.pal['back'] * 0.62, 0.55 * dorsal(P, N, 0.045) * body(c, P))
        white = under(P, N, 0.185) * step(-0.13, -0.05, P[:, 1])
        # The bib: a white shirt front from the cheeks to the chest.
        white = np.maximum(white, step(0.35, 0.75, N[:, 1]) * step(0.31, 0.27, P[:, 2]) * step(0.05, 0.09, P[:, 1]) * step(0.10, 0.13, P[:, 2]))
        # The mask: white cheeks and muzzle sides, orange down the bridge.
        face = step(0.02, 0.25, -h[:, 2] + 0.30 * np.abs(h[:, 0]) + 0.22 * (h[:, 1] - 0.4)) * step(0.05, 0.35, h[:, 1])
        white = np.maximum(white, face * (P[:, 1] > c.hc[1] - 0.02))
        col = mix(col, c.pal['white'], white)
        return tail_tip(c, P, col, c.pal['white'], 0.72)

    def extra(c):
        c.ear((0.60, -0.10, 0.62), (0.95, -0.28, 1.95), (0.35, 1, 0.1), 0.060, 0.013, triangle, 0.32, inner='inner')
        # Carried high: laid out behind, it would run into whoever stands on the next hex.
        c.tail([(0, -0.19, 0.235), (0, -0.265, 0.235), (0.012, -0.335, 0.290), (0.025, -0.368, 0.385), (0.03, -0.360, 0.480)],
               [0.034, 0.058, 0.078, 0.066, 0.016], ['tail'] * 4, [1.6, 2.0, 2.0, 1.9], bones=3)

    return dict(
        scale=1.0, gait='trot', hip=(-0.12, 0.225), chest=(0.065, 0.235), arch=0.008,
        rp=(0.080, 0.095, 0.086), rc=(0.084, 0.105, 0.102), waist=0.070,
        leg=(0.029, 0.021), paw=(0.029, 0.037, 0.024), stance=(0.056, 0.085, 0.060, -0.125),
        shoulder=(0.042, 0.055, 0.075), haunch=(0.046, 0.070, 0.078),
        head=(0.195, 0.375), hr=(0.108, 0.098, 0.094), neck=(0.072, 0.072),
        muzzle=(0.068, 0.047, 0.023, 0.016), cheek=(0.062, 0.012, -0.030, (0.056, 0.055, 0.050)), cheekfur=1.1,
        eye=(33, 13, 0.0265), nose=(0.017, 0.013, 0.013), lids=30, fur=0.034,
        saddle=(-0.115, 0.035, 62),
        pal=dict(back='#e0681c', leg='#2a1c18', paw='#1d1513', head='#e06a20', muzzle='#e58140', chin='#fbf3e4', cheek='#f4e4cc',
                 ear='#33211b', inner='#e9c6a6', pink='#d99a86', tail='#d65d1a', nose='#130d0d', eye='#6a3a10', white='#fbf1df'),
        box=((-0.24, -0.62, -0.01), (0.24, 0.42, 0.63)), paint=paint, extra=extra)


# -------------------------------------------------------------------- hare


def hare():
    def paint(c, P, N, col):
        h = local(c, P)
        fleck = 0.5 + 0.5 * np.sin(P[:, 0] * 120) * np.sin(P[:, 1] * 95 + P[:, 2] * 60)
        col = mix(col, c.pal['dark'], (0.35 * dorsal(P, N, 0.06) + 0.12 * fleck * step(0, 0.5, N[:, 2])) * body(c, P))
        white = np.maximum(under(P, N, 0.17), step(0.0, 0.45, -h[:, 2] - 0.15) * step(0.1, 0.6, h[:, 1]) * (P[:, 1] > c.hc[1]))
        col = mix(col, c.pal['white'], white)
        for fn, _, _ in c.ears:  # black tips
            u, _, _ = fn.local(P)
            col = mix(col, c.pal['black'], step(0.76, 0.86, u) * (fn(P) < 0.01))
        return col

    def extra(c):
        c.ear((0.42, -0.25, 0.70), (1.02, -1.10, 3.05), (0.45, 1, 0.35), 0.046, 0.014, leaf, 0.45, two=True)
        c.tail([(0, -0.205, 0.245), (0, -0.235, 0.275), (0, -0.245, 0.315)], [0.03, 0.042, 0.03], ['tail', 'tail'], [1.5, 1.8], bones=1)

    return dict(
        scale=1.0, gait='bound', hip=(-0.115, 0.225), chest=(0.07, 0.220), arch=0.045,
        rp=(0.094, 0.110, 0.104), rc=(0.074, 0.088, 0.086), waist=0.080,
        leg=(0.027, 0.020), paw=(0.026, 0.040, 0.022), stance=(0.048, 0.095, 0.072, -0.115), hindfoot=1.75,
        shoulder=(0.036, 0.050, 0.062), haunch=(0.056, 0.092, 0.088),
        head=(0.175, 0.375), hr=(0.092, 0.100, 0.092), neck=(0.064, 0.062),
        muzzle=(0.036, 0.050, 0.034, 0.014), pads=True, cheek=(0.048, 0.020, -0.030, (0.050, 0.055, 0.048)),
        eye=(52, 14, 0.0285), nose=(0.013, 0.009, 0.010), lids=34, fur=0.032, whisk=0.11,
        saddle=(-0.115, 0.03, 60), scarfat=(-0.004, -0.004),
        pal=dict(back='#a8763f', leg='#b98a52', paw='#d9bd92', head='#b17e45', muzzle='#c89c66', chin='#f6ead4', cheek='#c4965e',
                 ear='#a87642', pink='#eba898', tail='#fbf6ea', nose='#7a4038', eye='#8a5214', white='#f7ecd8', dark='#5d3d20', black='#1f1713'),
        box=((-0.24, -0.34, -0.01), (0.24, 0.37, 0.70)), paint=paint, extra=extra)


# ------------------------------------------------------------------ badger


def badger():
    def paint(c, P, N, col):
        h = local(c, P)
        col = mix(col, c.pal['black'], under(P, N, 0.155, 0.03))
        col = mix(col, c.pal['silver'], 0.55 * step(0.2, 0.9, N[:, 2]) * body(c, P))
        head = step(c.hc[1] - 0.095, c.hc[1] - 0.06, P[:, 1]) * step(c.hc[2] - 0.13, c.hc[2] - 0.09, P[:, 2])
        col = mix(col, c.pal['white'], head)
        # Two black bands from the nose, over the eyes, to the ears.
        mid = np.interp(h[:, 1], [-1.0, 0.0, 0.8, 1.6, 2.2], [0.68, 0.60, 0.50, 0.26, 0.14])
        wide = np.interp(h[:, 1], [-1.0, 0.0, 0.8, 1.6, 2.2], [0.30, 0.27, 0.23, 0.13, 0.06])
        band = step(wide + 0.05, wide - 0.05, np.abs(np.abs(h[:, 0]) - mid)) * step(-0.42, -0.24, h[:, 2])
        col = mix(col, c.pal['black'], band * head)
        for fn, _, _ in c.ears:
            u, _, _ = fn.local(P)
            on = fn(P) < 0.008
            col = mix(col, c.pal['black'], on * step(0.70, 0.55, u))
            col = mix(col, c.pal['white'], on * step(0.55, 0.70, u))
        # Throat black, under the white chin.
        return mix(col, c.pal['black'], step(c.hc[2] - 0.085, c.hc[2] - 0.105, P[:, 2]) * step(0.08, 0.12, P[:, 1]))

    def extra(c):
        c.ear((0.72, -0.25, 0.52), (1.02, -0.38, 1.12), (0.5, 1, 0.1), 0.034, 0.016, disc, 0.3, inner='black')
        c.tail([(0, -0.205, 0.215), (0, -0.265, 0.205), (0, -0.325, 0.175)], [0.034, 0.040, 0.014], ['tail', 'tail'], [1.7, 1.9], bones=2)

    return dict(
        scale=1.06, gait='trot', hip=(-0.12, 0.185), chest=(0.065, 0.185), arch=0.012,
        rp=(0.118, 0.108, 0.096), rc=(0.112, 0.105, 0.098), waist=0.104,
        leg=(0.036, 0.029), paw=(0.036, 0.044, 0.026), stance=(0.076, 0.085, 0.082, -0.125),
        shoulder=(0.050, 0.058, 0.064), haunch=(0.050, 0.070, 0.066),
        head=(0.190, 0.290), hr=(0.106, 0.110, 0.090), neck=(0.088, 0.080),
        muzzle=(0.066, 0.056, 0.032, 0.016), cheek=(0.060, 0.005, -0.028, (0.054, 0.060, 0.046)),
        eye=(34, 16, 0.0225), nose=(0.022, 0.015, 0.016), lids=36, fur=0.040, faces=(2750, 1000),
        saddle=(-0.115, 0.03, 58), scarftilt=0.25, wrap=(0.040, 0.028),
        pal=dict(back='#7d7b78', leg='#17151a', paw='#121014', head='#f5f1e8', muzzle='#f5f1e8', chin='#f5f1e8', cheek='#f5f1e8',
                 ear='#17151a', pink='#c98d8d', tail='#b9b4ab', nose='#0e0b0d', eye='#3a2414', white='#f7f3ea', black='#141216', silver='#b4b0a8'),
        box=((-0.26, -0.42, -0.01), (0.26, 0.42, 0.46)), paint=paint, extra=extra)


# ------------------------------------------------------------------- otter


def otter():
    def paint(c, P, N, col):
        h = local(c, P)
        col = mix(col, c.pal['back'] * 0.6, 0.5 * dorsal(P, N, 0.05) * body(c, P))
        pale = np.maximum(under(P, N, 0.15), step(0.05, 0.4, -h[:, 2] + 0.15 * h[:, 1]) * step(-0.5, 0.1, h[:, 1]) * (P[:, 1] > 0.09))
        pale = np.maximum(pale, step(0.2, 0.6, N[:, 1]) * step(0.27, 0.23, P[:, 2]) * (P[:, 1] > 0.04) * step(0.09, 0.12, P[:, 2]))
        return mix(col, c.pal['pale'], pale)

    def extra(c):
        c.ear((0.80, -0.28, 0.42), (1.12, -0.38, 0.82), (0.6, 1, 0.1), 0.022, 0.013, disc, 0.3, fur=0.2)
        c.tail([(0, -0.19, 0.17), (0, -0.27, 0.125), (0.015, -0.345, 0.090), (0.060, -0.415, 0.075), (0.125, -0.450, 0.090)],
               [0.068, 0.056, 0.042, 0.029, 0.010], ['tail'] * 4, [0.9, 0.8, 0.7, 0.6], bones=4, k=0.05)

    return dict(
        scale=1.0, gait='lope', hip=(-0.13, 0.170), chest=(0.075, 0.180), arch=0.022,
        rp=(0.090, 0.110, 0.084), rc=(0.084, 0.108, 0.086), waist=0.078,
        leg=(0.032, 0.025), paw=(0.037, 0.043, 0.018), stance=(0.062, 0.095, 0.068, -0.135),
        shoulder=(0.042, 0.055, 0.058), haunch=(0.046, 0.068, 0.062),
        head=(0.190, 0.318), hr=(0.108, 0.098, 0.082), neck=(0.080, 0.076),
        muzzle=(0.030, 0.062, 0.044, 0.010), pads=True, cheek=(0.056, 0.012, -0.026, (0.056, 0.056, 0.046)), cheekfur=0.5,
        eye=(36, 20, 0.0245), nose=(0.024, 0.014, 0.016), lids=34, fur=0.025, whisk=0.12,
        saddle=(-0.12, 0.04, 60),
        pal=dict(back='#6e4f3c', leg='#553c2e', paw='#3a251a', head='#785742', muzzle='#dcb98f', chin='#ecd2ab', cheek='#a87a52',
                 ear='#5a3a24', pink='#9a6a56', tail='#634737', nose='#17100f', eye='#3a1e0c', pale='#e2c096'),
        box=((-0.24, -0.66, -0.01), (0.24, 0.40, 0.44)), paint=paint, extra=extra)


# ------------------------------------------------------------------- mouse


def mouse():
    def paint(c, P, N, col):
        h = local(c, P)
        col = mix(col, c.pal['back'] * 0.68, 0.5 * dorsal(P, N, 0.05) * body(c, P))
        white = np.maximum(under(P, N, 0.15), step(0.05, 0.4, -h[:, 2] - 0.05) * step(0.0, 0.5, h[:, 1]) * (P[:, 1] > 0.1))
        return mix(col, c.pal['white'], white)

    def extra(c):
        c.ear((0.62, -0.30, 0.55), (1.55, -0.62, 1.85), (0.30, 1, 0.25), 0.076, 0.012, disc, 0.30, fur=0.15)
        c.whiptail([(0, -0.17, 0.12), (0, -0.25, 0.07), (0.03, -0.34, 0.055), (0.09, -0.42, 0.09), (0.10, -0.47, 0.17), (0.06, -0.50, 0.22)], 0.0125, 0.0045, 'pink', 3)

    return dict(
        scale=0.92, gait='scurry', hip=(-0.095, 0.150), chest=(0.055, 0.152), arch=0.020,
        rp=(0.104, 0.110, 0.104), rc=(0.080, 0.085, 0.082), waist=0.090,
        leg=(0.024, 0.017), paw=(0.024, 0.034, 0.015), stance=(0.048, 0.080, 0.070, -0.095), hindfoot=1.5,
        shoulder=(0.034, 0.045, 0.050), haunch=(0.050, 0.074, 0.066),
        head=(0.160, 0.268), hr=(0.106, 0.106, 0.096), neck=(0.070, 0.070),
        muzzle=(0.056, 0.048, 0.017, 0.022), cheek=(0.056, 0.020, -0.032, (0.050, 0.055, 0.046)),
        eye=(42, 12, 0.0300), nose=(0.0145, 0.011, 0.011), lids=40, fur=0.029, whisk=0.12,
        saddle=(-0.10, 0.02, 58),
        pal=dict(back='#9a7452', leg='#b9947a', paw='#efb6a4', head='#a57d59', muzzle='#c6a382', chin='#fbf2e2', cheek='#c9a17a',
                 ear='#a88468', pink='#f0a09a', tail='#f0a09a', nose='#e8717a', eye='#2a140c', white='#fbf3e4'),
        box=((-0.27, -0.24, -0.01), (0.27, 0.36, 0.50)), paint=paint, extra=extra)


# ---------------------------------------------------------------- squirrel


def squirrel():
    def paint(c, P, N, col):
        h = local(c, P)
        col = mix(col, c.pal['back'] * 0.65, 0.45 * dorsal(P, N, 0.05) * body(c, P))
        white = np.maximum(under(P, N, 0.165) * step(-0.12, -0.05, P[:, 1]), step(0.25, 0.65, N[:, 1]) * step(0.27, 0.23, P[:, 2]) * (P[:, 1] > 0.03) * step(0.10, 0.13, P[:, 2]))
        white = np.maximum(white, step(0.1, 0.4, -h[:, 2]) * step(0.1, 0.5, h[:, 1]) * (P[:, 1] > 0.1))
        col = mix(col, c.pal['white'], white)
        return tail_tip(c, P, col, c.pal['tip'], 0.62, 0.7)

    def extra(c):
        c.ear((0.56, -0.12, 0.66), (0.86, -0.30, 1.62), (0.35, 1, 0.1), 0.040, 0.013, triangle, 0.3, inner='inner')
        for n, sx in (('l', -1), ('r', 1)):  # the tufts
            a = c.hc + vec(sx * 0.84, -0.28, 1.45) * vec(*c.sp['hr'])
            c.s.limb(a, a + vec(sx * 0.014, -0.016, 0.066), 0.013, 0.003, 'ear_' + n, 'tuft', 0.9, 0.012)
        c.tail([(0, -0.165, 0.185), (0, -0.245, 0.195), (0, -0.310, 0.290), (0, -0.315, 0.410), (0, -0.335, 0.510), (0, -0.405, 0.545), (0, -0.445, 0.505)],
               [0.032, 0.056, 0.080, 0.088, 0.078, 0.058, 0.024], ['tail'] * 6, [1.6, 2.2, 2.4, 2.4, 2.4, 2.2], bones=4)

    return dict(
        scale=0.96, gait='lope', hip=(-0.095, 0.190), chest=(0.055, 0.205), arch=0.016,
        rp=(0.088, 0.096, 0.090), rc=(0.076, 0.084, 0.086), waist=0.076,
        leg=(0.027, 0.020), paw=(0.026, 0.036, 0.019), stance=(0.050, 0.080, 0.066, -0.095), hindfoot=1.45,
        shoulder=(0.036, 0.048, 0.058), haunch=(0.050, 0.076, 0.072),
        head=(0.160, 0.335), hr=(0.100, 0.096, 0.092), neck=(0.066, 0.066),
        muzzle=(0.034, 0.046, 0.026, 0.014), pads=True, cheek=(0.056, 0.018, -0.030, (0.050, 0.052, 0.046)), cheekfur=0.7,
        eye=(42, 12, 0.0285), nose=(0.0135, 0.010, 0.010), lids=36, fur=0.030,
        saddle=(-0.085, 0.03, 60), ends=0.15,
        pal=dict(back='#a83f14', leg='#b04a1a', paw='#7c2c10', head='#b84a18', muzzle='#d98a52', chin='#fbf0dc', cheek='#cc6a30',
                 ear='#a03c14', inner='#dd9a78', pink='#d89080', tail='#a63c12', tuft='#7a2a0e', nose='#3a1c16', eye='#2c140a', white='#fbf0dc', tip='#d96a2c'),
        box=((-0.24, -0.56, -0.01), (0.24, 0.33, 0.68)), paint=paint, extra=extra)


# -------------------------------------------------------------------- mole


def mole():
    def paint(c, P, N, col):
        # Velvet: a cold sheen on top, and a pink snout.
        col = mix(col, c.pal['sheen'], 0.30 * step(0.2, 0.9, N[:, 2]))
        col = mix(col, c.pal['stripe'], 0.85 * dorsal(P, N, 0.050))
        a, b = c.snout
        d = (P - a) @ ((b - a) / np.linalg.norm(b - a)) / np.linalg.norm(b - a)
        near = step(0.075, 0.055, np.linalg.norm(P - (a + (b - a) * np.clip(d, 0, 1.2)[:, None]), axis=1))
        return mix(col, c.pal['pink'], step(0.34, 0.62, d) * near)

    def extra(c):
        s = c.s
        # The spades: broad pink hands turned out, with real digging claws.
        for n, sx in (('l', -1), ('r', 1)):
            at = vec(*c.bones['paw_f' + n][1]) + vec(sx * 0.040, 0.034, -0.012)
            s.ball(at, (0.052, 0.046, 0.020), 'paw_f' + n, 'pink', 0.0, 0.02)
            for i in range(5):
                a = math.radians(-20 + i * 32)
                d = vec(sx * math.sin(a), math.cos(a), 0)
                s.limb(at + d * 0.036, at + d * 0.058, 0.0125, 0.010, 'paw_f' + n, 'pink', 0.0, 0.008)

                def claw(c, m, p=at + d * 0.060, d=d, n=n):
                    V, N, F = tube([p, p + d * 0.030 - vec(0, 0, 0.006)], [0.0085, 0.001], 3)
                    m.add(V, N, F, lin('#f6e6cf'), c.one('paw_f' + n), kind=0.4)
                c.hard.append(claw)
        c.tail([(0, -0.185, 0.150), (0, -0.235, 0.165), (0.01, -0.285, 0.200)], [0.016, 0.017, 0.007], ['pinkish', 'pinkish'], [0.4, 0.4], bones=2)

        # Brass spectacles, because of course.
        def specs(c, m):
            W = c.one('head')
            rims = []
            for n, sx, e, d, r in c.eyes:
                up = np.array([0.0, 0, 1]) - d * d[2]
                up /= np.linalg.norm(up)
                side = np.cross(d, up)
                o = e + d * (r * 1.18)
                k = 7 if c.lite else 14
                a = np.arange(k) / k * 2 * math.pi
                ring = [o + (side * math.cos(t) + up * math.sin(t)) * 0.0375 for t in a]
                V, N, F = tube(ring, [0.0050] * k, 3, closed=True)
                m.add(V, N, F, lin('#c08a34'), W, kind=0.5)
                rims.append((sx, o, side, up))
                # The arm, back over the ear.
                out = o + side * 0.0375 * (1 if side[0] * sx > 0 else -1)
                hook = c.hc + vec(sx * 1.03, -0.35, 0.28) * vec(*c.sp['hr'])
                V, N, F = tube([out, (out + hook) / 2 + vec(sx * 0.012, 0, 0.004), hook], [0.004, 0.004, 0.003], 3)
                m.add(V, N, F, lin('#c08a34'), W, kind=0.5)
            ends = [o - side * 0.0375 * (1 if side[0] * sx > 0 else -1) for sx, o, side, _ in rims]
            V, N, F = tube([ends[0], (ends[0] + ends[1]) / 2 + vec(0, 0.004, 0.012), ends[1]], [0.0042] * 3, 3)
            m.add(V, N, F, lin('#c08a34'), W, kind=0.5)
        c.hard.append(specs)

    return dict(
        scale=1.0, gait='scurry', hip=(-0.10, 0.135), chest=(0.06, 0.138), arch=0.018,
        rp=(0.108, 0.112, 0.100), rc=(0.108, 0.105, 0.098), waist=0.104,
        leg=(0.028, 0.024), paw=(0.024, 0.032, 0.018), stance=(0.080, 0.090, 0.070, -0.105),
        shoulder=(0.046, 0.055, 0.050), haunch=(0.046, 0.062, 0.050),
        head=(0.165, 0.222), hr=(0.104, 0.108, 0.092), neck=(0.092, 0.084),
        muzzle=(0.082, 0.046, 0.0165, 0.012), cheek=(0.050, 0.020, -0.026, (0.052, 0.055, 0.046)), cheekfur=0.6,
        eye=(36, 20, 0.0205), nose=(0.019, 0.014, 0.014), lids=40, fur=0.026, whisk=0.07,
        saddle=(-0.11, 0.015, 58), scarftilt=0.2, lampat=(1, 0.35, 0.15),
        pal=dict(back='#4a4456', leg='#4a4456', paw='#e79a92', head='#524b5e', muzzle='#5e5464', chin='#7a6570', cheek='#575064',
                 ear='#38333f', pink='#f0a49c', pinkish='#b98584', tail='#b98584', nose='#ee7f86', eye='#1c0f0c', sheen='#7d7790', stripe='#c9c2d2', whisker='#d8cfc4'),
        box=((-0.27, -0.33, -0.01), (0.27, 0.40, 0.36)), paint=paint, extra=extra)


# ---------------------------------------------------------------- hedgehog


def hedgehog():
    def paint(c, P, N, col):
        h = local(c, P)
        col = mix(col, c.pal['skin'], c.quill_mask(P))
        # A brown mask from the nose past the eyes, over a cream face.
        mask = step(0.34, 0.12, np.abs(np.abs(h[:, 0]) - 0.36)) * step(-0.25, 0.05, h[:, 2]) * step(0.3, 0.6, h[:, 1])
        return mix(col, c.pal['mask'], 0.75 * mask)

    def extra(c):
        c.ear((0.78, 0.08, 0.40), (1.18, 0.02, 0.98), (0.45, 1, 0.1), 0.034, 0.012, disc, 0.3, fur=0.2, inner='pink')
        c.s.ball((0, -0.03, 0.180), (0.142, 0.178, 0.128), ('hips', 'chest', (0, -0.12, 0), (0, 0.08, 0)), 'back', k=0.05)

    return dict(
        scale=1.0, gait='scurry', hip=(-0.085, 0.140), chest=(0.055, 0.142), arch=0.010,
        rp=(0.104, 0.105, 0.092), rc=(0.100, 0.098, 0.092), waist=0.100,
        leg=(0.026, 0.021), paw=(0.026, 0.034, 0.017), stance=(0.062, 0.092, 0.070, -0.085),
        shoulder=(0.040, 0.048, 0.046), haunch=(0.044, 0.056, 0.048),
        head=(0.165, 0.200), hr=(0.094, 0.096, 0.086), neck=(0.090, 0.080),
        muzzle=(0.068, 0.046, 0.018, 0.004), cheek=(0.052, 0.018, -0.024, (0.050, 0.052, 0.046)),
        eye=(38, 17, 0.0265), nose=(0.0185, 0.015, 0.015), lids=38, fur=0.024, faces=(1300, 600), whisk=0.06,
        quills=dict(n=(330, 170), centre=(0, -0.03, 0.165), len=0.092, r=0.0135, clear=0.062, skirt=-0.055, brow=(0.150, 0.235)),
        scarfat=(0.020, -0.012), scarftilt=0.45, ends=0.17, wrap=(0.038, 0.028), endw=1.15, loose=0.026, lay=0.075, lampat=(1, 0.75, -0.35),
        pal=dict(back='#c9a274', leg='#9c7450', paw='#6e4c36', head='#dcb988', muzzle='#cfa673', chin='#f3dfbd', cheek='#ecd0a2',
                 ear='#a97e58', pink='#dc9c86', nose='#140d0d', eye='#241208', skin='#5f452f', mask='#6d4a31'),
        box=((-0.24, -0.26, -0.01), (0.24, 0.37, 0.37)), paint=paint, extra=extra)


# ------------------------------------------------------------------- shrew


def shrew():
    def paint(c, P, N, col):
        h = local(c, P)
        col = mix(col, c.pal['stripe'], 0.85 * dorsal(P, N, 0.042))
        silver = np.maximum(under(P, N, 0.135, 0.025), step(0.0, 0.25, -h[:, 2]) * step(-0.4, 0.2, h[:, 1]) * (P[:, 1] > 0.08))
        col = mix(col, c.pal['pale'], silver)
        a, b = c.snout
        return mix(col, c.pal['pink'], step(0.045, 0.012, np.linalg.norm(P - b, axis=1)))

    def extra(c):
        # The long twitchy nose: a second length of snout past the first, turning up.
        a, b = c.snout
        tip = b + vec(0, 0.052, 0.016)
        c.s.limb(b, tip, c.sp['muzzle'][2], 0.0115, 'head', 'muzzle', 0.05, 0.02)
        c.snout = (b, tip)
        c.ear((0.74, -0.30, 0.45), (1.10, -0.48, 1.05), (0.6, 1, 0.15), 0.030, 0.012, disc, 0.3, fur=0.2)
        c.whiptail([(0, -0.17, 0.11), (0, -0.25, 0.085), (-0.03, -0.34, 0.10), (-0.05, -0.42, 0.16)], 0.0135, 0.005, 'tail', 3)

    return dict(
        scale=0.9, gait='scurry', hip=(-0.10, 0.135), chest=(0.055, 0.135), arch=0.022,
        rp=(0.092, 0.110, 0.090), rc=(0.078, 0.088, 0.078), waist=0.082,
        leg=(0.023, 0.016), paw=(0.023, 0.032, 0.014), stance=(0.050, 0.080, 0.062, -0.10),
        shoulder=(0.034, 0.046, 0.044), haunch=(0.044, 0.064, 0.052),
        head=(0.150, 0.236), hr=(0.094, 0.104, 0.086), neck=(0.072, 0.070),
        muzzle=(0.070, 0.048, 0.022, 0.012), cheek=(0.050, 0.018, -0.024, (0.046, 0.052, 0.042)),
        eye=(40, 16, 0.0225), nose=(0.0145, 0.011, 0.011), lids=38, fur=0.028, whisk=0.13,
        saddle=(-0.105, 0.015, 58),
        pal=dict(back='#7a5340', leg='#8d6a58', paw='#efb3a4', head='#835a45', muzzle='#a37c66', stripe='#e6cba4', chin='#e2d3c0', cheek='#94705c',
                 ear='#7a5c50', pink='#ec9c92', tail='#8d6c62', nose='#e4707a', eye='#160b08', pale='#d9c9b4', whisker='#efe6d6'),
        box=((-0.22, -0.24, -0.01), (0.22, 0.42, 0.37)), paint=paint, extra=extra)


# ------------------------------------------------------------------- stoat


def stoat():
    def paint(c, P, N, col):
        h = local(c, P)
        col = mix(col, c.pal['back'] * 0.7, 0.45 * dorsal(P, N, 0.045) * body(c, P))
        cream = np.maximum(under(P, N, 0.165, 0.02), step(0.2, 0.6, N[:, 1]) * step(0.30, 0.26, P[:, 2]) * (P[:, 1] > 0.05) * step(0.09, 0.12, P[:, 2]))
        cream = np.maximum(cream, step(0.08, 0.26, -h[:, 2]) * step(-0.3, 0.2, h[:, 1]) * (P[:, 1] > 0.11))
        col = mix(col, c.pal['cream'], cream)
        return tail_tip(c, P, col, c.pal['black'], 0.62, 0.06)

    def extra(c):
        c.ear((0.72, -0.18, 0.55), (1.12, -0.30, 1.20), (0.5, 1, 0.1), 0.036, 0.013, disc, 0.3, fur=0.2, inner='inner')
        c.tail([(0, -0.215, 0.20), (0, -0.285, 0.205), (0, -0.340, 0.265), (0.015, -0.365, 0.350), (0.03, -0.360, 0.430)],
               [0.026, 0.026, 0.028, 0.042, 0.012], ['tail'] * 4, [1.0, 1.0, 1.4, 2.0], bones=3)

    return dict(
        scale=1.0, gait='lope', hip=(-0.150, 0.180), chest=(0.080, 0.188), arch=0.052,
        rp=(0.070, 0.092, 0.072), rc=(0.066, 0.095, 0.074), waist=0.062,
        leg=(0.026, 0.020), paw=(0.027, 0.036, 0.019), stance=(0.048, 0.100, 0.054, -0.150),
        shoulder=(0.034, 0.050, 0.052), haunch=(0.040, 0.064, 0.060),
        head=(0.195, 0.335), hr=(0.090, 0.092, 0.080), neck=(0.062, 0.062),
        muzzle=(0.034, 0.046, 0.028, 0.012), pads=True, cheek=(0.048, 0.014, -0.024, (0.046, 0.050, 0.042)), cheekfur=0.5,
        eye=(38, 15, 0.0255), nose=(0.0165, 0.011, 0.012), lids=33, fur=0.027, whisk=0.10,
        saddle=(-0.125, 0.045, 62),
        pal=dict(back='#74472a', leg='#74472a', paw='#f0dcb6', head='#7f4f30', muzzle='#b88a60', chin='#fdf2d8', cheek='#9a6a42',
                 ear='#70452a', inner='#e6b896', pink='#d39484', tail='#74472a', nose='#33191a', eye='#1c0e08', cream='#fdf0d2', black='#151113'),
        box=((-0.20, -0.56, -0.01), (0.20, 0.37, 0.50)), paint=paint, extra=extra)


SPECIES = dict(hare=hare, badger=badger, otter=otter, mouse=mouse, squirrel=squirrel, mole=mole,
               hedgehog=hedgehog, fox=fox, shrew=shrew, stoat=stoat)
