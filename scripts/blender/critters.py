"""Hedgerow Hustle -- the ten woodland racers, modelled in Blender.

Run headless (never opens a window):

    blender --background --python scripts/blender/critters.py -- --export-glb
    blender --background --python scripts/blender/critters.py -- --portraits
    blender --background --python scripts/blender/critters.py -- --species fox --portraits

(or `npm run art:racers`, which does both.)

`--export-glb` writes public/models/racer-<species>.glb for the hex board;
`--portraits` writes public/racers/<species>.png, a transparent 3/4 head-and-
shoulders render of the SAME `build(species)`, so the pick screen shows the
animal you will see on the board.

ONE parametric critter, ten rows of data. Every racer is a quadruped built
from the same parts -- body, legs, head, snout, eyes, ears, tail, scarf -- and
the species table picks the ear and tail type, the proportions, the palette
and an optional extra (badger mask, hedgehog spines, mole star-nose...). The
silhouette carries the species at a tile's size; colour only finishes it.

The SCARF is the seat colour. Its material is named `scarf` and is white in
the .glb; hexScene.ts finds it by name on each racer's cloned materials and
tints it to the player's seat. Each species is unique within a game, so the
animal itself tells players apart even without colour.

CPU ONLY (Todd's standing rule: ask before using the GPU): `cycles.device`
is pinned to CPU and the compute-device preference is never touched.

Units: 1.0 = one hex across flats. Z up; every critter faces +Y (north),
which glTF delivers as three.js -Z, the same frame as the robot chassis.
Deterministic: no randomness, no clock.
"""

import bpy
import math
import os
import sys
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import anim_group, arg, flag, srgb, mat, finish  # noqa: E402

GLB_DIR = arg('--glb-dir', 'public/models')
PNG_DIR = arg('--png-dir', 'public/racers')
RES = int(arg('--res', '256'))
SAMPLES = int(arg('--samples', '64'))

# Portrait scarf: one woodland green for all ten, since a portrait belongs to no seat.
PORTRAIT_SCARF = '#3d7a5a'

# -------------------------------------------------------------- the roster
# size: overall scale. body: (half-width, half-length, half-height).
# head: radius. snout: (length, radius). ears / tail: a type below.
# fur / pale / dark / pink: the palette. extra: one species flourish.

SPECIES = {
    'hare': dict(size=1.0, body=(0.15, 0.21, 0.14), legs=0.10, head=0.12, snout=(0.07, 0.055),
                 ears='long', tail='puff', fur='#a9845a', pale='#f1e6d2', dark='#2a2018',
                 pink='#e3a29a', extra='haunch'),
    'badger': dict(size=1.12, body=(0.18, 0.22, 0.13), legs=0.06, head=0.12, snout=(0.09, 0.06),
                   ears='small', tail='stub', fur='#77797d', pale='#f2f0ea', dark='#1c1c20',
                   pink='#c98d8d', extra='mask'),
    'otter': dict(size=1.05, body=(0.12, 0.26, 0.11), legs=0.05, head=0.105, snout=(0.07, 0.065),
                  ears='small', tail='flat', fur='#6b4a32', pale='#b8916a', dark='#1e1612',
                  pink='#b07a6a', extra='belly', muzzle=True),
    'mouse': dict(size=0.8, body=(0.14, 0.18, 0.13), legs=0.05, head=0.115, snout=(0.08, 0.05),
                  ears='round', tail='string', fur='#a2978b', pale='#e6ddd0', dark='#1d1816',
                  pink='#e8a5a5', extra='belly'),
    'squirrel': dict(size=0.88, body=(0.13, 0.18, 0.13), legs=0.07, head=0.11, snout=(0.06, 0.05),
                     ears='tufted', tail='plume', fur='#b5562a', pale='#f0dcc0', dark='#2a1a12',
                     pink='#d89080', extra='belly'),
    'mole': dict(size=0.9, body=(0.16, 0.2, 0.12), legs=0.035, head=0.1, snout=(0.1, 0.045),
                 ears='none', tail='stub', fur='#2f2b30', pale='#5a5258', dark='#141214',
                 pink='#ea9aa6', extra='star'),
    'hedgehog': dict(size=0.9, body=(0.17, 0.2, 0.13), legs=0.04, head=0.1, snout=(0.09, 0.045),
                     ears='small', tail='none', fur='#c9a77f', pale='#e8d6bb', dark='#1a1410',
                     pink='#d79a8a', extra='spines', spine='#4a3a2c'),
    'fox': dict(size=1.05, body=(0.13, 0.22, 0.12), legs=0.1, head=0.11, snout=(0.11, 0.05),
                ears='pointed', tail='brush', fur='#d4692a', pale='#f4ede2', dark='#2a2220',
                pink='#c98070', extra='bib'),
    'shrew': dict(size=0.78, body=(0.13, 0.19, 0.11), legs=0.04, head=0.095, snout=(0.14, 0.035),
                  ears='small', tail='thin', fur='#6e5a4c', pale='#a89584', dark='#1a1512',
                  pink='#d99a94', extra='belly'),
    'stoat': dict(size=0.95, body=(0.1, 0.27, 0.1), legs=0.07, head=0.095, snout=(0.07, 0.045),
                  ears='small', tail='blacktip', fur='#9a6a3e', pale='#f0e2c4', dark='#1c1a1a',
                  pink='#d39484', extra='belly', muzzle=True),
}


