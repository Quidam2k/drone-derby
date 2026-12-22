"""A small signed-distance sculpting kit for the woodland racers (critters.py).

An animal is a list of soft shapes (balls, limbs, ears) blended into ONE skin.
The same distances that make the skin also give everything that has to agree
with it: which bone each point follows, what colour it is, how long its fur is
and how much daylight reaches it. So a haunch flows into a back, and the paint
and the bend flow with it.

    1.0 = one hex across, before racerModels.ts scales it.  Z up, +Y = forward.
    No randomness (every scatter is a fixed low-discrepancy sequence), no clock.
"""

import json
import math
import struct

import bpy
import numpy as np

# ------------------------------------------------------------------ numbers


def vec(*a):
    return np.array(a, dtype=np.float64)


def lin(h):
    """'#rrggbb' -> linear RGB."""
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def step(e0, e1, x):
    """smoothstep; e0 > e1 falls instead of rising."""
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t)
    return a + (b - a) * (t[..., None] if np.ndim(t) else t)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def rot(x=0, y=0, z=0):
    """Euler XYZ in degrees, the order Blender uses."""
    x, y, z = (math.radians(a) for a in (x, y, z))
    cx, sx, cy, sy, cz, sz = math.cos(x), math.sin(x), math.cos(y), math.sin(y), math.cos(z), math.sin(z)
    rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return rz @ ry @ rx


def frac(x):
    return x - np.floor(x)


def hash1(i, salt=0.0):
    return frac(np.sin(np.asarray(i, dtype=np.float64) * 127.1 + salt * 311.7) * 43758.5453)


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


# ------------------------------------------------------------------- shapes


def f_ball(c, r, R=None):
    c = vec(*c)
    r = vec(*r) if np.ndim(r) else vec(r, r, r)

    def f(P):
        q = P - c
        if R is not None:
            q = q @ R
        k0 = np.linalg.norm(q / r, axis=-1)
        k1 = np.linalg.norm(q / (r * r), axis=-1)
        return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)
    return f


def f_limb(a, b, ra, rb):
    a, b = vec(*a), vec(*b)
    ba = b - a
    n = float(ba @ ba)

    def f(P):
        pa = P - a
        t = np.clip(pa @ ba / n, 0, 1)
        return np.linalg.norm(pa - t[..., None] * ba, axis=-1) - (ra + (rb - ra) * t)
    return f


def f_ear(base, tip, front, width, thick, shape, cup):
    """A leaf: `shape(u)` is its half-width profile along base -> tip (0..1).

    `front` is the way the hollow faces; `cup` is how far the rim curls toward it.
    """
    base, tip = vec(*base), vec(*tip)
    ax = tip - base
    L = float(np.linalg.norm(ax))
    ax = ax / L
    w = vec(*front)
    w = w - ax * (w @ ax)
    w /= np.linalg.norm(w)
    v = np.cross(ax, w)

    def local(P):
        q = P - base
        return q @ ax / L, q @ v, q @ w

    def f(P):
        u, s, t = local(P)
        uc = np.clip(u, 0.0, 1.0)
        W = np.maximum(shape(uc) * width, 1e-3)
        t = t - cup * (s / width) ** 2 * width + cup * 0.25 * width
        T = thick * (0.45 + 0.55 * (1 - uc))
        k = np.sqrt((s / W) ** 2 + (t / T) ** 2)
        d = (k - 1) * np.minimum(W, T)
        # Past the ends, the way out is along the ear.
        over = np.maximum(np.maximum(-u, u - 1), 0) * L
        return np.where(over > 0, np.hypot(np.maximum(d, 0), over), d)
    f.local = local
    f.width = width
    f.shape = shape
    return f


def leaf(u):  # hare: narrow root, widest a third up, rounded tip
    return np.sqrt(np.clip(np.sin(math.pi * np.clip(0.1 + 0.9 * u, 0, 1) ** 0.8), 0, 1)) * (1 - 0.25 * u)


