"""Arbres W11 (Blender 4.2, headless) : épicéa ×2 (Ardennes / Eifel), hêtre ×1, hauteur normalisée à 1 m (mise à
l'échelle dans le jeu à la hauteur de l'arbre d'origine). Cartes de branches texturées par l'atlas tree_atlas.png.
blender -b --factory-startup -P build_trees.py -- tree_atlas.png out.glb"""
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix
argv = sys.argv[sys.argv.index('--') + 1:]
ATLAS, OUT = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
img = bpy.data.images.load(ATLAS)
mat = bpy.data.materials.new('M_tree_atlas'); mat.use_nodes = True
nt = mat.node_tree; bsdf = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img
nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color']); nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
bsdf.inputs['Roughness'].default_value = 0.85
mat.blend_method = 'CLIP'; mat.use_backface_culling = False
def quad(bm, uvl, p0, p1, p2, p3, uv):
    vs = [bm.verts.new(p) for p in (p0, p1, p2, p3)]
    f = bm.faces.new(vs)
    for lp, t in zip(f.loops, uv): lp[uvl].uv = t
def trunk(bm, uvl, h, r0, r1, sides=6, ub=0.0, segs=1, lean=Vector((0, 0, 0))):
    # écorce : atlas bas (v 0..0.25), u 0..0.5 (ub=0) ou stipe de palmier u 0.5..1 (ub=0.5)
    p = lambda a, r, z: Vector((math.cos(a) * r, math.sin(a) * r, z)) + lean * (z / h) ** 2
    for s_ in range(segs):
        z0, z1 = h * s_ / segs, h * (s_ + 1) / segs; ra, rb = r0 + (r1 - r0) * s_ / segs, r0 + (r1 - r0) * (s_ + 1) / segs
        for k in range(sides):
            a0, a1 = 2 * math.pi * k / sides, 2 * math.pi * (k + 1) / sides
            u0, u1 = ub + 0.5 * k / sides, ub + 0.5 * (k + 1) / sides
            quad(bm, uvl, p(a0, ra, z0), p(a1, ra, z0), p(a1, rb, z1), p(a0, rb, z1), [(u0, 0.0), (u1, 0.0), (u1, 0.25), (u0, 0.25)])
def limb(bm, uvl, a, b, r):
    d = (b - a).normalized(); s1 = d.cross(Vector((0, 0, 1)))
    if s1.length < 1e-3: s1 = Vector((1, 0, 0))
    s1.normalize(); s2 = d.cross(s1)
    for w in (s1, s2): quad(bm, uvl, a - w * r, a + w * r, b + w * r * 0.5, b - w * r * 0.5, [(0.0, 0.0), (0.12, 0.0), (0.12, 0.25), (0.0, 0.25)])
def spruce(name, seed, tiers=14, per=7, rmax=0.36):
    random.seed(seed); bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
    trunk(bm, uvl, 1.0, 0.03, 0.004)
    for t in range(tiers):
        z = 0.10 + 0.86 * t / (tiers - 1); r = rmax * (1 - (z - 0.08) / 0.92) ** 0.95 + 0.03
        for b in range(per):
            yaw = 2 * math.pi * (b + random.random() * 0.6 + t * 0.37) / per
            d = Vector((math.cos(yaw), math.sin(yaw), -0.28 - 0.1 * random.random())).normalized()
            side = Vector((-math.sin(yaw), math.cos(yaw), 0))
            roll = random.uniform(-0.9, 0.9); w = side * math.cos(roll) + Vector((0, 0, 1)) * math.sin(roll)
            L = r * random.uniform(0.85, 1.1); W = L * 0.55
            o = Vector((0, 0, z)); e = o + d * L
            quad(bm, uvl, o - w * W, e - w * W, e + w * W, o + w * W, [(0.0, 0.5), (0.5, 0.5), (0.5, 1.0), (0.0, 1.0)])
    # cime
    for k in range(3):
        a = k * math.pi / 3; s = Vector((math.cos(a), math.sin(a), 0)) * 0.05
        quad(bm, uvl, Vector((0, 0, 0.9)) - s, Vector((0, 0, 0.9)) + s, Vector((0, 0, 1.02)) + s * 0.2, Vector((0, 0, 1.02)) - s * 0.2, [(0.05, 0.6), (0.05, 0.9), (0.45, 0.9), (0.45, 0.6)])
    return finish(bm, name)
