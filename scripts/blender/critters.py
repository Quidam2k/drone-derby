"""Hedgerow Hustle -- the ten woodland racers, sculpted in Blender.

Run headless (never opens a window):

    blender --background --python scripts/blender/critters.py -- --export-glb
    blender --background --python scripts/blender/critters.py -- --portraits
    blender --background --python scripts/blender/critters.py -- --sheet out_dir [--species fox]

(or `npm run art:racers`, which does the first two.)

`--export-glb` writes public/models/racer-<species>.glb for the hex board;
`--portraits` writes public/racers/<species>.png from the SAME animal, so the
pick screen shows the one you will see on the board. `--sheet` is for the
artist: front, back from the TV's angle, and side.

Each animal is one soft skin (./sculpt.py) over a skeleton: shoulders and
haunches flow into the back, the markings are painted by position, creases are
darkened by baked occlusion. Eyes, lids, nose, whiskers, lantern and quills are
hard little parts fixed to the same bones.

What the game relies on:
  * faces +Y here, which is three.js -Z; 1.0 = one hex, before RACER_SCALE.
  * materials: `coat` (everything, vertex-coloured; the texture coordinate
    carries fur length and finish), `lite` (the same animal in a third of the
    triangles: the phone's coat, and what the TV's fur shells grow from) and
    `scarf` (white, tinted to the seat).
  * bones `anim_*` with no rest rotation, so critterLife.ts can speak plainly
    about them; `anim_tripod_a` / `_b` carry the gait extras RobotRig reads.

CPU ONLY (Todd's standing rule: ask before using the GPU). Deterministic: no
randomness, no clock.
"""

import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import arg, flag  # noqa: E402
import sculpt as sc  # noqa: E402
from sculpt import Mesh, Sculpt, frac, hash1, lin, mix, rot, step, unit, vec  # noqa: E402
from species import GAITS, SPECIES  # noqa: E402

GLB_DIR = arg('--glb-dir', 'public/models')
PNG_DIR = arg('--png-dir', 'public/racers')
RES = int(arg('--res', '256'))
SAMPLES = int(arg('--samples', '96'))
CELL = float(arg('--cell', '0.008'))

# Portrait scarf: one woodland green for all ten, since a portrait belongs to no seat.
PORTRAIT_SCARF = '#3f8f63'
BRASS, GLASS, CREAM = lin('#a8742c'), lin('#ffb84a'), lin('#f3e6c8')

SIDES = (('l', -1), ('r', 1))

# ----------------------------------------------------------------- the build