def triangle(u):  # fox, squirrel: broad root, pointed tip
    return np.clip(1.12 * (1 - u) ** 0.72, 0.02, 1)


def disc(u):  # mouse, stoat, badger: round
    return np.sqrt(np.clip(1 - (np.clip(u, 0, 1) * 1.55 - 0.55) ** 2, 0.02, 1))


class Part:
    def __init__(self, fn, k, bone, col, fur, cut):
        self.fn, self.k, self.bone, self.col, self.fur, self.cut = fn, k, bone, col, fur, cut


class Sculpt:
    """The skin of one animal."""

    def __init__(self):
        self.parts = []

    def _add(self, fn, bone, col, fur=1.0, k=0.03, cut=False):
        self.parts.append(Part(fn, k, bone, col, fur, cut))
        return fn

    def ball(self, c, r, bone, col, fur=1.0, k=0.03, R=None):
        return self._add(f_ball(c, r, R), bone, col, fur, k)

    def limb(self, a, b, ra, rb, bone, col, fur=1.0, k=0.03):
        return self._add(f_limb(a, b, ra, rb), bone, col, fur, k)

    def ear(self, *a, bone, col, fur=0.25, k=0.02, **kw):
        return self._add(f_ear(*a, **kw), bone, col, fur, k)

    def cut(self, fn, k=0.015):
        self._add(fn, None, None, 0, k, True)

    def field(self, P):
        d = None
        for p in self.parts:
            e = p.fn(P)
            if p.cut:
                d = -smin(-d, e, p.k)
            else:
                d = e if d is None else smin(d, e, p.k)
        return d

    def normal(self, P, eps=0.0025):
        out = np.empty_like(P)
        for i in range(3):
            e = np.zeros(3)
            e[i] = eps
            out[:, i] = self.field(P + e) - self.field(P - e)
        return unit(out)

    def _soft(self, P, tau):
        """How much each solid part owns each point, 0..1, summing to 1."""
        solid = [p for p in self.parts if not p.cut]
        D = np.stack([p.fn(P) for p in solid], axis=1)
        W = np.exp(-(D - D.min(axis=1, keepdims=True)) / tau)
        return solid, W / W.sum(axis=1, keepdims=True)

    def weights(self, P, bones, tau=0.014):
        """Bone weights, `len(P) x len(bones)`: each point follows the shapes nearest it."""
        solid, W = self._soft(P, tau)
        out = np.zeros((len(P), len(bones)))
        for i, p in enumerate(solid):
            if isinstance(p.bone, str):
                out[:, bones.index(p.bone)] += W[:, i]
            else:  # (bone A, bone B, point a, point b): slides from one to the other
                A, B, a, b = p.bone
                ab = vec(*b) - vec(*a)
                t = step(0, 1, (P - vec(*a)) @ ab / (ab @ ab))
                out[:, bones.index(A)] += W[:, i] * (1 - t)
                out[:, bones.index(B)] += W[:, i] * t
        return out

    def colour(self, P, palette, tau=0.006):
        solid, W = self._soft(P, tau)
        return W @ np.stack([palette[p.col] for p in solid])

    def owned(self, P, tags, tau=0.010):
        """How much of each point belongs to shapes with these colour tags."""
        solid, W = self._soft(P, tau)
        return W @ np.array([float(p.col in tags) for p in solid])

    def fur(self, P, tau=0.012):
        solid, W = self._soft(P, tau)
        return W @ np.array([p.fur for p in solid])

    def shade(self, P, N):
        """Baked ambient occlusion, 0 (a crease) .. 1 (open)."""
        occ = np.zeros(len(P))
        for h, w in ((0.012, 1.0), (0.025, 0.9), (0.05, 0.7), (0.1, 0.45)):
            occ += np.maximum(0, h - self.field(P + N * h)) / h * w
        return np.clip(1 - occ / 2.2, 0, 1)

    def cast(self, origin, direction, reach=0.6):
        """The skin seen from `origin + direction * reach`, looking back at the origin."""
        o, d = np.atleast_2d(origin).astype(float), unit(np.atleast_2d(direction).astype(float))
        t = np.full(max(len(o), len(d)), float(reach))
        for _ in range(70):
            t -= self.field(o + d * t[:, None]) * 0.8
        P = o + d * t[:, None]
        return P if np.ndim(direction) > 1 else P[0]

    def leave(self, origin, direction):
        """Where a ray from inside the body first comes out."""
        o, d = np.atleast_2d(origin).astype(float), unit(np.atleast_2d(direction).astype(float))
        t = np.zeros(max(len(o), len(d)))
        for _ in range(60):
            t += np.maximum(-self.field(o + d * t[:, None]), 0) * 0.9
        return o + d * t[:, None]

    def mesh(self, lo, hi, cell, faces, detail=None):
        """The skin as triangles: surface nets, thinned to `faces`, laid back on the true surface.

        `detail(P)` in 0..1 keeps more triangles where it is high (faces, ears).
        """
        V, F = surface_nets(self.field, vec(*lo), vec(*hi), cell)
        V, F = decimate(V, F, faces, None if detail is None else detail(V))
        # Thinning leaves slivers and the odd fold: slide points along the skin until it lies flat.
        E = np.unique(np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1), axis=0)
        links = np.zeros(len(V))
        np.add.at(links, E.reshape(-1), 1)
        for i in range(9):
            N = self.normal(V)
            if i < 6:
                pull = np.zeros_like(V)
                np.add.at(pull, E[:, 0], V[E[:, 1]])
                np.add.at(pull, E[:, 1], V[E[:, 0]])
                pull = pull / links[:, None] - V
                # Not where the skin is thin: an ear's rim would creep inward.
                thick = step(0.004, 0.018, -self.field(V - N * 0.022))[:, None]
                V = V + 0.35 * thick * (pull - N * np.einsum('ij,ij->i', pull, N)[:, None])
            V = V - N * np.clip(self.field(V), -0.006, 0.006)[:, None] * 0.9
        # On a knife edge (an ear's rim) the field has no one way out: trust the triangles there.
        N, flat = self.normal(V), smooth_normals(V, F)
        if float(np.einsum('ij,ij->', N, flat)) < 0:
            flat = -flat
        thin = step(0.6, 0.2, np.einsum('ij,ij->i', N, flat))
        N = mix(N, flat, thin)
        lost = np.linalg.norm(N, axis=1) < 0.3  # the two disagreed outright
        N = unit(np.where(lost[:, None], flat, N))
        N[np.linalg.norm(N, axis=1) < 0.5] = (0, 0, 1)  # the corner of a sliver
        used, F = np.unique(F, return_inverse=True)
        return V[used], N[used], F.reshape(-1, 3)