def rnd_ball():
    while True:
        p = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
        if 0.25 < p.length <= 1: return p
def broad(name, seed, n=84, rx=0.40, cz=0.64, rz=0.30, h0=0.42):
    """feuillu (hêtre / chêne / platane) : tronc, 4 charpentières, touffes de feuilles sur la coque de la couronne"""
    random.seed(seed); bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
    trunk(bm, uvl, h0 + 0.08, 0.035, 0.022, sides=5)
    tops = []
    for k in range(4):
        a = k * 1.57 + random.uniform(-0.4, 0.4); t = Vector((math.cos(a) * rx * 0.55, math.sin(a) * rx * 0.55, cz + random.uniform(-0.05, 0.1)))
        limb(bm, uvl, Vector((0, 0, h0)), t, 0.016); tops.append(t)
    for i in range(n):
        p = rnd_ball(); p = p / p.length * (0.72 + 0.28 * p.length)           # surtout près de la coque : silhouette découpée
        c = Vector((p.x * rx, p.y * rx, cz + p.z * rz)); s = random.uniform(0.10, 0.155)
        out = Vector((p.x, p.y, p.z * 0.6)).normalized()
        yaw = math.atan2(out.y, out.x) + math.pi / 2 + random.uniform(-0.5, 0.5)
        rot = Matrix.Rotation(yaw, 3, 'Z') @ Matrix.Rotation(random.uniform(-0.6, 0.6), 3, 'X')
        a, b = rot @ Vector((s, 0, 0)), rot @ Vector((0, 0, s))
        quad(bm, uvl, c - a - b, c + a - b, c + a + b, c - a + b, [(0.5, 0.5), (1.0, 0.5), (1.0, 1.0), (0.5, 1.0)])
    return finish(bm, name)
def umbrella_pine(name, seed, n=44):
    """pin parasol (Méditerranée) : long fût nu penché, couronne plate et large"""
    random.seed(seed); bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
    lean = Vector((random.uniform(-0.08, 0.08), random.uniform(-0.08, 0.08), 0))
    trunk(bm, uvl, 0.72, 0.03, 0.016, sides=5, segs=3, lean=lean)
    top = Vector((0, 0, 0.72)) + lean
    for k in range(3):
        a = k * 2.1 + random.uniform(-0.3, 0.3); limb(bm, uvl, top - Vector((0, 0, 0.05)), top + Vector((math.cos(a) * 0.26, math.sin(a) * 0.26, 0.1)), 0.012)
    for i in range(n):
        r = 0.5 * math.sqrt(random.random()); a = random.random() * 6.283
        c = top + Vector((math.cos(a) * r, math.sin(a) * r, 0.10 + 0.16 * (1 - (r / 0.5) ** 2) + random.uniform(-0.05, 0.05)))
        s = random.uniform(0.15, 0.21)
        rot = Matrix.Rotation(random.uniform(0, 6.28), 3, 'Z') @ Matrix.Rotation(random.uniform(-0.35, 0.35), 3, 'X')
        a1, b1 = rot @ Vector((s, 0, 0)), rot @ Vector((0, s, 0))      # touffes presque horizontales
        quad(bm, uvl, c - a1 - b1, c + a1 - b1, c + a1 + b1, c - a1 + b1, [(0.5, 0.25), (1.0, 0.25), (1.0, 0.5), (0.5, 0.5)])
    for k in range(10):                                                   # bord vertical : silhouette vue de côté
        a = k * 0.628 + random.uniform(-0.2, 0.2); c = top + Vector((math.cos(a) * 0.4, math.sin(a) * 0.4, 0.14)); s = 0.16
        t = Vector((-math.sin(a), math.cos(a), 0)) * s; v = Vector((0, 0, 0.1))
        quad(bm, uvl, c - t - v, c + t - v, c + t + v, c - t + v, [(0.5, 0.25), (1.0, 0.25), (1.0, 0.5), (0.5, 0.5)])
    return finish(bm, name)
