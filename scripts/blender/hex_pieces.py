"""Hedgerow Hustle -- the 3D tile pieces, modelled in Blender.

Run headless (never opens a window, never renders, never touches Cycles):

    blender --background --python scripts/blender/hex_pieces.py -- --out public/models/hex-pieces.glb

(or `npm run art:hex-pieces`.)

The hex board's twin of tiles.py: one .glb, named nodes the loader pulls out
by hand (`loadKit` in src/components/board3d/tileKit.ts), each node merged to
ONE geometry so the board can instance it. A piece missing from the file
resolves to null and the board draws what it drew before that piece existed
-- the flat mark, or the emitter box -- piece by piece.

    ant              one army ant, facing +Y; the belts are columns of these
    missile_plinth   the Magic Missile emitter's mossy stone pillar
    missile_crystal  the crystal it fires from, pointing +Y (code tints it)
    trapdoor_rim     the Trapdoor Spider's burrow: soil collar, silk lining
    trapdoor_lid     its camouflaged lid, hinged on the NORTH edge at the origin
    spider           the spider, front legs raised, facing +Y (south in code
                     terms is where it peeks out; see hexScene.ts)

Local frames are the frames hexScene.ts places them in:
    ant              centre of the body on the ground (z = 0)
    missile_*        the old emitter box's centre, BEAM_HEIGHT (0.42) above
                     the tile -- the pillar reaches down to the ground
    trapdoor_rim     the hex centre on the tile top
    trapdoor_lid     the hinge: north edge of the lid, at the rim's top
    spider           centre of the body, legs reaching to z = 0

Units: three.js world units -- 1.0 = one hex flat-to-flat (HEX_SIZE =
1/sqrt(3) is the corner radius). Z up, +Y = north; glTF turns +Y into
three.js -Z, which is a model "facing north" for facingYaw(0).

Materials: `hexpiece` takes its palette from per-vertex COLOR_0 (as tiles.py
does), `hexglow` is the crystal's -- the board tints that from code so the
emitter and its beam are the same red. Deterministic: no randomness, no clock.
"""

import bpy
import math
import os
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (  # noqa: E402  (Blender needs the path set first)
    arg, box, cylinder, frustum, mat, paint, srgb, strut,
)

OUT = arg('--out', 'public/models/hex-pieces.glb')

BEAM_HEIGHT = 0.42


class C:
    ANT = '#6b2c17'
    ANT_HEAD = '#401a0e'
    STONE = '#8f8a7c'
    STONE_DARK = '#6c685d'
    MOSS = '#5d7f37'
    SOIL = '#5a4330'
    SILK = '#e6e0cf'
    LID = '#6f5c3c'
    LID_MOSS = '#61793a'
    SPIDER = '#2b211b'
    SPIDER_BAND = '#5b4632'
    EYE = '#d9d2b8'
    GLOW = '#ffffff'


PIECE_MAT = None
GLOW_MAT = None


def part(ob, color):
    paint(ob, srgb(color))
    return ob


def piece(name, build):
    """Build a piece at the origin and parent every new mesh to an empty `name`."""
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    before = set(bpy.data.objects)
    build()
    for ob in bpy.data.objects:
        if ob in before or ob.type != 'MESH':
            continue
        ob.parent = root


def gem(name, center, half_len, half_w, material):
    """Six-vertex crystal: tips on +-Y, a square waist. Triangles, so stable on export."""
    cx, cy, cz = center
    verts = [
        (cx, cy + half_len, cz),            # front tip
        (cx, cy - half_len * 0.55, cz),     # back tip, stubbier
        (cx + half_w, cy, cz),
        (cx, cy, cz + half_w),
        (cx - half_w, cy, cz),
        (cx, cy, cz - half_w),
    ]
    faces = []
    for i in range(4):
        a, b = 2 + i, 2 + (i + 1) % 4
        faces.append((0, a, b))
        faces.append((1, b, a))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(material)
    return ob


def blob(name, center, radii, material, subdivisions=1):
    """common.dome at a lower subdivision: an ant is drawn a few hundred times.

    Icosphere for the same reason as dome (stable triangulation on export);
    subdivision 1 is 80 triangles against dome's 1280.
    """
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdivisions, radius=1.0, location=center)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = radii
    ob.data.materials.append(material)
    bpy.ops.object.shade_smooth()
    return ob


def stick(name, p0, p1, r, material):
    """Unbevelled square rod from p0 to p1: 12 triangles.

    common.strut bevels, which is right for a robot arm and ~110 triangles a
    rod -- an ant has eighteen rods and a board has a hundred ants.
    """
    v = Vector(p1) - Vector(p0)
    q = v.to_track_quat('Z', 'Y')
    corners = [Vector((x, y, 0)) for x, y in ((-r, -r), (r, -r), (r, r), (-r, r))]
    verts = [tuple(Vector(p0) + q @ c) for c in corners] + [tuple(Vector(p1) + q @ c) for c in corners]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(material)
    return ob