# ------------------------------------------------------------------ meshing


def surface_nets(field, lo, hi, h):
    n = np.ceil((hi - lo) / h).astype(int) + 1
    ax = [lo[i] + np.arange(n[i]) * h for i in range(3)]
    f = np.empty(tuple(n), dtype=np.float32)
    yz = np.stack(np.meshgrid(ax[1], ax[2], indexing='ij'), axis=-1).reshape(-1, 2)
    for i, x in enumerate(ax[0]):
        P = np.column_stack([np.full(len(yz), x), yz])
        f[i] = field(P).reshape(n[1], n[2])
    s = f < 0
    m = n - 1
    idx = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]

    def corner(a, c):
        return a[c[0]:c[0] + m[0], c[1]:c[1] + m[1], c[2]:c[2] + m[2]]
    count = sum(corner(s, c).astype(np.int8) for c in idx)
    active = (count > 0) & (count < 8)
    cells = np.argwhere(active)
    ids = -np.ones(tuple(m), dtype=np.int64)
    ids[active] = np.arange(len(cells))
    pos = np.zeros((len(cells), 3))
    hits = np.zeros(len(cells))
    for a in idx:
        for axis in range(3):
            if a[axis]:
                continue
            b = list(a)
            b[axis] = 1
            fa, fb = corner(f, a)[active], corner(f, b)[active]
            cross = (fa < 0) != (fb < 0)
            t = np.where(cross, fa / np.where(cross, fa - fb, 1), 0)
            p = np.tile(np.array(a, dtype=np.float64), (len(cells), 1))
            p[:, axis] += t
            pos += p * cross[:, None]
            hits += cross
    V = lo + (cells + pos / hits[:, None]) * h
    quads = []
    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        sl0 = [slice(1, m[i]) for i in range(3)]
        sl0[axis] = slice(0, m[axis])
        sl1 = list(sl0)
        sl1[axis] = slice(1, m[axis] + 1)
        a, b = s[tuple(sl0)], s[tuple(sl1)]
        at = np.argwhere(a != b)
        if not len(at):
            continue
        inside = a[a != b]
        base = at + np.array([0 if i == axis else 1 for i in range(3)])
        du, dv = np.zeros(3, int), np.zeros(3, int)
        du[u], dv[v] = 1, 1
        g = lambda q: ids[q[:, 0], q[:, 1], q[:, 2]]  # noqa: E731
        q = np.stack([g(base - du - dv), g(base - dv), g(base), g(base - du)], axis=1)
        q[~inside] = q[~inside][:, ::-1]
        quads.append(q)
    Q = np.concatenate(quads)
    return V, np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])


