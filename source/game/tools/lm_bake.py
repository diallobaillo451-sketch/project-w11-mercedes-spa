# Cuisson lightmap Monza t01 : R = ciel (visibilité + rebond), G = rebond du soleil ×2, B = ombre du soleil (douce)
import bpy, sys, math, time, numpy as np
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
TILE = a[0]; RES = int(a[1]); SKY_S, SUN_S, SH_S = (int(x) for x in a[2:5]); OCC = a[5].split(',') if len(a) > 5 and a[5] else []
bpy.ops.wm.read_factory_settings(use_empty=True)
D = '/workspace/w11-work/lm/out/'
def imp(f):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=D + f); return [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
tgt = imp(TILE + '_lm_blend.gltf')
occ = []
for n in OCC: occ += imp(n + '_occ.gltf')
print('cibles', len(tgt), 'occulteurs', len(occ), flush=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.use_denoising = False; sc.render.threads_mode = 'AUTO'
sc.render.bake.margin = 6; sc.render.bake.use_clear = True
img = bpy.data.images.new('LM', RES, RES, float_buffer=True, alpha=False); img.colorspace_settings.name = 'Non-Color'
for o in tgt:
    uv = o.data.uv_layers
    if len(uv) < 2: print('sans UV2', o.name); continue
    uv.active = uv[1]
    for ms in o.material_slots:
        m = ms.material
        if not m or not m.use_nodes: continue
        n = m.node_tree.nodes.get('LMTEX') or m.node_tree.nodes.new('ShaderNodeTexImage'); n.name = 'LMTEX'; n.image = img
        m.node_tree.nodes.active = n
# monde
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']
# soleil : jeu (three, Y vers le haut) élévation 47,9°, azimut 215° → Blender (x, -z, y)
el, az = math.radians(47.894), math.radians(215)
ph = math.pi / 2 - el; d3 = Vector((math.sin(ph) * math.sin(az), math.cos(ph), math.sin(ph) * math.cos(az)))
db = Vector((d3.x, -d3.z, d3.y))
sd = bpy.data.lights.new('Sun', 'SUN'); sd.energy = 1.0; sd.angle = math.radians(4.0)
so = bpy.data.objects.new('Sun', sd); sc.collection.objects.link(so); so.rotation_euler = (-db).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.object.select_all(action='DESELECT')
for o in tgt: o.select_set(True)
bpy.context.view_layer.objects.active = tgt[0]
def bake(kind, samples, passes, sun, sky):
    sc.cycles.samples = samples; sd.energy = sun; bg.inputs['Strength'].default_value = sky; bg.inputs['Color'].default_value = (1, 1, 1, 1)
    sc.render.bake.use_pass_direct = 'DIRECT' in passes; sc.render.bake.use_pass_indirect = 'INDIRECT' in passes; sc.render.bake.use_pass_color = False
    t = time.time(); bpy.ops.object.bake(type=kind, use_clear=True, margin=6)
    px = np.empty(RES * RES * 4, np.float32); img.pixels.foreach_get(px); print(kind, passes, 'en', round(time.time() - t, 1), 's', flush=True)
    return px.reshape(RES, RES, 4)[..., 0].copy()
def nrm():
    sc.cycles.samples = 1; t = time.time(); sc.render.bake.normal_space = 'OBJECT'
    bpy.ops.object.bake(type='NORMAL', use_clear=True, margin=6, normal_space='OBJECT')
    px = np.empty(RES * RES * 4, np.float32); img.pixels.foreach_get(px); print('NORMAL en', round(time.time() - t, 1), 's', flush=True)
    return px.reshape(RES, RES, 4)[..., :3].copy() * 2 - 1
for side in ('f', 'b'):
    if side == 'b':
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.flip_normals(); bpy.ops.object.mode_set(mode='OBJECT')
    np.save(D + TILE + '_sky_' + side + '.npy', bake('DIFFUSE', SKY_S, ('DIRECT', 'INDIRECT'), 0.0, 1.0))
    np.save(D + TILE + '_sunb_' + side + '.npy', bake('DIFFUSE', SUN_S, ('INDIRECT',), 1.0, 0.0))
    np.save(D + TILE + '_sund_' + side + '.npy', bake('DIFFUSE', SH_S, ('DIRECT',), 1.0, 0.0))

np.save(D + 'sundir.npy', np.array(db))
print('fini', flush=True)