# ------------------------------------------------------------------- gaits
# How each species walks. The legs ride on the robot rig's two tripod groups
# (`anim_tripod_a` / `_b`, half a cycle apart; src/components/board3d/robots.ts),
# so a gait is just WHICH legs share a group plus three numbers:
#
#   trot   -- diagonal pairs, front-left with back-right. Most quadrupeds.
#   bound  -- front pair against back pair, with the body hopping between.
#   scurry -- a trot with a short, quick stride: small things in a hurry.
#
# stride / lift / hop are WORLD tiles on the board (after hexScene's scale), so
# the rig can keep the planted feet from skating whatever the model's size.
# They ride to three.js as glTF extras on the empties (node.userData).

GAITS = {
    'trot': dict(stride=0.06, lift=0.05, hop=0.0),
    'bound': dict(stride=0.09, lift=0.06, hop=0.045),
    'scurry': dict(stride=0.035, lift=0.03, hop=0.0),
}

SPECIES_GAIT = {
    'hare': 'bound', 'squirrel': 'bound',
    'mouse': 'scurry', 'shrew': 'scurry',
}


def gait_of(name):
    return SPECIES_GAIT.get(name, 'trot')


class Mats:
    def __init__(self, sp, scarf_hex):
        self.FUR = mat('fur', srgb(sp['fur']), rough=0.85)
        self.PALE = mat('pale', srgb(sp['pale']), rough=0.85)
        self.DARK = mat('dark', srgb(sp['dark']), rough=0.6)
        self.PINK = mat('pink', srgb(sp['pink']), rough=0.55)
        self.EYE = mat('eye', srgb('#0c0a0a'), rough=0.08, coat=1.0)
        self.SHINE = mat('shine', srgb('#ffffff'), rough=0.2, emit=srgb('#ffffff'), emit_strength=1.5)
        self.SPINE = mat('spine', srgb(sp.get('spine', sp['dark'])), rough=0.7)
        # The seat colour. Named so hexScene.ts can find and tint it.
        self.SCARF = mat('scarf', srgb(scarf_hex), rough=0.75)


# ----------------------------------------------------------------- shapes


