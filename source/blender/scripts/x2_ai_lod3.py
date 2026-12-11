"""x2 — Far-distance AI car LOD3 (Blender 5.3, headless, blender-agent-skills conventions: run(**kw) -> dict, @@JSON@@).

Input: each team's LOD2 (`cars/<team>_lod2.glb`, meshopt/quantization removed beforehand with gltf-transform since
Blender's glTF importer does not decode EXT_meshopt_compression). For every team:
  1. import, join every part (wheels included: from 160 m a spinning wheel is sub-pixel) into ONE object, transforms applied;
  2. blender-game-optimization/make_lods.py: cleanup (merge by distance, degenerate, loose) + COLLAPSE decimation to
     ~--tris triangles, material slots kept (the game re-binds the team's real livery per material, then bakes it to
     vertex colours on the GPU → one geometry, one material, all far cars in ONE BatchedMesh draw call);
  3. export GLB: positions + normals + material slots, no UVs (transferred at runtime from the HD model), Y-up.
Usage: python run_in_blender.py x2_ai_lod3.py -- --src DIR --out DIR [--tris 900]
"""
import os
import sys

import bpy

SK = os.environ.get('BLENDER_SKILLS', os.path.expanduser('~/.agents/skills'))
sys.path.insert(0, os.path.join(SK, 'blender-core', 'scripts'))
sys.path.insert(0, os.path.join(SK, 'blender-game-optimization', 'scripts'))
import _bpyx as bx  # noqa: E402

TEAMS = ['mercedes', 'ferrari', 'redbull', 'mclaren', 'renault', 'alphatauri', 'racingpoint', 'alfaromeo', 'haas', 'williams']


def clear():
    bx.object_mode()
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)


def one_team(team, src, out, tris):
    import make_lods
    clear()
    bpy.ops.import_scene.gltf(filepath=os.path.join(src, team + '.glb'))
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    # parents (wheel hubs, empties) baked into the mesh: everything in car space
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    car = bpy.context.view_layer.objects.active
    car.name = team + '_far'
    t0 = bx.mesh_tris(car, evaluated=False)
    ratio = max(0.02, min(1.0, tris / max(1, t0)))
    rep = make_lods.run(objects=[car.name], ratios=[ratio], mode='collapse', do_cleanup=True)
    lod = bpy.data.objects[team + '_far_LOD1']
    bpy.data.objects.remove(car, do_unlink=True)
    lod.hide_set(False)
    lod.hide_render = False
    lod.name = team + '_lod3'
    for o in bpy.context.scene.objects:
        o.select_set(o == lod)
    bpy.context.view_layer.objects.active = lod
    path = os.path.join(out, team + '_lod3.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_texcoords=False,
                              export_normals=True, export_materials='EXPORT', export_yup=True, export_apply=True,
                              export_image_format='NONE')
    return {'team': team, 'tris_in': t0, 'tris_out': bx.mesh_tris(lod, evaluated=False), 'materials': len(lod.data.materials),
            'bytes': os.path.getsize(path), 'lods': rep.get('lods')}


def run(src='', out='', tris=900, teams=None, **_):
    os.makedirs(out, exist_ok=True)
    res = [one_team(t, src, out, int(tris)) for t in (teams or TEAMS)]
    return {'ok': True, 'cars': res}


if __name__ == '__main__':
    p = bx.parser(__doc__)
    p.add_argument('--src', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--tris', type=int, default=900)
    p.add_argument('--teams', nargs='*', default=None)
    bx.cli(run, p)
