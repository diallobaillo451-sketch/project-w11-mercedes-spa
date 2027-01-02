"""Keep colour and data samplers distinct for glTF, without editing the saved scene."""
from contextlib import contextmanager

import bpy


_DATA = {
    'Roughness', 'Metallic', 'Normal', 'Coat Normal', 'Coat Roughness',
    'Coat Weight', 'Clearcoat', 'Clearcoat Normal', 'Clearcoat Roughness',
    'Anisotropic IOR Level', 'Anisotropic', 'Transmission Weight',
}
_COLOUR = {'Base Color', 'Emission', 'Emission Color'}


def _sources(socket, seen):
    """Follow only supported glTF data paths. A normal's strength is not its colour."""
    for link in socket.links:
        node = link.from_node
        if node in seen:
            continue
        seen.add(node)
        if node.type == 'TEX_IMAGE':
            # Alpha is linear even when sampled from an sRGB albedo.
            if node.image and link.from_socket.name != 'Alpha':
                yield node
            continue
        if node.type in {'REROUTE', 'SEPARATE_COLOR', 'SEPRGB', 'SEPXYZ'}:
            yield from _sources(node.inputs[0], seen)
        elif node.type == 'NORMAL_MAP':
            yield from _sources(node.inputs['Color'], seen)
        elif node.type == 'BUMP':
            for name in ('Height', 'Normal'):
                yield from _sources(node.inputs[name], seen)


def _roles(materials):
    for material in materials:
        if not material or not material.use_nodes:
            continue
        for node in material.node_tree.nodes:
            for socket in node.inputs:
                if not socket.is_linked:
                    continue
                if node.type == 'BSDF_PRINCIPLED' and socket.name in _COLOUR:
                    space = 'sRGB'
                elif node.type == 'BSDF_PRINCIPLED' and socket.name in _DATA:
                    space = 'Non-Color'
                elif (node.type == 'GROUP' and node.node_tree and
                      node.node_tree.name.startswith('glTF') and socket.name == 'Occlusion'):
                    space = 'Non-Color'
                else:
                    continue
                for tex in _sources(socket, set()):
                    yield material, tex, space


@contextmanager
def pbr_maps(materials):
    """Validate first, then isolate only incorrect image bindings during export."""
    required = {}
    for material, tex, space in _roles(materials):
        if required.setdefault(tex, space) != space:
            raise ValueError(f'{material.name} / {tex.name}: use separate image nodes '
                             'for colour and data before exporting glTF')

    copies, changed = {}, []
    try:
        for node, space in required.items():
            image = node.image
            if image.colorspace_settings.name == space:
                continue
            # A Blender colour space belongs to the image, not its sampler.
            # Copy once per source/role, preserving all other users of that image.
            key = image, space
            if key not in copies:
                if image.is_dirty:
                    raise ValueError(f'Save or pack edited pixels in {image.name} before export')
                copies[key] = image.copy()
                copies[key].colorspace_settings.name = space
            changed.append((node, image))
            node.image = copies[key]
        yield
    finally:
        for node, image in changed:
            node.image = image
        for image in copies.values():
            bpy.data.images.remove(image)


def export_glb(**options):
    objects = bpy.context.selected_objects if options.get('use_selection') else bpy.context.scene.objects
    materials = {slot.material for obj in objects for slot in obj.material_slots}
    with pbr_maps(materials):
        result = bpy.ops.export_scene.gltf(**options)
        if 'FINISHED' not in result:
            raise RuntimeError(f"glTF export failed for {options.get('filepath')}")
        return result