class Critter:
    """One animal: its skeleton, its skin, and the parts fixed to it."""

    def __init__(self, sp):
        self.sp = sp
        self.s = Sculpt()
        self.bones = {}
        self.pal = {k: lin(v) for k, v in sp['pal'].items()}
        self.ears = []
        self.hard = []  # callables run once the skin is final: they need its surface
        self.eyes = []

    def bone(self, name, parent, at, **extras):
        self.bones[name] = (parent, tuple(float(x) for x in at), extras)

    def anim_group(self, name, pivot, gait):
        """One of RobotRig's two leg groups. It holds no legs: critterLife.ts moves those one by
        one. The rig reads its numbers to keep the lantern light clear of a striding paw."""
        extras = {}
        extras['gait_stride'] = gait['stride']
        extras['gait_lift'] = gait['lift']
        extras['gait_hop'] = 0.0  # the leap is critterLife's (`hop` on the racer itself)
        self.bone(name, 'root', pivot, **extras)

    # ........................................................ trunk and legs

    def trunk(self):
        sp, s = self.sp, self.s
        hy, hz, cy, cz = sp['hip'][0], sp['hip'][1], sp['chest'][0], sp['chest'][1]
        rp, rc = sp['rp'], sp['rc']
        mid = vec(0, (hy + cy) / 2, (hz + cz) / 2 + sp['arch'])
        self.bone('root', None, (0, 0, 0))
        self.bone('spine', 'root', mid)
        self.bone('chest', 'spine', mid + vec(0, 0.02, 0))
        self.bone('hips', 'spine', mid - vec(0, 0.02, 0))
        slide = ('hips', 'chest', (0, hy, hz), (0, cy, cz))
        s.ball((0, hy, hz), rp, 'hips', 'back', k=0.06)
        s.ball((0, cy, cz), rc, 'chest', 'back', k=0.06)
        r = sp['waist']
        s.limb((0, hy, hz), mid, rp[0] * 0.92, r, slide, 'back', k=0.08)
        s.limb(mid, (0, cy, cz), r, rc[0] * 0.92, slide, 'back', k=0.08)
        self.mid = mid
        self.span = (hy, hz, cy, cz)

    def legs(self):
        sp, s = self.sp, self.s
        t0, t1 = sp['leg']
        pw, pl, ph = sp['paw']
        hy, hz, cy, cz = self.span
        fx, fy, rx, ry = sp['stance']
        for n, sx in SIDES:
            # Front: shoulder, elbow back, wrist, paw.
            S = vec(sx * fx, fy - 0.01, cz - 0.03)
            E = vec(sx * (fx + 0.006), fy - 0.035, cz * 0.52)
            W = vec(sx * fx, fy + 0.004, 0.052)
            P = vec(sx * (fx + 0.004), fy + 0.022, ph)
            self.limb3('f' + n, 'chest', S, E, W, P, t0, t1, (pw, pl, ph))
            s.ball(S + vec(sx * 0.004, 0.0, 0.0), sp['shoulder'], 'leg_f' + n, 'back', k=0.05)
            # Back: hip, knee forward, hock back, paw.
            z = hz - 0.02
            H = vec(sx * rx, ry + 0.01, z)
            K = vec(sx * (rx + 0.016), ry + 0.05, z * 0.56)
            O = vec(sx * (rx + 0.008), ry - 0.045, max(0.055, z * 0.3))
            P = vec(sx * (rx + 0.01), ry + 0.0, ph)
            self.limb3('b' + n, 'hips', H, K, O, P, t0 * 1.12, t1 * 1.05, (pw * 1.02, pl * sp.get('hindfoot', 1.1), ph))
            s.ball(H + vec(sx * 0.008, 0.012, -0.012), sp['haunch'], 'leg_b' + n, 'back', k=0.055)

    def limb3(self, n, parent, a, b, c, paw, t0, t1, pr):
        s = self.s
        self.bone('leg_' + n, parent, a)
        self.bone('shin_' + n, 'leg_' + n, b)
        self.bone('paw_' + n, 'shin_' + n, c)
        s.limb(a, b, t0 * 1.3, t0, ('leg_' + n, 'shin_' + n, a + (b - a) * 0.6, b + (b - a) * 0.25), 'leg', 0.55, 0.03)
        s.limb(b, c, t0, t1, ('shin_' + n, 'paw_' + n, b + (c - b) * 0.6, c + (c - b) * 0.2), 'leg', 0.35, 0.025)
        s.limb(c, paw, t1, t1, 'paw_' + n, 'paw', 0.2, 0.02)
        s.ball(paw + vec(0, 0.008, 0), pr, 'paw_' + n, 'paw', 0.15, 0.025)
        for i in (-1, 0, 1):  # toes
            s.ball(paw + vec(i * pr[0] * 0.55, pr[1] * (0.86 - 0.12 * abs(i)) + 0.008, -pr[2] * 0.12),
                   (pr[0] * 0.33, pr[1] * 0.34, pr[2] * 0.72), 'paw_' + n, 'paw', 0.1, 0.008)

    # ................................................................. head

    def head(self):
        sp, s = self.sp, self.s
        hc = vec(0, *sp['head'])
        r = vec(*sp['hr'])
        cy, cz = self.span[2:]
        neck = vec(0, cy + 0.03, cz + 0.03)
        self.hc = hc
        self.nape = neck + (hc - neck) * 0.45
        self.bone('head', 'chest', neck + (hc - neck) * 0.55)
        nr = sp['neck']
        s.limb(neck, hc, nr[0], nr[1], ('chest', 'head', neck + (hc - neck) * 0.2, neck + (hc - neck) * 0.9), 'back', 1.0, 0.05)
        s.ball(hc, r, 'head', 'head', 0.45, 0.03)
        ml, m0, m1, drop = sp['muzzle']
        a = hc + vec(0, r[1] * 0.62, -r[2] * 0.26)
        b = hc + vec(0, r[1] * 0.75 + ml, -r[2] * 0.26 - drop)
        self.snout = (a, b)
        s.limb(a, b, m0, m1, 'head', 'muzzle', 0.12, 0.045)
        cx, cyy, czz, cr = sp['cheek']
        for _, sx in SIDES:
            s.ball(hc + vec(sx * cx, cyy, czz), cr, 'head', 'cheek', sp.get('cheekfur', 0.8), 0.04)
            if sp.get('pads'):  # whisker pads: the otter's and stoat's plump lip
                s.ball(b + vec(sx * m1 * 0.62, -m1 * 0.35, -m1 * 0.2), (m1 * 0.82, m1 * 0.95, m1 * 0.8), 'head', 'muzzle', 0.1, 0.012)
        # A chin, so the mouth has somewhere to be.
        s.ball(b + vec(0, -ml * 0.3, -m1 * 0.75), (m1 * 0.7, ml * 0.5, m1 * 0.5), 'head', 'chin', 0.15, 0.012)
        self.eyes_()

    def eyes_(self):
        sp, s = self.sp, self.s
        az, el, r = sp['eye']
        az, el = math.radians(az), math.radians(el)
        for n, sx in SIDES:
            d = vec(sx * math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el))
            at = s.cast(self.hc, d)
            c = at - d * r * 0.42
            # A brow that shades the eye, and a socket it sits in.
            s.ball(c + vec(sx * r * 0.1, -r * 0.1, r * 1.05), (r * 1.1, r * 0.8, r * 0.42), 'head', 'head', 0.4, 0.02, R=rot(0, sx * -16, 0))
            self.eyes.append((n, sx, c, d, r))
        for n, sx, c, d, r in self.eyes:
            s.cut(sc.f_ball(c + d * r * 0.25, r * 1.06), 0.012)
            self.bone('lid_' + n, 'head', c, axis=[round(float(x), 5) for x in self.lid_axis(d)])

    @staticmethod
    def lid_axis(d):
        """The hinge a lid closes about, in three.js axes: level, across the way the eye looks."""
        a = unit(np.cross(d, (0, 0, 1)))
        return vec(a[0], a[2], -a[1])

    def ear(self, base, tip, front, width, thick, shape, cup=0.35, inner='pink', two=False, fur=0.3):
        """A pair. `base` and `tip` are for the right side, from the head's centre, in head radii."""
        r = vec(*self.sp['hr'])
        for n, sx in SIDES:
            m = vec(sx, 1, 1)
            a, b, f = self.hc + vec(*base) * r * m, self.hc + vec(*tip) * r * m, vec(*front) * m
            self.bone('ear_' + n, 'head', a)
            bone = 'ear_' + n
            if two:
                mid = a + (b - a) * 0.45
                self.bone('eartip_' + n, 'ear_' + n, mid)
                bone = ('ear_' + n, 'eartip_' + n, a + (b - a) * 0.25, a + (b - a) * 0.7)
            fn = self.s.ear(a, b, f, width, thick, shape, cup, bone=bone, col='ear', fur=fur, k=0.022)
            self.ears.append((fn, f, inner))

    # ................................................................. tail

    def tail(self, points, radii, cols, fur, bones=3, k=0.03):
        """A furry tail: soft limbs through `points`, sliding along `bones` bones."""
        P = [vec(*p) for p in points]
        at = np.linspace(0, len(P) - 1, bones + 1)[:-1]
        spot = lambda t: P[int(t)] + (P[min(int(t) + 1, len(P) - 1)] - P[int(t)]) * (t - int(t))  # noqa: E731
        for i, t in enumerate(at):
            self.bone('tail%d' % (i + 1), 'tail%d' % i if i else 'hips', spot(t))
        self.tailpts = P
        for i in range(len(P) - 1):
            b0 = 'tail%d' % (1 + int(np.searchsorted(at, i, 'right') - 1))
            b1 = 'tail%d' % (1 + int(np.searchsorted(at, i + 1, 'right') - 1))
            if i == 0:
                self.s.limb(P[0], P[1], radii[0], radii[1], ('hips', b0, P[0] - (P[1] - P[0]) * 0.2, P[0] + (P[1] - P[0]) * 0.4), cols[0], fur[0], k)
            else:
                self.s.limb(P[i], P[i + 1], radii[i], radii[i + 1], (b0, b1, P[i], P[i + 1]), cols[i], fur[i], k)

    def whiptail(self, points, r0, r1, col, bones=3):
        """A bare tail, too thin for the skin: a tube."""
        P = np.array([vec(*p) for p in points])
        n = 13
        u = np.linspace(0, len(P) - 1, n)
        # Catmull-Rom through the points.
        Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
        C = []
        for t in u:
            i = min(int(t), len(P) - 2)
            f = t - i
            a, b, c, d = Q[i], Q[i + 1], Q[i + 2], Q[i + 3]
            C.append(0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3))
        C = np.array(C)
        for i in range(bones):
            self.bone('tail%d' % (i + 1), 'tail%d' % i if i else 'hips', C[int(i * (n - 1) / bones)])
        rad = r0 + (r1 - r0) * np.linspace(0, 1, n) ** 0.7

        def make(c, m):
            pick = np.arange(0, n, 3 if c.lite else 1)
            sides = 3 if c.lite else 5
            V, N, F = sc.tube(C[pick], rad[pick], sides)
            names = list(c.bones)
            W = np.zeros((len(V), len(names)))
            for j, i in enumerate(pick):
                t = i / (n - 1) * bones
                lo = min(int(t), bones - 1)
                f = float(step(0.5, 1, t - lo)) if lo + 1 < bones else 0
                W[j * sides:(j + 1) * sides, names.index('tail%d' % (lo + 1))] = 1 - f
                if f:
                    W[j * sides:(j + 1) * sides, names.index('tail%d' % (lo + 2))] = f
            m.add(V, N, F, mix(c.pal[col], c.pal[col] * 0.6, np.repeat(pick / (n - 1), sides)), W)
        self.hard.append(make)

    # ............................................................ hard parts

    def one(self, bone):
        W = np.zeros(len(self.bones))
        W[list(self.bones).index(bone)] = 1
        return W

    def ball(self, m, c, r, col, bone, sub=1, kind=0.0, R=None, keep=None):
        V, F = sc.icosphere(sub)
        if keep is not None:
            F = F[(V[F].mean(1) @ keep[0]) > keep[1]]
            used, inv = np.unique(F, return_inverse=True)
            V, F = V[used], inv.reshape(-1, 3)
        r = vec(*r) if np.ndim(r) else vec(r, r, r)
        X, N = V * r, unit(V / r)
        if R is not None:
            X, N = X @ R.T, N @ R.T
        m.add(X + c, N, F, col(V) if callable(col) else col, self.one(bone), kind=kind)

    def face(self, m):
        sp = self.sp
        for n, sx, c, d, r in self.eyes:
            up = unit(vec(0, 0, 1) - d * d[2])
            side = np.cross(d, up)

            def iris(V):
                look, lift = V @ d, V @ up
                col = mix(self.pal['eye'], lin('#050303'), step(0.80, 0.90, look))
                col = mix(col, self.pal['eye'] * 2.2, step(0.1, -0.6, lift) * step(0.55, 0.8, look) * step(0.95, 0.8, look))
                return mix(col, lin('#120b08'), step(0.62, 0.5, look))
            self.ball(m, c, r, iris, 'head', sub=1 if self.lite else 2, kind=Mesh.GLOSS, keep=(d, -0.1))
            # The catch-light sits up and toward the sun side on both eyes.
            for off, size in ((up * 0.42 - vec(1, 0, 0) * 0.3 + side * 0, 0.2), (up * -0.35 + vec(1, 0, 0) * 0.28, 0.09))[:1 if self.lite else 2]:
                p = unit(d + off)
                self.ball(m, c + p * r * 0.93, (r * size,) * 3, lin('#8a877f'), 'head', sub=0, kind=Mesh.GLOW, keep=(p, 0.0))
            self.lid(m, n, c, d, up, side, r)
        a, b = self.snout
        ax = unit(b - a)
        nr = vec(*sp['nose'])
        tip = b + ax * sp['muzzle'][2] * 0.86 + vec(0, 0, sp['muzzle'][2] * 0.42)
        self.nosetip = tip
        self.ball(m, tip, nr, self.pal['nose'], 'head', sub=0 if self.lite else 1, kind=Mesh.GLOSS)
        if self.lite:
            return
        # The mouth: a dark line from the nose, curling up either side.
        mr = sp['muzzle'][2]
        for _, sx in SIDES:
            t = np.linspace(0, 1, 7)
            Q = np.column_stack([sx * mr * 1.05 * np.sin(t * 1.5), tip[1] + 0.03 - 0.035 * t ** 1.4 * (1 + mr * 8),
                                 tip[2] - nr[2] - mr * (0.62 * np.sin(np.clip(t * 2.2, 0, math.pi * 0.62))) + 0.004])
            org = np.tile(b, (7, 1)) + np.column_stack([np.zeros(7), -0.04 * t, np.zeros(7)])
            P = self.s.cast(org, Q - org, 0.12)
            V, N, F = sc.tube(P[::2], np.linspace(0.0036, 0.0016, 4), 3)
            m.add(V, N, F, lin('#1b100c'), self.one('head'))
            # Whiskers.
            for i, (y, z) in enumerate(((0.35, 0.25), (0.15, 0.0), (0.3, -0.3))):
                p0 = self.s.cast(b, vec(sx, -0.25 + y * 0.2, z * 0.8), 0.12) - vec(0, 0.012 * i, 0)
                L = sp.get('whisk', 0.085)
                p1 = p0 + unit(vec(sx, 0.25 - i * 0.28, 0.15 + z * 0.8)) * L
                bow = vec(0, -0.012, -0.012)
                V, N, F = sc.tube([p0, p1 + bow], [0.0016, 0.0004], 3)
                m.add(V, N, F, self.pal.get('whisker', CREAM), self.one('head'))

    def lid(self, m, n, c, d, up, side, r):
        """Half an eyeball of eyelid, hinged on the eye's own centre and parked open under the brow."""
        nu, nv = (3, 4) if self.lite else (5, 6)
        rest = math.radians(self.sp.get('lids', 38))
        th = np.linspace(rest, rest + math.radians(118), nu)
        ph = np.linspace(-1.35, 1.35, nv)
        V = []
        for t in th:
            f = d * math.cos(t) + up * math.sin(t)
            V += [f * math.cos(p) + side * math.sin(p) for p in ph]
        V = np.array(V)
        F = sc.grid_faces(nu, nv)
        rr = r * 1.09
        col = np.tile(self.skin_col(c[None] + up * r * 1.6 + d * r * 0.4), (len(V), 1))
        col[:nv] = lin('#1a100c')  # the lash line
        col[nv:2 * nv] *= 0.75
        m.add(c + V * rr, V, F, col, self.one('lid_' + n))

    def lantern(self, m):
        """The racer's headlamp: a brass lantern swinging from the scarf by the right shoulder."""
        at = np.array(self.bones['lantern'][1])
        W = self.one('lantern')
        k = self.sp.get('lamp', 1.0)

        def ringstack(rows, col, kind=0.0, sides=5 if self.lite else 7):
            a = np.arange(sides) / sides * 2 * math.pi
            V = np.concatenate([np.column_stack([np.cos(a) * r, np.sin(a) * r, np.full(sides, z)]) for r, z in rows]) * k
            F = sc.grid_faces(len(rows), sides, wrap_v=True)
            m.add(at + V, sc.smooth_normals(V, F) * (-1 if sc._inward(V, V - V.mean(0), F) else 1), F, col, W, kind=kind)
        ringstack([(0.002, -0.002), (0.028, -0.026)], BRASS, Mesh.GLOSS)
        ringstack([(0.019, -0.026), (0.024, -0.042), (0.019, -0.060)] if not self.lite else [(0.022, -0.026), (0.022, -0.060)], GLASS, Mesh.GLOW)
        ringstack([(0.027, -0.060), (0.002, -0.074)], BRASS, Mesh.GLOSS)
        if self.lite:
            return
        for i in range(4):
            a = (i + 0.5) * math.pi / 2
            x, y = math.cos(a) * 0.024 * k, math.sin(a) * 0.024 * k
            V, N, F = sc.tube([at + vec(x, y, -0.026 * k), at + vec(x, y, -0.062 * k)], [0.003, 0.003], 3)
            m.add(V, N, F, BRASS * 0.7, W, kind=Mesh.GLOSS)

    def quills(self, m):
        """Real spines: cream with a dark band and tip, lying back over the dome."""
        q = self.sp['quills']
        n = q['n'][self.lite]
        i = np.arange(n) + 0.5
        # A Fibonacci sphere of directions from the middle of the dome.
        z = 1 - 2 * i / n
        a = i * math.pi * (3 - 5 ** 0.5)
        D = np.column_stack([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z])
        c = vec(*q['centre'])
        P = self.s.leave(np.tile(c, (len(D), 1)), D)
        N = self.s.normal(P)
        clear = np.linalg.norm((P - self.nape) * (0.55, 1, 0.8), axis=1) > q['clear']
        on = (self.quill_mask(P) > 0.5) & clear
        P, N, idx = P[on], N[on], np.nonzero(on)[0]
        W = self.s.weights(P, list(self.bones))
        for p, nn, w, j in zip(P, N, W, idx):
            comb = unit(nn * 0.9 + vec(0, -0.75, 0.12) + (hash1(j, np.arange(3)) - 0.5) * 0.45)
            L = q['len'] * (0.8 + 0.4 * float(hash1(j, 7.0)))
            r = q['r'] * (1.7 if self.lite else 1.0)
            side = unit(np.cross(comb, (0.3, 0.2, 1)))
            up = np.cross(comb, side)
            V, NN, C = [], [], []
            tone = 0.8 + 0.4 * float(hash1(j, 3.0))
            rings = ((-0.08, 1.0, '#2a1a10'), (0.62, 0.86, '#7d583a'))[self.lite:]
            for u, rr, col in rings:
                for s in range(3):
                    t = s * 2 * math.pi / 3 + j
                    nrm = side * math.cos(t) + up * math.sin(t)
                    V.append(p + comb * L * u + nrm * r * rr)
                    NN.append(unit(nrm + nn * 0.8))
                    C.append(lin(col) * tone)
            V.append(p + comb * L)
            NN.append(comb)
            C.append(lin('#fff0cf'))
            F = []
            for ring in range(0, 3 * len(rings) - 3, 3):
                for s in range(3):
                    a0, b0 = ring + s, ring + (s + 1) % 3
                    F += [(a0, b0, b0 + 3), (a0, b0 + 3, a0 + 3)]
            top = 3 * len(rings)
            F += [(top - 3 + s, top - 3 + (s + 1) % 3, top) for s in range(3)]
            m.add(np.array(V), np.array(NN), np.array(F), np.array(C), w)

    def quill_mask(self, P):
        """1 where the spines grow: over the back and brow, clear of face, belly and feet."""
        q = self.sp['quills']
        c = vec(*q['centre'])
        low = c[2] + q['skirt'] + 0.05 * step(0.0, 0.2, P[:, 1])
        front = step(q['brow'][0], q['brow'][0] - 0.02, P[:, 1] - np.maximum(P[:, 2] - q['brow'][1], 0) * 0.5)
        return step(low - 0.01, low + 0.01, P[:, 2]) * front

    # ................................................................ cloth

    def scarf(self, coat):
        """A thick wrap round the neck, a knot behind it, and two ends flying down the back."""
        s, sp = self.s, self.sp
        m = Mesh()
        names = list(self.bones)
        ax = unit(self.hc - vec(0, self.span[2] + 0.03, self.span[3] + 0.03) + vec(0, 0.02, 0))
        ax = unit(ax + vec(0, 0, sp.get('scarftilt', 0.0)))
        c = self.nape + vec(0, *sp.get('scarfat', (0, 0)))
        right = vec(1, 0, 0)
        back = unit(np.cross(ax, right))  # toward the nape
        if back[1] > 0:
            back = -back
        n, k = 20, 8
        a = np.arange(n) / n * 2 * math.pi
        D = np.cos(a)[:, None] * back + np.sin(a)[:, None] * right
        skin = s.leave(np.tile(c, (n, 1)), D)
        rad = np.linalg.norm(skin - c, axis=1)
        for _ in range(3):  # cloth bridges hollows
            rad = np.maximum(rad, (np.roll(rad, 1) + np.roll(rad, -1)) / 2)
        wide, thick = sp.get('wrap', (0.040, 0.026))
        V, C = [], []
        for i in range(n):
            for j in range(k):
                b = j / k * 2 * math.pi
                fold = 1 + 0.17 * math.sin(3 * b + 2 * a[i]) + 0.07 * math.sin(5 * a[i] + b)
                out = rad[i] + sp.get('loose', 0.012) + math.cos(b) * thick * fold
                V.append(c + D[i] * out + ax * (math.sin(b) * wide * fold + 0.006 * math.sin(2 * a[i])))
                C.append(0.70 + 0.30 * (fold - 0.76) / 0.48 * (0.6 + 0.4 * math.cos(b)))
        V = np.array(V)
        F = sc.grid_faces(n, k, wrap_v=True)
        F = np.concatenate([F, [((n - 1) * k + j, (n - 1) * k + (j + 1) % k, (j + 1) % k) for j in range(k)],
                            [((n - 1) * k + j, (j + 1) % k, j) for j in range(k)]])
        N = sc.smooth_normals(V, F)
        if float(np.einsum('ij,ij->', N, V - np.repeat(c + D * rad[:, None], k, 0))) < 0:
            N = -N
        W = s.weights(V, names, tau=0.03)
        m.add(V, N, F, np.clip(np.array(C), 0.35, 1)[:, None] * np.ones(3), W)

        # The knot, at the nape and a little to the left.
        kd = unit(back + right * -0.38)
        kp = s.leave(c[None], kd[None])[0] + kd * (thick + 0.010 + sp.get('loose', 0.012))
        self.ball(m, kp, (0.036, 0.026, 0.030), lambda q: (0.8 + 0.2 * q[:, 2:3]) * np.ones(3), 'chest', sub=1)
        # The ends: ribbons laid over the back, wider and freer as they go.
        L = sp.get('ends', 0.19)
        k, up = 9, sp.get('lay', 0.020)
        for e, (dx, reach) in enumerate(((-0.060, 1.0), (0.052, 0.80))):
            t = np.linspace(0, 1, k)
            x = kp[0] + dx * t ** 0.8 * 1.3
            y = kp[1] - 0.01 - L * reach * t
            top = s.cast(np.column_stack([x * 0.3, y, np.full(k, self.mid[2])]), np.column_stack([x * 0.7, np.zeros(k), np.full(k, 0.3)]), 0.4)
            lie = top[:, 2] + up * step(0, 0.3, t)
            z = np.maximum.accumulate(lie[::-1])[::-1] * 0.4 + lie * 0.6
            z = z + 0.014 * np.sin(t * 7 + e * 2) * t + 0.035 * t ** 2
            z[0] = kp[2] - 0.004
            w = (0.019 + 0.024 * t ** 0.7) * sp.get('endw', 1.0)
            V, C = [], []
            for i in range(k):
                for side in (-1, 0, 1):
                    V.append((x[i] + side * w[i], y[i] + 0.004 * abs(side), z[i] - 0.006 * side ** 2 + 0.006 * math.sin(side * 4 + t[i] * 6)))
                    band = 0.34 if i in (5, 7) else 1.0
                    C.append((0.86 + 0.14 * math.cos(side * 3)) * band * (0.65 + 0.35 * t[i] / 0.3 if t[i] < 0.3 else 1))
            V, C = np.array(V), np.array(C)
            F = sc.grid_faces(k, 3)
            N = sc.smooth_normals(V, F)
            if N[:, 2].mean() < 0:
                N, F = -N, F[:, ::-1]
            W = np.zeros((len(V), len(names)))
            f1 = np.repeat(step(0.0, 0.35, t), 3)
            f2 = np.repeat(step(0.35, 0.85, t), 3)
            W[:, names.index('chest')] = 1 - f1
            W[:, names.index('scarf1')] = f1 * (1 - f2)
            W[:, names.index('scarf2')] = f2
            thickness = 0.0045
            # Two faces and a hem, so it is cloth and not paper.
            m.add(V + N * thickness, N, F, C[:, None] * np.ones(3), W)
            m.add(V - N * thickness, -N, F[:, ::-1], C[:, None] * 0.6 * np.ones(3), W)
            rim = [i * 3 for i in range(k)] + [(k - 1) * 3 + j for j in (1, 2)] + [i * 3 + 2 for i in range(k - 2, -1, -1)]
            hem = np.concatenate([V[rim] + N[rim] * thickness, V[rim] - N[rim] * thickness])
            q = len(rim)
            HF = np.array([f for i in range(q - 1) for f in ((i, i + 1, i + 1 + q), (i, i + 1 + q, i + q))])
            HN = np.concatenate([unit(V[rim] - V.reshape(k, 3, 3)[:, 1].mean(0))] * 2)
            m.add(hem, HN, HF, np.concatenate([C[rim]] * 2)[:, None] * 0.8 * np.ones(3), np.concatenate([W[rim]] * 2))
            # A cream fringe, whatever the seat.
            for side in (-0.8, -0.27, 0.27, 0.8):
                p = np.array([x[-1] + side * w[-1], y[-1] + 0.002, z[-1]])
                T, TN, TF = sc.tube([p, p + vec(side * 0.008, -0.036, -0.004)], [0.0085, 0.0050], 3)
                coat.add(T, TN, TF, CREAM, self.one('scarf2'))
        return m

    def blanket(self, m, coat):
        """A saddle cloth in the seat colour with a cream hem: the biggest thing a sofa sees."""
        b = self.sp.get('saddle')
        if not b:
            return
        s = self.s
        names = list(self.bones)
        y0, y1, deg = b
        nu, nv = 5, 9
        ys = np.linspace(y0, y1, nu)
        an = np.radians(np.linspace(-deg, deg, nv))
        hy, hz, cy, cz = self.span
        P, D = [], []
        for y in ys:
            z = np.interp(y, [hy, self.mid[1], cy], [hz, self.mid[2], cz])
            for a in an:
                P.append((0, y, z - 0.01))
                D.append((math.sin(a), 0, math.cos(a)))
        V = s.leave(np.array(P), np.array(D))
        N = s.normal(V)
        U = np.repeat(np.linspace(0, 1, nu), nv)
        S = np.tile(np.linspace(-1, 1, nv), nu)
        edge = np.maximum(np.abs(U * 2 - 1), np.abs(S))
        V = V + N * (0.017 - 0.006 * step(0.75, 1, edge))[:, None]
        F = sc.grid_faces(nu, nv)
        N = sc.smooth_normals(V, F)
        if N[:, 2].mean() < 0:
            N, F = -N, F[:, ::-1]
        W = s.weights(V, names, 0.03)
        quilt = 0.88 + 0.12 * np.cos(S * 9.4) * np.cos(U * 6.3)
        m.add(V, N, F, quilt[:, None] * np.ones(3), W)
        rim = [j for j in range(nv)] + [i * nv + nv - 1 for i in range(1, nu)] + [(nu - 1) * nv + j for j in range(nv - 2, -1, -1)] + [i * nv for i in range(nu - 2, 0, -1)]
        T, TN, TF = sc.tube(V[rim] - N[rim] * 0.002, [0.0105] * len(rim), 3, closed=True)
        coat.add(T, TN, TF, CREAM, np.repeat(W[rim], 3, 0))

    # ............................................................... finish

    def skin_col(self, P, N=None):
        N = self.s.normal(P) if N is None else N
        col = self.s.colour(P, self.pal)
        for fn, front, inner in self.ears:
            u, sd, t = fn.local(P)
            f = unit(front)
            inside = step(0.15, 0.5, N @ f) * step(0.85, 0.6, np.abs(sd) / np.maximum(fn.shape(np.clip(u, 0, 1)) * fn.width, 1e-3))
            inside = inside * step(0.03, 0.15, u) * step(1.0, 0.85, u) * (fn(P) < 0.01)
            col = mix(col, self.pal[inner], inside)
        plain = col
        col = self.sp['paint'](self, P, N, col)
        col = mix(col, plain, self.s.owned(P, ('leg', 'paw')))  # markings stop at the legs
        for _, _, c, d, r in self.eyes:  # the dark rim every animal has
            col = mix(col, lin('#1d120d'), step(r * 1.42, r * 1.16, np.linalg.norm(P - c, axis=1)))
        return col

    def coat(self, lite=False):
        """The skin and what is fixed to it. `lite` is the phone's, and what the fur shells grow from."""
        s, sp = self.s, self.sp
        faces = sp.get('faces', (2150, 900))[lite]
        lo, hi = sp['box']

        def detail(P):
            y = step(self.hc[1] - 0.12, self.hc[1] - 0.02, P[:, 1]) * step(self.hc[2] - 0.17, self.hc[2] - 0.1, P[:, 2])
            face = step(self.hc[1] + 0.0, self.hc[1] + 0.04, P[:, 1]) * y
            paw = step(0.055, 0.035, P[:, 2]) * 0.6
            ear = self.s.owned(P, ('ear', 'tuft')) * 0.75
            return np.clip(0.2 * y + np.maximum(np.maximum(0.6 * face, paw), ear), 0, 1)
        V, N, F = s.mesh(lo, hi, CELL, faces, detail)
        col = self.skin_col(V, N)
        # Soft mottling, so no patch of coat is one flat colour.
        q = V * 26
        mottle = np.sin(q[:, 0] * 1.3 + 2 * np.sin(q[:, 1] * 0.7)) * np.sin(q[:, 1] * 1.1 + 1.7 * np.sin(q[:, 2] * 0.9))
        col = col * (1 + 0.07 * mottle)[:, None]
        ao = s.shade(V, N)
        ground = 0.75 + 0.25 * step(0.0, 0.12, V[:, 2])
        col = col * (0.42 + 0.58 * ao)[:, None] * ground[:, None]
        fur = s.fur(V) * sp['fur']
        for _, _, c, d, r in self.eyes:
            fur = fur * step(r * 1.1, r * 2.2, np.linalg.norm(V - c, axis=1))
        fur = fur * step(0.0, 0.05, np.linalg.norm(V - self.snout[1], axis=1) - sp['muzzle'][2] * 0.5)
        b = sp.get('saddle')
        if b:  # flattened under the cloth
            a = np.degrees(np.abs(np.arctan2(V[:, 0], V[:, 2] - self.mid[2] + 0.02)))
            under = step(b[0] - 0.02, b[0] + 0.01, V[:, 1]) * step(b[1] + 0.02, b[1] - 0.01, V[:, 1]) * step(b[2] + 14, b[2] - 2, a)
            fur = fur * (1 - 0.8 * under)
        if 'quills' in sp:
            fur = fur * (1 - self.quill_mask(V))
        m = Mesh()
        m.add(V, N, F, np.clip(col, 0, 1), s.weights(V, list(self.bones)), fur=np.clip(fur, 0, sc.FUR_MAX))
        self.lite = lite
        self.face(m)
        self.lantern(m)
        for h in self.hard:
            h(self, m)
        if 'quills' in sp:
            self.quills(m)
        return m

    def assemble(self):
        sp = self.sp
        self.trunk()
        self.legs()
        self.head()
        sp['extra'](self)
        # The cloth's and the lantern's bones; both need the neck.
        kp = self.nape + vec(-0.03, -0.09, 0.05)
        self.bone('scarf1', 'chest', kp)
        self.bone('scarf2', 'scarf1', kp + vec(0, -0.11, -0.01))
        lamp = self.s.cast(self.nape + vec(0, 0.0, -0.02), vec(*sp.get('lampat', (1, 0.42, -0.12))), 0.4)
        self.bone('lantern', 'chest', lamp + unit(vec(1, 0.3, 0)) * 0.034 + vec(0, 0, 0.012))
        coat, lite = self.coat(), self.coat(lite=True)
        cloth = self.scarf(coat)
        self.blanket(cloth, coat)
        k = sp['scale']
        for m in (coat.pack(), lite.pack(), cloth.pack()):
            m.V, m.fur = m.V * k, m.fur * k
        self.bones = {n: (p, tuple(x * k for x in at), ex) for n, (p, at, ex) in self.bones.items()}
        return coat, lite, cloth