def leg(name, hip, knee, foot, r, color, rod=None):
    """Two rods, hip -> knee -> foot. `rod` picks the rod maker (default: bevelled strut)."""
    if rod is None:
        part(strut(name + '_up', hip, knee, r, PIECE_MAT, bevel=r * 0.4), color)
        part(strut(name + '_lo', knee, foot, r * 0.8, PIECE_MAT, bevel=r * 0.3), color)
    else:
        part(rod(name + '_up', hip, knee, r, PIECE_MAT), color)
        part(rod(name + '_lo', knee, foot, r * 0.8, PIECE_MAT), color)


# ------------------------------------------------------------------- pieces


def ant():
    """Army ant, ~0.17 long, facing +Y. Big enough to read as a column at board zoom."""
    z = 0.03
    part(blob('ant_gaster', (0, -0.05, z + 0.004), (0.026, 0.040, 0.024), PIECE_MAT), C.ANT)
    part(blob('ant_petiole', (0, -0.012, z), (0.009, 0.010, 0.009), PIECE_MAT), C.ANT)
    part(blob('ant_thorax', (0, 0.014, z + 0.002), (0.014, 0.026, 0.014), PIECE_MAT), C.ANT)
    part(blob('ant_head', (0, 0.052, z + 0.004), (0.021, 0.020, 0.016), PIECE_MAT), C.ANT_HEAD)
    for s in (-1, 1):
        # Mandibles: the army ant's signature sickles.
        part(stick('ant_mandible', (0.010 * s, 0.066, z), (0.004 * s, 0.088, z - 0.004), 0.0035,
                  PIECE_MAT), C.ANT_HEAD)
        part(stick('ant_antenna', (0.010 * s, 0.062, z + 0.012), (0.030 * s, 0.082, z + 0.030),
                  0.0025, PIECE_MAT), C.ANT_HEAD)
        part(stick('ant_antenna_tip', (0.030 * s, 0.082, z + 0.030), (0.034 * s, 0.104, z + 0.016),
                  0.0022, PIECE_MAT), C.ANT_HEAD)
        for i, (hy, fy) in enumerate(((0.028, 0.060), (0.014, 0.010), (0.000, -0.044))):
            leg('ant_leg%d' % i, (0.010 * s, hy, z - 0.004), (0.034 * s, (hy + fy) / 2, z + 0.012),
                (0.052 * s, fy, 0.002), 0.0032, C.ANT, rod=stick)


def missile_plinth():
    """Mossy standing stone under the crystal. Origin = the old emitter box centre.

    Wider than the box it replaces: at board zoom a pillar the box's width
    read as a fence post, not a hazard.
    """
    ground = -BEAM_HEIGHT
    part(frustum('plinth_base', (0, -0.02), (0.34, 0.30), ground,
                 (0, -0.02), (0.28, 0.25), ground + 0.09, PIECE_MAT, bevel=0.025, segments=2), C.STONE_DARK)
    part(frustum('plinth_shaft', (0, -0.02), (0.24, 0.21), ground + 0.08,
                 (0, -0.01), (0.19, 0.17), -0.08, PIECE_MAT, bevel=0.022, segments=2), C.STONE)
    # A cradle the crystal sits in: two horns either side.
    part(box('plinth_cap', (0, -0.01, -0.09), (0.26, 0.22, 0.05), PIECE_MAT, bevel=0.015, segments=2),
         C.STONE_DARK)
    for s in (-1, 1):
        part(frustum('plinth_horn', (0.10 * s, -0.01), (0.06, 0.08), -0.07,
                     (0.115 * s, 0.0), (0.025, 0.04), 0.06, PIECE_MAT, bevel=0.01, segments=2), C.STONE)
    # Moss down the back, and a carved rune band on the face.
    part(box('plinth_moss_side', (0.0, -0.12, -0.2), (0.17, 0.02, 0.2), PIECE_MAT, bevel=0.007,
             segments=1), C.MOSS)
    part(box('plinth_moss_foot', (0.06, -0.02, ground + 0.095), (0.16, 0.2, 0.014), PIECE_MAT, bevel=0.005,
             segments=1), C.MOSS)
    part(box('plinth_rune', (0, 0.088, -0.25), (0.09, 0.012, 0.11), PIECE_MAT, bevel=0.004, segments=1),
         C.STONE_DARK)


def missile_crystal():
    """The crystal the missiles leave from, pointing +Y."""
    part(gem('crystal', (0, 0.02, 0.01), 0.2, 0.08, GLOW_MAT), C.GLOW)