def to_object(name, V, F):
    me = bpy.data.meshes.new(name)
    me.from_pydata(V.tolist(), [], F.tolist())
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


KEEP = 0.0004  # how hard `detail` holds on, against the thinning's own error measure


def decimate(V, F, faces, detail):
    if len(F) <= faces:
        return V, F
    ob = to_object('decimate', V, F)
    m = ob.modifiers.new('d', 'DECIMATE')
    m.ratio = faces / len(F)
    m.use_symmetry = True
    m.symmetry_axis = 'X'
    m.use_collapse_triangulate = True
    if detail is not None:
        g = ob.vertex_groups.new(name='keep')
        # 0.5 is thinned as usual; toward 1 an edge costs more to remove. (Below 0.5 it
        # costs less than nothing, and whole limbs vanish.)
        w = np.round(0.5 + 0.5 * np.clip(detail, 0, 1), 2)
        for level in np.unique(w):
            g.add(np.nonzero(w == level)[0].tolist(), float(level), 'REPLACE')
        m.vertex_group = 'keep'
        m.vertex_group_factor = KEEP
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    me.calc_loop_triangles()
    v = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', v)
    t = np.empty(len(me.loop_triangles) * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('vertices', t)
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob, do_unlink=True)
    return v.reshape(-1, 3), t.reshape(-1, 3)


# ---------------------------------------------------------- hard little parts


def icosphere(subdiv):
    g = (1 + 5 ** 0.5) / 2
    V = [(-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g),
         (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1)]
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6),
         (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10),
         (8, 6, 7), (9, 8, 1)]
    V = [unit(vec(*v)) for v in V]
    for _ in range(subdiv):
        seen, out = {}, []

        def mid(a, b):
            key = (min(a, b), max(a, b))
            if key not in seen:
                seen[key] = len(V)
                V.append(unit(V[a] + V[b]))
            return seen[key]
        for a, b, c in F:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            out += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        F = out
    return np.array(V), np.array(F)


def grid_faces(nu, nv, wrap_v=False):
    """Triangles over an nu x nv grid of vertices (row-major in u)."""
    F = []
    for i in range(nu - 1):
        for j in range(nv if wrap_v else nv - 1):
            a, b = i * nv + j, i * nv + (j + 1) % nv
            F += [(a, b, b + nv), (a, b + nv, a + nv)]
    return np.array(F)


def smooth_normals(V, F):
    n = np.zeros_like(V)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    for i in range(3):
        np.add.at(n, F[:, i], fn)
    return unit(n)


