"""x3 — Car contact shadow (ambient-occlusion "blob" with the real F1 footprint), Blender 5.3 headless,
blender-agent-skills conventions (run(**kw) -> dict, @@JSON@@, blender-core helpers).

Imports a 2020 F1 car (LOD2 geometry, joined), places a 2.4 × 5.8 m ground plane under it (car origin = ground,
mid-wheelbase, glTF −Z forward) and bakes Cycles AMBIENT OCCLUSION onto the plane with the car as occluder
(bake_maps.py hides foreign occluders for AO, which is exactly what we must NOT do here, so the AO bake is driven
directly). The result is the soft footprint every F1 car leaves on the asphalt: dark tyre contact patches, the floor's
shadow and the venturi tunnels' gap — instead of the old radial gradient ellipse.
Output PNG (grey = AO); the game converts it to an alpha mask (public/fx/car_contact.webp).
Usage: python run_in_blender.py x3_contact_shadow.py -- --car DIR/mercedes.glb --out DIR [--res 512] [--samples 128]
"""
import os
import sys

import bpy

SK = os.environ.get('BLENDER_SKILLS', os.path.expanduser('~/.agents/skills'))
sys.path.insert(0, os.path.join(SK, 'blender-core', 'scripts'))
import _bpyx as bx  # noqa: E402

PW, PL = 2.4, 5.8


def run(car='', out='', res=512, samples=128, dist=1.1, **_):
    bx.object_mode()
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    bpy.ops.import_scene.gltf(filepath=car)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    # plane on the ground (Blender Z-up; glTF −Z forward becomes +Y), UV 0..1 over the footprint
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0, 0, 0.002))
    pl = bpy.context.active_object
    pl.name = 'ContactPlane'
    pl.scale = (PW, PL, 1)
    bpy.ops.object.transform_apply(scale=True)
    mat = bpy.data.materials.new('ContactAO')
    mat.use_nodes = True
    nt = mat.node_tree
    img = bpy.data.images.new('T_car_contact_AO', width=int(res) // 2, height=int(res), alpha=False, float_buffer=False)
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    nt.nodes.active = tex
    pl.data.materials.append(mat)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = int(samples)
    sc.world = sc.world or bpy.data.worlds.new('W')
    sc.world.light_settings.distance = float(dist)
    for o in bpy.context.scene.objects:
        o.select_set(o == pl)
    bpy.context.view_layer.objects.active = pl
    sc.render.bake.margin = 4
    bpy.ops.object.bake(type='AO', use_clear=True, margin=4)
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, 'T_car_contact_AO.png')
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    px = list(img.pixels[:])
    lum = [px[i] for i in range(0, len(px), 4)]
    return {'ok': True, 'image': path, 'size': [img.size[0], img.size[1]], 'ao_min': min(lum), 'ao_mean': sum(lum) / len(lum),
            'occluders': [m.name for m in meshes][:8], 'plane_m': [PW, PL]}


if __name__ == '__main__':
    p = bx.parser(__doc__)
    p.add_argument('--car', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--res', type=int, default=512)
    p.add_argument('--samples', type=int, default=128)
    p.add_argument('--dist', type=float, default=1.1)
    bx.cli(run, p)