# ------------------------------------------------------------------ export


def build(name):
    c = Critter(SPECIES[name]())
    coat, lite, cloth = c.assemble()
    head = (coat.V[coat.F][:, :, 1].mean(1) > (c.hc[1] - 0.09) * c.sp['scale']).mean()
    print('HH_MESH %s coat %d tris %d verts, lite %d tris, scarf %d tris, %d bones, %d%% in front' % (name, len(coat.F), len(coat.V), len(lite.F), len(cloth.F), len(c.bones), head * 100))
    return c, coat, lite, cloth


def export_glb(name, path):
    c, coat, lite, cloth = build(name)
    g = GAITS[c.sp['gait']]
    hip = (0, 0, c.mid[2] * c.sp['scale'])
    c.anim_group('tripod_a', hip, g)
    c.anim_group('tripod_b', hip, g)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    sc.write_glb(path, c.bones, [('coat', coat), ('lite', lite), ('scarf', cloth)], dict(g['life'], gait=c.sp['gait']), export_extras=True)
    print('HH_WROTE %s %d KB' % (path, os.path.getsize(path) // 1024))


# ------------------------------------------------------------------- render


def posed(m, c, pose):
    """Linear-blend skinning, for the portraits: bone -> (rx, ry, rz) in Blender degrees, or a shift."""
    names = list(c.bones)
    M = {}
    for n in names:
        parent, at, _ = c.bones[n]
        R = np.eye(4)
        r = pose.get(n)
        if r:
            at = vec(*at)
            R[:3, :3] = rot(*r)
            R[:3, 3] = at - R[:3, :3] @ at
        M[n] = (M[parent] if parent else np.eye(4)) @ R
    A = np.stack([M[n] for n in names])
    B = np.einsum('vb,bij->vij', m.W, A)
    V = np.einsum('vij,vj->vi', B[:, :3, :3], m.V) + B[:, :3, 3]
    N = unit(np.einsum('vij,vj->vi', B[:, :3, :3], m.N))
    return V, N


def show(name, m, V, N, material):
    me = bpy.data.meshes.new(name)
    me.from_pydata(V.tolist(), [], m.F.tolist())
    me.polygons.foreach_set('use_smooth', [True] * len(m.F))
    me.use_auto_smooth = True
    me.normals_split_custom_set_from_vertices(N.tolist())
    a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.column_stack([m.C, np.ones(len(m.C))]).reshape(-1).astype(np.float32))
    k = me.attributes.new('kind', 'FLOAT', 'POINT')
    k.data.foreach_set('value', m.kind.astype(np.float32))
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    me.materials.append(material)
    return ob


def shader(name, tint=None, hair=False):
    mt = bpy.data.materials.new(name)
    mt.use_nodes = True
    nt = mt.node_tree
    b = nt.nodes['Principled BSDF']
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'Col'
    col = at.outputs['Color']
    if tint is not None:
        mx = nt.nodes.new('ShaderNodeMixRGB')
        mx.blend_type = 'MULTIPLY'
        mx.inputs[0].default_value = 1
        mx.inputs[2].default_value = (*tint, 1)
        nt.links.new(col, mx.inputs[1])
        col = mx.outputs[0]
    nt.links.new(col, b.inputs['Base Color'])
    b.inputs['Specular'].default_value = 0.25
    if hair:
        b.inputs['Roughness'].default_value = 0.6
        b.inputs['Sheen'].default_value = 0.3
        return mt
    k = nt.nodes.new('ShaderNodeAttribute')
    k.attribute_name = 'kind'
    ramp = nt.nodes.new('ShaderNodeMapRange')
    ramp.inputs['From Max'].default_value = 0.5
    ramp.inputs['To Min'].default_value = 0.85
    ramp.inputs['To Max'].default_value = 0.08
    nt.links.new(k.outputs['Fac'], ramp.inputs['Value'])
    nt.links.new(ramp.outputs['Result'], b.inputs['Roughness'])
    glow = nt.nodes.new('ShaderNodeMapRange')
    glow.inputs['From Min'].default_value = 0.55
    glow.inputs['To Max'].default_value = 3.0
    nt.links.new(k.outputs['Fac'], glow.inputs['Value'])
    nt.links.new(col, b.inputs['Emission'])
    nt.links.new(glow.outputs['Result'], b.inputs['Emission Strength'])
    return mt


def hair(m, V, N, count):
    """Real strands for the renders: what the board's fur shells stand in for."""
    tri = V[m.F]
    furry = m.fur[m.F].mean(1)
    area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) * (furry > 0.0025)
    cum = np.cumsum(area) / area.sum()
    i = np.arange(count) + 0.5
    f = np.searchsorted(cum, frac(i * 0.7548776662))
    a, b = frac(i * 0.5698402909), hash1(i, 5.0)
    s = np.sqrt(a)
    w = np.stack([1 - s, s * (1 - b), s * b], 1)[:, :, None]
    F = m.F[f]
    P, Nn = (V[F] * w).sum(1), unit((N[F] * w).sum(1))
    C, L = (m.C[F] * w).sum(1), (m.fur[F] * w[:, :, 0]).sum(1)
    comb = vec(0, -1, -0.45) + (np.stack([hash1(i, 1.0), hash1(i, 2.0), hash1(i, 3.0)], 1) - 0.5) * 0.9
    comb = comb - Nn * np.einsum('ij,ij->i', comb, Nn)[:, None]
    L = L * (0.6 + 0.6 * hash1(i, 9.0))
    k = 5
    t = np.linspace(0, 1, k)
    X = P[:, None] + Nn[:, None] * (L[:, None] * (t - 0.28 * t ** 2))[..., None] + comb[:, None] * (L[:, None] * 0.75 * t ** 1.7)[..., None]
    me = bpy.data.meshes.new('fur')
    me.vertices.add(count * k)
    me.vertices.foreach_set('co', X.reshape(-1).astype(np.float32))
    e = np.arange(count * k).reshape(count, k)
    e = np.stack([e[:, :-1], e[:, 1:]], 2).reshape(-1)
    me.edges.add(len(e) // 2)
    me.edges.foreach_set('vertices', e.astype(np.int32))
    ra = me.attributes.new('thick', 'FLOAT', 'POINT')
    ra.data.foreach_set('value', np.tile(0.0011 * (1 - 0.8 * t), count).astype(np.float32))
    ca = me.attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    tone = (0.72 + 0.62 * t)[None, :, None] * (0.88 + 0.24 * hash1(i, 11.0))[:, None, None]
    col = np.clip(C[:, None] * tone, 0, 1)
    ca.data.foreach_set('color', np.concatenate([col, np.ones((count, k, 1))], 2).reshape(-1).astype(np.float32))
    lines = bpy.data.objects.new('lines', me)
    bpy.context.collection.objects.link(lines)
    lines.hide_render = True
    ob = bpy.data.objects.new('fur', bpy.data.hair_curves.new('fur'))
    bpy.context.collection.objects.link(ob)
    # Lines to strands: Cycles draws curves as real hair.
    ng = bpy.data.node_groups.new('strands', 'GeometryNodeTree')
    ng.inputs.new('NodeSocketGeometry', 'in')
    ng.outputs.new('NodeSocketGeometry', 'out')
    nodes, link = ng.nodes, ng.links.new
    chain = [nodes.new(n) for n in ('GeometryNodeObjectInfo', 'GeometryNodeMeshToCurve', 'GeometryNodeSetCurveRadius', 'GeometryNodeSetMaterial', 'NodeGroupOutput')]
    chain[0].inputs['Object'].default_value = lines
    link(chain[0].outputs['Geometry'], chain[1].inputs[0])
    for x, y in zip(chain[1:], chain[2:]):
        link(x.outputs[0], y.inputs[0])
    thick = nodes.new('GeometryNodeInputNamedAttribute')
    thick.data_type = 'FLOAT'
    thick.inputs['Name'].default_value = 'thick'
    link(next(o for o in thick.outputs if o.identifier == 'Attribute_Float'), chain[2].inputs['Radius'])
    chain[3].inputs['Material'].default_value = shader('hair', hair=True)
    ob.modifiers.new('strands', 'NODES').node_group = ng
    return ob


def stage(parts, scarf, strands):
    """An empty scene with the animal in it. Returns its bounding box."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    (coat, cv, cn), (cloth, sv, sn) = parts
    show('coat', coat, cv, cn, shader('coat'))
    show('scarf', cloth, sv, sn, shader('scarf', tint=lin(scarf)))
    hair(coat, cv, cn, strands)
    return np.minimum(cv.min(0), sv.min(0)), np.maximum(cv.max(0), sv.max(0))


def light(aim):
    def area(n, loc, energy, size, color):
        d = bpy.data.lights.new(n, 'AREA')
        d.energy, d.size, d.color = energy, size, color
        o = bpy.data.objects.new(n, d)
        o.location = loc
        bpy.context.collection.objects.link(o)
        o.constraints.new('TRACK_TO').target = aim
    area('key', (-1.5, 1.9, 1.7), 95, 1.2, (1.0, 0.86, 0.66))
    area('fill', (1.8, 1.4, 0.9), 26, 2.4, (0.68, 0.82, 1.0))
    area('rim', (0.9, -1.9, 1.6), 190, 0.8, (1.0, 0.78, 0.46))
    world = bpy.data.worlds.new('world')
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.30, 0.36, 0.34, 1)
    bg.inputs['Strength'].default_value = 0.55


def shoot(centre, radius, az, el, path, res, samples, lens=70, tight=0.85):
    sc_ = bpy.context.scene
    aim = bpy.data.objects.get('aim')
    if not aim:
        aim = bpy.data.objects.new('aim', None)
        bpy.context.collection.objects.link(aim)
    aim.location = centre
    if not sc_.camera:
        light(aim)
        d = bpy.data.cameras.new('cam')
        cam = bpy.data.objects.new('cam', d)
        bpy.context.collection.objects.link(cam)
        sc_.camera = cam
        cam.constraints.new('TRACK_TO').target = aim
    cam = sc_.camera
    cam.data.lens = lens
    el, az = math.radians(el), math.radians(az)
    dist = radius * tight / (18 / lens)
    cam.location = Vector(centre) + dist * Vector((math.cos(el) * math.sin(az), math.cos(el) * math.cos(az), math.sin(el)))
    sc_.render.engine = 'CYCLES'
    sc_.cycles.device = 'CPU'  # Todd's rule: ask before using the GPU.
    sc_.cycles.samples = samples
    sc_.cycles.use_denoising = True
    sc_.render.threads_mode = 'FIXED'
    sc_.render.threads = 14
    sc_.render.film_transparent = True
    sc_.render.resolution_x = sc_.render.resolution_y = res
    sc_.render.image_settings.file_format = 'PNG'
    sc_.render.image_settings.color_mode = 'RGBA'
    sc_.view_settings.view_transform = 'Filmic'
    sc_.view_settings.look = 'Medium High Contrast'
    out = os.path.abspath(path)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    sc_.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print('HH_WROTE %s' % out)


def portrait(name, path):
    c, coat, _, cloth = build(name)
    pose = dict(PORTRAIT_POSE, **c.sp.get('pose', {}))
    parts = [(m, *posed(m, c, pose)) for m in (coat, cloth)]
    lo, hi = stage(parts, PORTRAIT_SCARF, 60000)
    centre, radius = (lo + hi) / 2, float(np.linalg.norm(hi - lo)) / 2
    shoot(centre, radius, 34, 14, path, RES, SAMPLES)


# Head turned to the camera and tipped, a paw up: caught mid-thought, not mid-air.
PORTRAIT_POSE = {'head': (4, 7, -20), 'leg_fr': (32, 0, 0), 'shin_fr': (-62, 0, 0), 'paw_fr': (-20, 0, 0)}


def sheet(name, out):
    c, coat, lite, cloth = build(name)
    if flag('--lite'):
        coat = lite
    parts = [(m, m.V, m.N) for m in (coat, cloth)]
    lo, hi = stage(parts, arg('--scarf', '#3a86ff'), 45000)
    centre, radius = (lo + hi) / 2, float(np.linalg.norm(hi - lo)) / 2
    for view, az, el in (('front', 35, 14), ('back', 200, 48), ('side', 92, 8)):
        shoot(centre, radius, az, el, os.path.join(out, '%s-%s.png' % (name, view)), RES, SAMPLES)


names = arg('--species', '').split(',') if arg('--species', '') else list(SPECIES)
if flag('--export-glb'):
    for n in names:
        export_glb(n, os.path.join(GLB_DIR, 'racer-%s.glb' % n))
if flag('--portraits'):
    for n in names:
        portrait(n, os.path.join(PNG_DIR, '%s.png' % n))
if flag('--sheet'):
    for n in names:
        sheet(n, arg('--sheet', '.'))
