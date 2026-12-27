"""Blender 4.3+. Run with a source .blend open before the glTF exporter.
Call prepare(scene) from another script, or run with -P pbr_export.py --
<destination.glb>. Does not save the .blend or alter any packed image pixels.
"""
import bpy
import sys
from pathlib import Path


def data_sources(socket, visited):
    for link in socket.links:
        node = link.from_node
        if node in visited:
            continue
        visited.add(node)
        if node.type == 'TEX_IMAGE':
            if node.image:
                yield node
        elif node.type in ('NORMAL_MAP','SEPARATE_COLOR','SEPRGB','REROUTE','BUMP','MATH','MAP_RANGE'):
            for source in node.inputs:
                yield from data_sources(source, visited)


def prepare(scene):
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    sources = set()
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        for bsdf in mat.node_tree.nodes:
            if bsdf.type != 'BSDF_PRINCIPLED':
                continue
            for key in ('Normal','Metallic','Roughness','Coat Normal','Coat Roughness','Anisotropic IOR Level'):
                socket = bsdf.inputs.get(key)
                if socket:
                    sources.update(data_sources(socket, set()))
    # If a file doubles as colour and data, leave its colour user untouched.
    others = {node.image for mat in bpy.data.materials if mat.use_nodes
              for node in mat.node_tree.nodes if node.type == 'TEX_IMAGE' and node not in sources}
    copies = {}
    for node in sources:
        image = node.image
        if image.colorspace_settings.name == 'Non-Color':
            continue
        if image in others:
            if image not in copies:
                copies[image] = image.copy()
            node.image = copies[image]
        node.image.colorspace_settings.name = 'Non-Color'
    return len(sources)


if __name__ == '__main__':
    count = prepare(bpy.context.scene)
    print('W11 linear texture nodes', count)
    if '--' in sys.argv:
        destination = Path(sys.argv[sys.argv.index('--')+1])
        if destination.suffix.lower() != '.glb' or destination.exists():
            raise ValueError('Provide a new .glb path')
        bpy.ops.export_scene.gltf(filepath=str(destination), export_format='GLB',
                                  export_yup=True, export_normals=True, export_tangents=True)
