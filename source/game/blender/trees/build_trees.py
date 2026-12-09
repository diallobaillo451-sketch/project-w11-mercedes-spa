"""Arbres W11 (Blender 4.2, headless) : épicéa ×2 (Ardennes / Eifel), hêtre ×1, hauteur normalisée à 1 m (mise à
l'échelle dans le jeu à la hauteur de l'arbre d'origine). Cartes de branches texturées par l'atlas tree_atlas.png.
blender -b --factory-startup -P build_trees.py -- tree_atlas.png out.glb"""
import bpy, bmesh, math, random, sys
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
def trunk(bm, uvl, h, r0, r1, sides=6):
    for k in range(sides):
        a0, a1 = 2 * math.pi * k / sides, 2 * math.pi * (k + 1) / sides
        p = lambda a, r, z: Vector((math.cos(a) * r, math.sin(a) * r, z))
        u0, u1 = k / sides, (k + 1) / sides
        quad(bm, uvl, p(a0, r0, 0), p(a1, r0, 0), p(a1, r1, h), p(a0, r1, h), [(u0, 0.0), (u1, 0.0), (u1, 0.5), (u0, 0.5)])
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
def beech(name, seed, n=30):
    random.seed(seed); bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
    trunk(bm, uvl, 0.62, 0.035, 0.015)
    for i in range(n):
        while True:
            p = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
            if p.length <= 1: break
        c = Vector((p.x * 0.34, p.y * 0.34, 0.66 + p.z * 0.3)); s = random.uniform(0.17, 0.24)
        rot = Matrix.Rotation(random.uniform(0, 6.28), 3, 'Z') @ Matrix.Rotation(random.uniform(-1.1, 1.1), 3, 'X')
        a, b = rot @ Vector((s, 0, 0)), rot @ Vector((0, 0, s))
        quad(bm, uvl, c - a - b, c + a - b, c + a + b, c - a + b, [(0.5, 0.5), (1.0, 0.5), (1.0, 1.0), (0.5, 1.0)])
    return finish(bm, name)
def finish(bm, name):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(mat); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob
obs = [spruce('spruce_a', 1), spruce('spruce_b', 2, tiers=12, per=8, rmax=0.30), beech('beech_a', 3)]
for i, ob in enumerate(obs): ob.location.x = i * 1.2   # rendu d'aperçu ; remis à 0 avant export
tris = {ob.name: sum(len(p.vertices) - 2 for p in ob.data.polygons) for ob in obs}
print('@@JSON@@', tris)
if len(argv) > 2:  # aperçu
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 900, 420; sc.render.film_transparent = False
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.6, 0.72, 0.85, 1)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.location = (1.2, -3.2, 0.6); cam.rotation_euler = (math.radians(84), 0, 0)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun); sun.rotation_euler = (0.8, 0.2, 0.6); sun.data.energy = 3
    sc.render.filepath = argv[2]; bpy.ops.render.render(write_still=True)
for ob in obs: ob.location.x = 0
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_image_format='WEBP' if hasattr(bpy.types, 'Image') else 'AUTO')
print('@@JSON@@', {'out': OUT})