def palm(name, seed, fronds=12, h=0.80):
    """palmier (dattier / cocotier) : stipe annelé courbe, palmes arquées en 3 segments"""
    random.seed(seed); bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
    lean = Vector((random.uniform(-0.12, 0.12), random.uniform(-0.12, 0.12), 0))
    trunk(bm, uvl, h, 0.028, 0.02, sides=4, segs=5, ub=0.5, lean=lean)
    top = Vector((0, 0, h)) + lean
    for f in range(fronds):
        yaw = 2 * math.pi * (f + random.uniform(-0.25, 0.25)) / fronds; el = random.uniform(0.2, 0.75) if f % 3 else random.uniform(-0.4, 0.0)
        L = random.uniform(0.46, 0.56); segs = 3; p0 = top.copy()
        dirh = Vector((math.cos(yaw), math.sin(yaw), 0)); side = Vector((-math.sin(yaw), math.cos(yaw), 0))
        for sg in range(segs):
            e0 = el - 0.55 * sg; e1 = el - 0.55 * (sg + 1)
            d = (dirh * math.cos((e0 + e1) / 2) + Vector((0, 0, math.sin((e0 + e1) / 2)))) * (L / segs)
            p1 = p0 + d; wdt = 0.12 * math.sin(math.pi * (0.25 + 0.75 * (sg + 0.5) / segs))
            w = (side * 0.8 + Vector((0, 0, -0.45))).normalized() * wdt
            u0, u1 = 0.5 * sg / segs, 0.5 * (sg + 1) / segs
            quad(bm, uvl, p0 - w, p1 - w, p1 + w, p0 + w, [(u0, 0.25), (u1, 0.25), (u1, 0.5), (u0, 0.5)])
            p0 = p1
    return finish(bm, name)
def finish(bm, name):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(mat); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob
obs = [spruce('spruce_a', 1), spruce('spruce_b', 2, tiers=12, per=8, rmax=0.30), broad('broad_a', 3), broad('broad_b', 4, n=72, rx=0.34, cz=0.68, rz=0.26, h0=0.46),
       umbrella_pine('pine_a', 5), umbrella_pine('pine_b', 6, n=30), palm('palm_a', 7), palm('palm_b', 8, fronds=10, h=0.86)]
for i, ob in enumerate(obs): ob.location.x = i * 1.2   # rendu d'aperçu ; remis à 0 avant export
tris = {ob.name: sum(len(p.vertices) - 2 for p in ob.data.polygons) for ob in obs}
print('@@JSON@@', tris)
if len(argv) > 2:  # aperçu
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 1400, 380; sc.render.film_transparent = False
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.6, 0.72, 0.85, 1)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.location = (4.2, -7.5, 0.55); cam.rotation_euler = (math.radians(90), 0, 0); cam.data.type = 'ORTHO'; cam.data.ortho_scale = 9.6
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun); sun.rotation_euler = (0.8, 0.2, 0.6); sun.data.energy = 3
    sc.render.filepath = argv[2]; bpy.ops.render.render(write_still=True)
for ob in obs: ob.location.x = 0
IMP = os.environ.get('IMP_DIR')
if IMP:   # imposteurs : vue de côté de chaque essence, éclairage ambiant seul (le jeu ré-éclaire), fond transparent, 256²
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE_NEXT'
    sc.render.resolution_x = sc.render.resolution_y = 256; sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.color_mode = 'RGBA'
    w = bpy.data.worlds.new('wi'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    for o in list(sc.objects):
        if o.type in ('CAMERA', 'LIGHT'): bpy.data.objects.remove(o)
    cam = bpy.data.objects.new('ci', bpy.data.cameras.new('ci')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 1.4; cam.location = (0, -5, 0.5); cam.rotation_euler = (math.radians(90), 0, 0)
    for ob in obs:
        for o2 in obs: o2.hide_render = o2 is not ob
        sc.render.filepath = os.path.join(IMP, ob.name + '.png'); bpy.ops.render.render(write_still=True)
    for o2 in obs: o2.hide_render = False
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_image_format='WEBP' if hasattr(bpy.types, 'Image') else 'AUTO')
print('@@JSON@@', {'out': OUT})
