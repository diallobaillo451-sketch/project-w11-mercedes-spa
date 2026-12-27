"""Blender 4.3. See grid.mjs for the command line."""
import bpy, json, sys
from pathlib import Path
from mathutils import Vector, Matrix
from math import radians

folder = Path(sys.argv[-1])
data = json.loads((folder/'stage.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = 'W11 · '+data['id']
scene.unit_settings.system = 'METRIC'

def load(name, ext, collection):
    old = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(folder/(name+ext)),import_pack_images=False)
    objects = set(bpy.data.objects)-old
    # Keep armature widgets in Blender's non-renderable helper collection.
    objects = {o for o in objects if any(not c.hide_render for c in o.users_collection)}
    if not objects:
        raise ValueError('Empty import: '+name)
    group = bpy.data.collections.new(name)
    collection.children.link(group)
    for obj in objects:
        for c in list(obj.users_collection):
            c.objects.unlink(obj)
        group.objects.link(obj)
    print('Loaded',name,len(objects),flush=True)
    return objects

circuit = bpy.data.collections.new(data['id'])
scene.collection.children.link(circuit)
for tile in data['tiles']:
    load(tile,'.gltf',circuit)
car = load('W11','.glb',scene.collection)
up = Vector(data['up']).normalized()
right = Vector(data['tangent']).cross(up).normalized()
forward = up.cross(right)
pos = Vector(data['position'])
axle = bpy.data.objects.new('Grid · W11',None)
scene.collection.objects.link(axle)
axle.matrix_world = Matrix.Translation(pos) @ Matrix((right,forward,up)).transposed().to_4x4()
for obj in car:
    if obj.parent is None:
        obj.parent = axle

def camera(name,offset,target,lens):
    cam = bpy.data.objects.new(name,bpy.data.cameras.new(name))
    scene.collection.objects.link(cam)
    cam.location = pos+right*offset[0]+forward*offset[1]+up*offset[2]
    cam.rotation_euler = (pos+up*target-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.lens = lens
    cam.data.clip_end = 5500
    return cam

scene.camera = camera('Grid', (4.4,6.6,1.12), .56, 38)
camera('Chase', (.15,-7,1.62), .84, 32)
camera('Circuit', (90,-120,105), 0, 27)
scene.world = bpy.data.worlds.new('Daylight')
scene.world.use_nodes = True
nodes = scene.world.node_tree
sky = nodes.nodes.new('ShaderNodeTexSky')
sky.sky_type = 'NISHITA'
sky.sun_elevation = radians(38)
sky.sun_rotation = radians(32)
sky.sun_disc = False
nodes.links.new(sky.outputs[0],nodes.nodes.get('Background').inputs[0])
nodes.nodes.get('Background').inputs[1].default_value = .18
sun = bpy.data.objects.new('Sun',bpy.data.lights.new('Sun','SUN'))
scene.collection.objects.link(sun)
sun.data.energy = 3.2
sun.data.angle = radians(1.3)
sun.rotation_euler = Vector((-0.45,-0.65,-0.62)).to_track_quat('-Z','Y').to_euler()
scene.render.engine = 'CYCLES'
scene.cycles.samples = 96
scene.cycles.use_denoising = False
scene.render.resolution_x = 1920
scene.render.resolution_y = 960
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            view = area.spaces.active
            view.region_3d.view_distance = 8
            view.region_3d.view_location = pos
            view.region_3d.view_perspective = 'CAMERA'
            view.clip_end = 5500
            view.overlay.show_overlays = False
            view.shading.color_type = 'TEXTURE'
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=data['target'],compress=True)
print('Saved',data['target'],len(bpy.data.images),'images',flush=True)