def blob(name, center, radii, material, rot=(0, 0, 0), subdiv=2):
    """Scaled icosphere. Icosphere, not UV sphere: see common.dome on why."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1.0, location=center)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = radii
    ob.rotation_euler = tuple(math.radians(a) for a in rot)
    ob.data.materials.append(material)
    bpy.ops.object.shade_smooth()
    return ob


def cone(name, p0, p1, r0, r1, material, verts=8):
    """Cone/frustum from p0 (radius r0) to p1 (radius r1)."""
    v = Vector(p1) - Vector(p0)
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r0, radius2=r1, depth=v.length,
                                    location=(Vector(p0) + Vector(p1)) / 2)
    ob = bpy.context.active_object
    ob.name = name
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = v.to_track_quat('Z', 'Y')
    ob.data.materials.append(material)
    bpy.ops.object.shade_smooth()
    return ob


def ring(name, center, major, minor, tilt_x, material):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=18,
                                     minor_segments=8, location=center,
                                     rotation=(math.radians(tilt_x), 0, 0))
    ob = bpy.context.active_object
    ob.name = name
    ob.data.materials.append(material)
    bpy.ops.object.shade_smooth()
    return ob


def slab(name, center, size, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = size
    ob.rotation_euler = tuple(math.radians(a) for a in rot)
    return finish(ob, material, 0.2, 2)


# ------------------------------------------------------------------ critter


def critter(sp, M):
    bw, bl, bh = sp['body']
    leg = sp['legs']
    hr = sp['head']
    sl, sr = sp['snout']
    bz = leg + bh * 0.75  # body centre height

    # Body, and a pale belly or bib under it.
    blob('body', (0, 0, bz), (bw, bl, bh), M.FUR)
    if sp['extra'] in ('belly', 'bib'):
        blob('belly', (0, bl * 0.12, bz - bh * 0.28), (bw * 0.82, bl * 0.8, bh * 0.75), M.PALE)
    if sp['extra'] == 'haunch':
        for sx in (-1, 1):
            blob('haunch', (sx * bw * 0.55, -bl * 0.45, bz - bh * 0.05), (bw * 0.5, bl * 0.5, bh * 0.75), M.FUR)

    # Legs: short posts with a dark foot, split into the two gait groups.
    leg_mat = M.DARK if sp['extra'] in ('mask', 'bib') else M.FUR
    bound = sp['gait'] == 'bound'
    pairs = {'a': [], 'b': []}
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * bw * 0.6, sy * bl * 0.6
            leg = cone('leg', (x, y, 0.02), (x, y, bz - bh * 0.3), 0.032, 0.04, leg_mat)
            foot = blob('foot', (x, y + 0.015, 0.018), (0.034, 0.045, 0.02), M.DARK if leg_mat is M.FUR else leg_mat)
            # bound: front legs (+Y) together; trot / scurry: the diagonals.
            key = 'a' if (sy > 0 if bound else sx * sy < 0) else 'b'
            pairs[key] += [leg, foot]
    hip = (0, 0, bz - bh * 0.3)
    g = GAITS[sp['gait']]
    for empty in (anim_group('tripod_a', hip, pairs['a']), anim_group('tripod_b', hip, pairs['b'])):
        empty['gait_stride'] = g['stride']
        empty['gait_lift'] = g['lift']
        empty['gait_hop'] = g['hop']

    # Head forward and up off the body.
    hy = bl * 0.95 + hr * 0.35
    hz = bz + bh * 0.55
    head_mat = M.PALE if sp['extra'] == 'mask' else M.FUR
    blob('head', (0, hy, hz), (hr, hr * 1.02, hr * 0.95), head_mat, subdiv=3)

    # Snout and nose.
    sy0 = hy + hr * 0.7
    snout_mat = M.PALE if sp['extra'] in ('mask', 'bib') or sp.get('muzzle') else M.FUR
    blob('snout', (0, sy0 + sl * 0.45, hz - hr * 0.22), (sr, sl * 0.75, sr * 0.85), snout_mat, rot=(-8, 0, 0))
    tip = (0, sy0 + sl * 1.05, hz - hr * 0.22 - sl * 0.08)
    nose_mat = M.PINK if sp['extra'] == 'star' or sp['ears'] == 'round' else M.DARK
    blob('nose', tip, (sr * 0.45, sr * 0.38, sr * 0.38), nose_mat)
    if sp['extra'] == 'star':
        for i in range(10):
            a = math.radians(i * 36)
            p = (tip[0] + math.cos(a) * sr * 0.75, tip[1] + 0.006, tip[2] + math.sin(a) * sr * 0.75)
            blob('star', p, (0.012, 0.022, 0.012), M.PINK, subdiv=1)
        for sx in (-1, 1):  # the digging paws, turned out like shovels
            blob('paw', (sx * bw * 0.7, bl * 0.9, 0.03), (0.042, 0.036, 0.015), M.PINK, rot=(0, sx * 35, sx * 20))

    # Badger mask: two dark stripes from the snout over the eyes.
    if sp['extra'] == 'mask':
        for sx in (-1, 1):
            blob('stripe', (sx * hr * 0.4, hy + hr * 0.2, hz + hr * 0.22),
                 (hr * 0.34, hr * 1.1, hr * 0.7), M.DARK, rot=(-12, 0, 0))

    # Eyes, with a catch-light.
    for sx in (-1, 1):
        e = (sx * hr * 0.5, hy + hr * 0.72, hz + hr * 0.2)
        blob('eye', e, (hr * 0.16, hr * 0.13, hr * 0.17), M.EYE, subdiv=2)
        blob('shine', (e[0] + sx * hr * 0.02, e[1] + hr * 0.1, e[2] + hr * 0.07), (hr * 0.045,) * 3, M.SHINE, subdiv=1)

    ears(sp, M, hy, hz, hr)
    tail(sp, M, bl, bz, bh)
    if sp['extra'] == 'spines':
        spines(sp, M, bw, bl, bh, bz, hy, hr)

    # The scarf round the neck, with a tail of cloth flying back over the shoulder.
    ny, nz = bl * 0.82, bz + bh * 0.42
    ring('scarf', (0, ny, nz), hr * 0.86, 0.042, 62, M.SCARF)
    slab('scarf_end', (bw * 0.45, ny - 0.11, nz + 0.01), (0.05, 0.16, 0.014), M.SCARF, rot=(-18, 10, -14))


def ears(sp, M, hy, hz, hr):
    kind = sp['ears']
    for sx in (-1, 1):
        if kind == 'long':
            base = (sx * hr * 0.35, hy - hr * 0.2, hz + hr * 0.75)
            c = (base[0] + sx * 0.03, base[1] - 0.05, base[2] + 0.15)
            blob('ear', c, (0.038, 0.022, 0.17), M.FUR, rot=(-22, sx * 12, 0))
            blob('ear_in', (c[0], c[1] + 0.014, c[2] + 0.01), (0.022, 0.012, 0.13), M.PINK, rot=(-22, sx * 12, 0))
        elif kind == 'round':
            c = (sx * hr * 0.72, hy - hr * 0.15, hz + hr * 0.78)
            blob('ear', c, (0.075, 0.016, 0.07), M.FUR, rot=(-10, 0, sx * -18))
            blob('ear_in', (c[0], c[1] + 0.01, c[2]), (0.052, 0.01, 0.05), M.PINK, rot=(-10, 0, sx * -18))
        elif kind in ('pointed', 'tufted'):
            p0 = Vector((sx * hr * 0.5, hy - hr * 0.1, hz + hr * 0.62))
            p1 = p0 + Vector((sx * 0.03, -0.02, 0.12))
            cone('ear', p0, p1, 0.05, 0.004, M.FUR, verts=6)
            if kind == 'pointed':
                tipb = p0 + (p1 - p0) * 0.6
                cone('ear_tip', tipb, p1 + (p1 - p0) * 0.04, 0.022, 0.002, M.DARK, verts=6)
            else:
                cone('tuft', p1 - (p1 - p0) * 0.1, p1 + Vector((sx * 0.01, -0.01, 0.06)), 0.012, 0.001, M.FUR, verts=5)
        elif kind == 'small':
            blob('ear', (sx * hr * 0.62, hy - hr * 0.25, hz + hr * 0.7), (0.034, 0.018, 0.03), M.FUR)


def tail(sp, M, bl, bz, bh):
    kind = sp['tail']
    back = -bl * 0.98
    if kind == 'puff':
        blob('tail', (0, back - 0.02, bz + bh * 0.3), (0.06, 0.05, 0.06), M.PALE)
    elif kind == 'stub':
        blob('tail', (0, back, bz), (0.035, 0.04, 0.03), M.FUR)
    elif kind == 'string':
        pts = [(0, back + 0.02, bz - bh * 0.2), (0, back - 0.1, bz - bh * 0.3), (0.04, back - 0.2, bz - bh * 0.1),
               (0.07, back - 0.26, bz + 0.05)]
        for a, b in zip(pts, pts[1:]):
            cone('tail', a, b, 0.013, 0.009, M.PINK, verts=6)
    elif kind == 'thin':
        cone('tail', (0, back + 0.02, bz - bh * 0.1), (0, back - 0.16, bz - bh * 0.35), 0.02, 0.006, M.FUR, verts=6)
    elif kind == 'plume':
        blob('tail', (0, back - 0.06, bz + 0.12), (0.085, 0.08, 0.2), M.FUR, rot=(-18, 0, 0))
        blob('tail_curl', (0, back - 0.02, bz + 0.3), (0.08, 0.1, 0.07), M.FUR, rot=(25, 0, 0))
    elif kind == 'brush':
        blob('tail', (0, back - 0.15, bz - 0.01), (0.065, 0.19, 0.065), M.FUR, rot=(-12, 0, 0))
        blob('tail_tip', (0, back - 0.32, bz - 0.05), (0.045, 0.06, 0.045), M.PALE, rot=(-12, 0, 0))
    elif kind == 'flat':
        blob('tail', (0, back - 0.14, bz - bh * 0.55), (0.055, 0.19, 0.026), M.FUR, rot=(-6, 0, 0))
    elif kind == 'blacktip':
        blob('tail', (0, back - 0.11, bz - 0.01), (0.032, 0.14, 0.032), M.FUR, rot=(-15, 0, 0))
        blob('tail_tip', (0, back - 0.24, bz - 0.04), (0.034, 0.05, 0.034), M.DARK, rot=(-15, 0, 0))


def spines(sp, M, bw, bl, bh, bz, hy, hr):
    """A coat of short cones over the back half of the body, pointing out."""
    rows = 7
    for i in range(rows):
        v = (i + 0.5) / rows  # front (0) -> back (1)
        y = bl * (0.75 - 1.65 * v)
        n_around = 9
        for j in range(n_around):
            u = (j + 0.5) / n_around
            a = math.radians(-15 + u * 210)  # over the top, side to side
            # Point on the body ellipsoid along the (x, z) direction at this y.
            k = math.sqrt(max(0.0, 1 - (y / bl) ** 2))
            x = math.cos(a) * bw * k
            z = bz + math.sin(a) * bh * k
            if z < bz - bh * 0.1:
                continue
            n = Vector((x / bw ** 2, y / bl ** 2, (z - bz) / bh ** 2)).normalized()
            p0 = Vector((x, y, z)) - n * 0.01
            p1 = p0 + (n + Vector((0, -0.6, 0.15))).normalized() * 0.09
            cone('spine', p0, p1, 0.022, 0.002, M.SPINE, verts=4)
    # A fringe of spines over the brow.
    for sx in (-0.5, 0, 0.5):
        p0 = Vector((sx * hr, hy - hr * 0.4, bz + bh * 0.55 + hr * 0.75))
        cone('spine', p0, p0 + Vector((sx * 0.02, -0.06, 0.04)), 0.02, 0.002, M.SPINE, verts=4)


# ------------------------------------------------------------ scene assembly


def build(name, scarf_hex):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sp = dict(SPECIES[name], gait=gait_of(name))
    critter(sp, Mats(sp, scarf_hex))
    s = sp['size']
    if s != 1.0:
        # Parentless objects only: a leg under a gait empty is already scaled
        # (and moved) through its parent, and scaling it again would double it.
        for ob in bpy.data.objects:
            if ob.parent is not None:
                continue
            ob.location = ob.location * s
            ob.scale = ob.scale * s
    return sp


def portrait(name, path):
    build(name, PORTRAIT_SCARF)

    # Frame the whole animal, whatever sticks out: a hare's ears, a squirrel's
    # plume. The bounding box of every mesh sets both the aim and the distance.
    bpy.context.view_layer.update()
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for ob in bpy.data.objects:
        if ob.type != 'MESH':
            continue
        for corner in ob.bound_box:
            w = ob.matrix_world @ Vector(corner)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    centre = (lo + hi) / 2
    radius = (hi - lo).length / 2

    bpy.ops.object.empty_add(location=centre)
    aim = bpy.context.active_object

    def area(n, loc, energy, size, color=(1, 1, 1)):
        d = bpy.data.lights.new(n, 'AREA')
        d.energy, d.size, d.color = energy, size, color
        o = bpy.data.objects.new(n, d)
        o.location = loc
        bpy.context.collection.objects.link(o)
        o.constraints.new('TRACK_TO').target = aim

    area('key', (-1.2, 2.0, 2.2), 260, 2.0, color=(1.0, 0.95, 0.86))
    area('fill', (1.8, 1.2, 0.8), 70, 2.4, color=(0.8, 0.88, 1.0))
    area('rim', (0.6, -1.8, 1.6), 160, 1.4, color=(1.0, 0.92, 0.8))

    world = bpy.data.worlds.new('world')
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.32, 0.36, 0.3, 1)
    bg.inputs['Strength'].default_value = 0.6

    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'PERSP'
    cam_data.lens = 70
    cam = bpy.data.objects.new('cam', cam_data)
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    cam.constraints.new('TRACK_TO').target = aim
    # Half the 36 mm sensor over the lens is tan(half-FOV). The box diagonal
    # overstates the silhouette, hence the 0.85.
    el, az = math.radians(16), math.radians(34)
    dist = radius * 0.85 / (18 / cam_data.lens)
    cam.location = (aim.location.x + dist * math.cos(el) * math.sin(az),
                    aim.location.y + dist * math.cos(el) * math.cos(az),
                    aim.location.z + dist * math.sin(el))

    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'  # Todd's rule: ask before using the GPU.
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = RES
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Filmic'
    sc.view_settings.look = 'Medium High Contrast'

    out = path if os.path.isabs(path) else os.path.join(os.getcwd(), path)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print('HH_WROTE %s' % out)


def export_glb(name, path):
    build(name, '#ffffff')
    out = path if os.path.isabs(path) else os.path.join(os.getcwd(), path)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=False, export_apply=True,
                              export_extras=True)
    print('HH_WROTE %s' % out)


names = [arg('--species', '')] if arg('--species', '') else list(SPECIES)
if flag('--export-glb'):
    for n in names:
        export_glb(n, os.path.join(GLB_DIR, 'racer-%s.glb' % n))
if flag('--portraits'):
    for n in names:
        portrait(n, os.path.join(PNG_DIR, '%s.png' % n))
