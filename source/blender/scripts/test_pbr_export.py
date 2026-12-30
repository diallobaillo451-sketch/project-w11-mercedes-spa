"""Run with blender -b --factory-startup --python-exit-code 1 -P test_pbr_export.py"""
import json
from pathlib import Path
import struct
import sys
import tempfile

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pbr_export import export_glb, pbr_maps


with tempfile.TemporaryDirectory() as directory:
    folder = Path(directory)
    cube = bpy.context.active_object
    material = bpy.data.materials.new('test_paint')
    material.use_nodes = True
    cube.data.materials.clear()
    cube.data.materials.append(material)
    tree = material.node_tree
    shader = tree.nodes.get('Principled BSDF')
    pixels = bpy.data.images.new('atlas', 8, 8)
    pixels.generated_color = (.5, .5, 1., 1.)
    pixels.filepath_raw = str(folder / 'atlas.png')
    pixels.file_format = 'PNG'
    pixels.save()
    atlas = bpy.data.images.load(pixels.filepath_raw)
    atlas.pack()
    colour, packed, normal = [tree.nodes.new('ShaderNodeTexImage') for _ in range(3)]
    colour.image = packed.image = normal.image = atlas
    split = tree.nodes.new('ShaderNodeSeparateColor')
    bump = tree.nodes.new('ShaderNodeNormalMap')
    link = tree.links.new
    link(colour.outputs[0], shader.inputs['Base Color'])
    link(packed.outputs[0], split.inputs[0])
    link(split.outputs[1], shader.inputs['Roughness'])
    link(split.outputs[2], shader.inputs['Metallic'])
    link(normal.outputs[0], bump.inputs['Color'])
    link(bump.outputs[0], shader.inputs['Normal'])
    count = len(bpy.data.images)
    with pbr_maps([material]):
        assert colour.image == atlas and atlas.colorspace_settings.name == 'sRGB'
        assert normal.image == packed.image != atlas
        assert packed.image.colorspace_settings.name == 'Non-Color'
    path = folder / 'roundtrip.glb'
    export_glb(filepath=str(path), export_format='GLB', use_selection=True, export_animations=False)
    assert len(bpy.data.images) == count and normal.image == packed.image == atlas
    glb = path.read_bytes()
    size = struct.unpack_from('<I', glb, 12)[0]
    doc = json.loads(glb[20:20+size])
    exported = doc['materials'][0]
    pbr = exported['pbrMetallicRoughness']
    assert 'normalTexture' in exported
    assert 'baseColorTexture' in pbr and 'metallicRoughnessTexture' in pbr
    assert 'TEXCOORD_0' in doc['meshes'][0]['primitives'][0]['attributes']
    link(colour.outputs[0], shader.inputs['Roughness'])
    try:
        with pbr_maps([material]):
            raise AssertionError('Mixed colour and data output was not caught')
    except ValueError as err:
        assert 'separate image nodes' in str(err)
    assert len(bpy.data.images) == count and colour.image == atlas
    print('GLB sampler separation, UVs and scene restoration OK')