def tube(points, radii, sides=6, closed=False):
    """A round tube through points; its rings are carried along without twisting."""
    P = np.array(points, dtype=np.float64)
    T = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)) if closed else unit(np.gradient(P, axis=0))
    side = np.cross(T[0], (0, 0, 1) if abs(T[0][2]) < 0.9 else (1, 0, 0))
    V, N = [], []
    for p, t, r in zip(P, T, radii):
        side = unit(side - t * (side @ t))
        up = np.cross(t, side)
        a = np.arange(sides) / sides * 2 * math.pi
        n = np.cos(a)[:, None] * side + np.sin(a)[:, None] * up
        N.append(n)
        V.append(p + n * r)
    F = grid_faces(len(P), sides, wrap_v=True)
    if closed:
        a, b = (len(P) - 1) * sides + np.arange(sides), np.arange(sides)
        a2, b2 = np.roll(a, -1), np.roll(b, -1)
        F = np.concatenate([F, np.column_stack([a, a2, b2]), np.column_stack([a, b2, b])])
    V, N = np.concatenate(V), np.concatenate(N)
    return V, N, F[:, ::-1] if _inward(V, N, F) else F


def _inward(V, N, F):
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    return float(np.einsum('ij,ij->', fn, N[F[:, 0]])) < 0


class Mesh:
    """Vertices with everything the game needs to know about each one."""

    # What a vertex is made of: fur and cloth are matte; eyes and noses shine; the lantern glows.
    MATTE, GLOSS, GLOW = 0.0, 0.5, 1.0

    def __init__(self):
        self.V, self.N, self.C, self.fur, self.kind, self.W, self.F = [], [], [], [], [], [], []
        self.n = 0

    def add(self, V, N, F, col, W, fur=0.0, kind=0.0):
        n = len(V)
        if _inward(V, N, np.asarray(F)):
            F = np.asarray(F)[:, ::-1]
        self.V.append(V)
        self.N.append(N)
        self.C.append(np.broadcast_to(col, (n, 3)).copy())
        self.W.append(np.broadcast_to(W, (n, np.shape(W)[-1])).copy())
        self.fur.append(np.broadcast_to(fur, n).copy())
        self.kind.append(np.broadcast_to(kind, n).copy())
        self.F.append(np.asarray(F) + self.n)
        self.n += n

    def pack(self):
        for k in ('V', 'N', 'C', 'W', 'fur', 'kind', 'F'):
            v = getattr(self, k)
            if isinstance(v, list):
                setattr(self, k, np.concatenate(v))
        return self


# --------------------------------------------------------------------- .glb

FUR_MAX = 0.1  # the fur length stored as 1.0; racerFur.ts multiplies it back


def anim_group(name, bones, pivot):
    """One of RobotRig's two leg groups; returns its extras. It holds no legs (critterLife.ts moves
    those one by one): the rig reads its gait to keep the lantern light clear of a striding paw."""
    extras = {}
    bones[name] = ('root', pivot, extras)
    return extras


