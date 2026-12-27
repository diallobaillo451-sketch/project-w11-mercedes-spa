"""blender -b --factory-startup --python-exit-code 1 -P tools/lighting/facade.py

Build two metre-scale profiles to instance on measured, rectangular glass.
Local X and Z scale with the opening. Depth is always in metres. Only the
hotel has balcony rails already surveyed in the source model.
"""
import bpy
import json
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'


def build(hotel):
    parts = []
    def member(x, y, z, width, height, depth, shade):
        # Blender +Z up, -Y towards the road.
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -z, y))
        obj = bpy.context.object
        obj.dimensions = (width, depth, height)
        bpy.context.view_layer.update()
        parts.append((obj, shade))

    for x in (-.489, .489):
        member(x, 0, .057, .022, 1, .126, .42)
    member(0, .486, .087, .956, .028, .186, .63)
    member(0, -.485, .067, .956, .030, .146, .50)
    if hotel:
        member(0, 0, .044, .014, .942, .102, .34)
        # Balcony edge and drip lip, aligned to the existing glass rail.
        member(0, -.480, .297, .992, .023, .574, .29)
        member(0, -.461, .584, .992, .016, .054, .66)
    pos, color = [], []
    for obj, tint in parts:
        obj.data.calc_loop_triangles()
        for tri in obj.data.loop_triangles:
            for index in tri.vertices:
                x, y, z = obj.matrix_world @ obj.data.vertices[index].co
                pos.extend(round(v, 5) for v in (x, z, -y))
                color.append(round(255*tint))
        bpy.data.objects.remove(obj, do_unlink=True)
    return dict(pos=pos, color=color)


target = Path(__file__).resolve().parents[2]/'src/render/facadeProfiles.json'
target.write_text(json.dumps(dict(window=build(False), hotel=build(True)), separators=(',', ':'))+'\n')