def trapdoor_rim():
    """The burrow: a soil collar round a silk-lined mouth, sitting on the tile."""
    part(cylinder('rim_collar', (0, 0, 0.018), 0.34, 0.036, 'z', PIECE_MAT, verts=24, bevel=0.012), C.SOIL)
    part(cylinder('rim_silk', (0, 0, 0.026), 0.30, 0.024, 'z', PIECE_MAT, verts=24, bevel=0.006), C.SILK)
    part(cylinder('rim_mouth', (0, 0, 0.030), 0.255, 0.022, 'z', PIECE_MAT, verts=24, bevel=0.004),
         C.SPIDER)
    # Silk threads radiating from the mouth: the spider's tripwires.
    for i in range(6):
        a = math.radians(30 + i * 60)
        p0 = (0.30 * math.cos(a), 0.30 * math.sin(a), 0.03)
        p1 = (0.44 * math.cos(a), 0.44 * math.sin(a), 0.004)
        part(strut('rim_thread', p0, p1, 0.004, PIECE_MAT, bevel=0.0012), C.SILK)


def trapdoor_lid():
    """The lid, hinged on its north edge at the origin, lying flat toward -Y.

    The board rotates this about its local X to open it, so the hinge has to be
    the origin -- hence the disc's centre sits a lid-radius south of it.
    """
    r = 0.30
    part(cylinder('lid_disc', (0, -r, 0.012), r, 0.024, 'z', PIECE_MAT, verts=24, bevel=0.008), C.LID)
    part(cylinder('lid_silk', (0, -r, -0.002), r * 0.92, 0.006, 'z', PIECE_MAT, verts=24, bevel=0.002),
         C.SILK)
    # Moss and a few pebbles: it is camouflage first.
    part(blob('lid_moss', (0.05, -r - 0.04, 0.026), (0.15, 0.12, 0.014), PIECE_MAT, subdivisions=2), C.LID_MOSS)
    for (x, y, rr) in ((-0.12, -r + 0.08, 0.026), (-0.06, -r - 0.17, 0.02), (0.15, -r + 0.12, 0.018)):
        part(blob('lid_pebble', (x, y, 0.028), (rr, rr * 0.9, rr * 0.6), PIECE_MAT, subdivisions=2), C.STONE)
    part(cylinder('lid_hinge', (0, -0.01, 0.010), 0.012, 0.16, 'x', PIECE_MAT, verts=10, bevel=0.003), C.SILK)


def spider():
    """Trapdoor spider, ~0.3 across with legs. Body centre at the origin, legs to z = 0."""
    z = 0.05
    part(blob('spider_abdomen', (0, -0.075, z + 0.01), (0.062, 0.078, 0.052), PIECE_MAT, subdivisions=2), C.SPIDER)
    part(blob('spider_band', (0, -0.075, z + 0.045), (0.03, 0.05, 0.02), PIECE_MAT, subdivisions=2), C.SPIDER_BAND)
    part(blob('spider_ceph', (0, 0.022, z + 0.004), (0.05, 0.055, 0.036), PIECE_MAT, subdivisions=2), C.SPIDER)
    for s in (-1, 1):
        part(blob('spider_eye', (0.016 * s, 0.07, z + 0.026), (0.009, 0.009, 0.009), PIECE_MAT, subdivisions=2), C.EYE)
        part(strut('spider_fang', (0.014 * s, 0.07, z - 0.004), (0.010 * s, 0.092, z - 0.03), 0.007,
                   PIECE_MAT, bevel=0.002), C.SPIDER_BAND)
        # Four legs a side. The front pair are raised -- the strike pose that
        # reads as "spider" from a long way off.
        part(strut('spider_palp', (0.02 * s, 0.065, z), (0.04 * s, 0.11, z + 0.02), 0.006,
                   PIECE_MAT, bevel=0.002), C.SPIDER)
        leg('spider_leg0', (0.035 * s, 0.045, z), (0.08 * s, 0.11, z + 0.09), (0.07 * s, 0.17, z + 0.05),
            0.009, C.SPIDER)
        for i, (hy, ky, fy) in enumerate(((0.03, 0.06, 0.09), (0.01, 0.0, -0.03), (-0.01, -0.07, -0.14))):
            leg('spider_leg%d' % (i + 1), (0.04 * s, hy, z), (0.11 * s, ky, z + 0.06),
                (0.17 * s, fy, 0.004), 0.009, C.SPIDER)


PIECES = [
    ('ant', ant),
    ('missile_plinth', missile_plinth),
    ('missile_crystal', missile_crystal),
    ('trapdoor_rim', trapdoor_rim),
    ('trapdoor_lid', trapdoor_lid),
    ('spider', spider),
]


def build():
    global PIECE_MAT, GLOW_MAT
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PIECE_MAT = mat('hexpiece', srgb('#ffffff'), metallic=0.0, rough=0.85)
    PIECE_MAT.use_backface_culling = True
    GLOW_MAT = mat('hexglow', srgb('#ffffff'), metallic=0.0, rough=0.2,
                   emit=srgb('#ffffff'), emit_strength=2.0)
    for name, fn in PIECES:
        piece(name, fn)


def export(path):
    build()
    out = path if os.path.isabs(path) else os.path.join(os.getcwd(), path)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format='GLB',
        use_selection=False,
        # Bevels live in modifiers; without this they never reach the file.
        export_apply=True,
    )
    print('HH_WROTE %s' % out)


export(OUT)