def write_glb(path, bones, prims, extras, export_extras):
    """One skinned mesh, one primitive per material, on a skeleton with no rest rotations.

    `bones`: name -> (parent name | None, position, extras).  Everything small is stored
    small: the bone weights, the fur and the finish are single bytes.
    """
    names = list(bones)
    axis = lambda a: np.column_stack([a[:, 0], a[:, 2], -a[:, 1]])  # noqa: E731  Blender -> glTF
    blob, views, accessors = bytearray(), [], []

    def put(a, kind, comp, target=None, norm=False, bounds=False):
        while len(blob) % 4:
            blob.append(0)
        view = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': a.nbytes}
        if target:
            view['target'] = target
        if a.ndim > 1 and a[0].nbytes % 4 == 0 and target == 34962:
            view['byteStride'] = a[0].nbytes
        views.append(view)
        acc = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(a), 'type': kind}
        if norm:
            acc['normalized'] = True
        if bounds:
            acc['min'], acc['max'] = a.min(0).tolist(), a.max(0).tolist()
        accessors.append(acc)
        blob.extend(a.tobytes())
        return len(accessors) - 1

    materials, primitives = [], []
    for name, m in prims:
        # A zero normal is a NaN in the shader, and the bloom would spread it over the screen.
        assert np.linalg.norm(m.N, axis=1).min() > 0.5, name
        W = m.W.copy()
        cutoff = np.sort(W, axis=1)[:, -4][:, None]
        W[W < cutoff] = 0
        order = np.argsort(-W, axis=1)[:, :4]
        w = np.take_along_axis(W, order, 1)
        w = np.round(w / w.sum(1, keepdims=True) * 255).astype(np.int32)
        w[:, 0] += 255 - w.sum(1)
        order = np.where(w > 0, order, 0)
        rgba = np.column_stack([m.C, np.ones(len(m.C))])
        uv = np.column_stack([m.fur / FUR_MAX, m.kind, np.zeros((len(m.V), 2))])
        u8 = lambda a: np.round(np.clip(a, 0, 1) * 255).astype(np.uint8)  # noqa: E731
        n = len(m.V)
        # The fur + finish pair is padded to 4 bytes; its accessor reads the first two.
        attrs = {
            'POSITION': put(axis(m.V).astype(np.float32), 'VEC3', 5126, 34962, bounds=True),
            'NORMAL': put(axis(m.N).astype(np.float32), 'VEC3', 5126, 34962),
            'COLOR_0': put(np.round(np.clip(rgba, 0, 1) * 65535).astype(np.uint16), 'VEC4', 5123, 34962, True),
            'TEXCOORD_0': put(u8(uv), 'VEC2', 5121, 34962, True),
            'JOINTS_0': put(order.astype(np.uint8), 'VEC4', 5121, 34962),
            'WEIGHTS_0': put(w.astype(np.uint8), 'VEC4', 5121, 34962, True),
        }
        assert n < 65536
        materials.append({'name': name, 'pbrMetallicRoughness': {
            'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0, 'roughnessFactor': 0.9}})
        primitives.append({'attributes': attrs, 'material': len(materials) - 1, 'mode': 4,
                           'indices': put(m.F.reshape(-1).astype(np.uint16), 'SCALAR', 5123, 34963)})

    P = np.array([bones[b][1] for b in names], dtype=np.float64)
    G = axis(P)
    inv = np.tile(np.eye(4, dtype=np.float32), (len(names), 1, 1))
    inv[:, 3, :3] = -G  # column-major: the translation is the last four numbers
    # Nodes: 0 the racer, 1 its mesh, then the bones.
    nodes = [{'name': 'racer', 'children': [1], 'extras': extras if export_extras else {}}, {'name': 'coat', 'mesh': 0, 'skin': 0}]
    for i, b in enumerate(names):
        parent, _, ex = bones[b]
        at = G[i] - (G[names.index(parent)] if parent else 0)
        node = {'name': 'anim_' + b, 'translation': [round(float(x), 6) for x in at]}
        if ex and export_extras:
            node['extras'] = ex
        nodes.append(node)
        nodes[2 + names.index(parent) if parent else 0].setdefault('children', []).append(2 + i)
    doc = {
        'asset': {'version': '2.0', 'generator': 'Hedgerow Hustle critters.py'},
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes,
        'meshes': [{'name': 'coat', 'primitives': primitives}],
        'materials': materials,
        'skins': [{'joints': [2 + i for i in range(len(names))], 'inverseBindMatrices': put(inv, 'MAT4', 5126)}],
        'accessors': accessors, 'bufferViews': views,
    }
    while len(blob) % 4:
        blob.append(0)
    doc['buffers'] = [{'byteLength': len(blob)}]
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(text) + 8 + len(blob)))
        f.write(struct.pack('<I4s', len(text), b'JSON') + text)
        f.write(struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
