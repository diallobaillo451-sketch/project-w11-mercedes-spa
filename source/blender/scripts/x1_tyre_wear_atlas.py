"""x1 — Tyre wear atlas (Blender 5.3, headless, blender-agent-skills conventions: run(**kw) -> dict, @@JSON@@).

Builds procedural wear materials on a CYLINDER the size of a 13" F1 slick (r = 0.33 m, tread 0.305 m)
so every channel is seamless around the circumference, then self-bakes each channel with the
blender-texture-baking skill (bake_maps.py, EMIT pass, Cycles CPU) into the cylinder's rectangular UV:
  R = graining (lateral ridges of torn rubber, clustered)   G = blistering (round pits, mid-tread)
  B = marbles / pick-up (dark rubber lumps)                  A = abrasion (scuffs along the rolling direction)
The game samples it with cylindrical coordinates in the tyre shader (src/render/tyreWear.ts).
Usage: python run_in_blender.py x1_tyre_wear_atlas.py -- --out /path/dir --res 1024
"""
import math
import os
import sys

import bpy

SK = os.environ.get('BLENDER_SKILLS', os.path.expanduser('~/.agents/skills'))
sys.path.insert(0, os.path.join(SK, 'blender-core', 'scripts'))
sys.path.insert(0, os.path.join(SK, 'blender-texture-baking', 'scripts'))
import _bpyx as bx  # noqa: E402

R, W = 0.33, 0.305


def cylinder():
    me = bpy.data.meshes.new('TyreTread')
    seg = 256
    verts, faces, uvs = [], [], []
    for i in range(seg + 1):
        a = 2 * math.pi * i / seg
        for j, x in enumerate((-W / 2, W / 2)):
            verts.append((x, R * math.cos(a), R * math.sin(a)))
    for i in range(seg):
        a, b = i * 2, (i + 1) * 2
        faces.append((a, b, b + 1, a + 1))
    me.from_pydata(verts, [], faces)
    uv = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            i, j = vi // 2, vi % 2
            uv.data[li].uv = (i / seg, j)
    ob = bpy.data.objects.new('TyreTread', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def node(nt, t, loc, **kw):
    n = nt.nodes.new(t); n.location = loc
    for k, v in kw.items():
        if k.startswith('in_'):
            n.inputs[k[3:].replace('_', ' ')].default_value = v
        else:
            setattr(n, k, v)
    return n


def channel_material(kind):
    m = bpy.data.materials.new('wear_' + kind)
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = node(nt, 'ShaderNodeOutputMaterial', (900, 0))
    emi = node(nt, 'ShaderNodeEmission', (700, 0))
    nt.links.new(emi.outputs[0], out.inputs['Surface'])
    tc = node(nt, 'ShaderNodeTexCoord', (-900, 0))
    co = tc.outputs['Object']  # metres on the cylinder → seamless around the tyre
    L = nt.links.new
    def ramp(src, a, b, loc):
        r = node(nt, 'ShaderNodeMapRange', loc, in_From_Min=a, in_From_Max=b, in_To_Min=0.0, in_To_Max=1.0, clamp=True)
        L(src, r.inputs['Value']); return r.outputs[0]
    def mul(a, b, loc):
        n = node(nt, 'ShaderNodeMath', loc, operation='MULTIPLY'); L(a, n.inputs[0]); L(b, n.inputs[1]); return n.outputs[0]
    if kind == 'grain':
        # ridges across the tread: wave along the circumference (Y/Z ring) distorted by noise, masked by clusters
        sep = node(nt, 'ShaderNodeSeparateXYZ', (-700, 0)); L(co, sep.inputs[0])
        ang = node(nt, 'ShaderNodeMath', (-500, 0), operation='ARCTAN2'); L(sep.outputs['Z'], ang.inputs[0]); L(sep.outputs['Y'], ang.inputs[1])
        circ = node(nt, 'ShaderNodeMath', (-300, 0), operation='MULTIPLY', in_Value=R); L(ang.outputs[0], circ.inputs[0]); circ.inputs[1].default_value = R
        comb = node(nt, 'ShaderNodeCombineXYZ', (-100, 0)); L(circ.outputs[0], comb.inputs['X']); L(sep.outputs['X'], comb.inputs['Y'])
        wave = node(nt, 'ShaderNodeTexWave', (100, 100), wave_type='BANDS', bands_direction='X', in_Scale=28.0, in_Distortion=1.6, in_Detail=2.0, in_Detail_Scale=4.0)
        L(comb.outputs[0], wave.inputs['Vector'])  # X = arc length around the tyre → ridges lie ACROSS the tread
        clus = node(nt, 'ShaderNodeTexNoise', (100, -150), in_Scale=7.0, in_Detail=4.0, in_Roughness=0.6)
        L(co, clus.inputs['Vector'])
        a = ramp(wave.outputs['Fac'], 0.5, 0.9, (300, 100)); b = ramp(clus.outputs['Fac'], 0.45, 0.62, (300, -150))
        L(mul(a, b, (500, 0)), emi.inputs['Color'])
    elif kind == 'blister':
        vor = node(nt, 'ShaderNodeTexVoronoi', (100, 100), feature='F1', in_Scale=55.0, in_Randomness=1.0)
        L(co, vor.inputs['Vector'])
        pit = ramp(vor.outputs['Distance'], 0.32, 0.12, (300, 100))  # inverted: centre of cell = pit
        clus = node(nt, 'ShaderNodeTexNoise', (100, -150), in_Scale=4.0, in_Detail=3.0)
        L(co, clus.inputs['Vector'])
        b = ramp(clus.outputs['Fac'], 0.46, 0.6, (300, -150))
        L(mul(pit, b, (500, 0)), emi.inputs['Color'])
    elif kind == 'marbles':
        vor = node(nt, 'ShaderNodeTexVoronoi', (100, 100), feature='F1', in_Scale=140.0, in_Randomness=1.0)
        L(co, vor.inputs['Vector'])
        lump = ramp(vor.outputs['Distance'], 0.28, 0.08, (300, 100))
        n2 = node(nt, 'ShaderNodeTexNoise', (100, -150), in_Scale=22.0, in_Detail=2.0)
        L(co, n2.inputs['Vector'])
        b = ramp(n2.outputs['Fac'], 0.45, 0.7, (300, -150))
        L(mul(lump, b, (500, 0)), emi.inputs['Color'])
    else:  # abrasion: fine streaks along the rolling direction (stretched across X = tread width small scale)
        mp = node(nt, 'ShaderNodeMapping', (-600, 0)); L(co, mp.inputs['Vector']); mp.inputs['Scale'].default_value = (40.0, 2.5, 2.5)
        n1 = node(nt, 'ShaderNodeTexNoise', (-300, 0), in_Scale=6.0, in_Detail=8.0, in_Roughness=0.7)
        L(mp.outputs[0], n1.inputs['Vector'])
        L(ramp(n1.outputs['Fac'], 0.3, 0.75, (300, 0)), emi.inputs['Color'])
    return m


def run(out='//', res=1024, samples=4):
    out = bpy.path.abspath(out); os.makedirs(out, exist_ok=True)
    import bake_maps
    files = {}
    for kind in ('grain', 'blister', 'marbles', 'abrasion'):
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        ob = cylinder()
        ob.data.materials.append(channel_material(kind))
        r = bake_maps.run(low=ob.name, maps=['emit'], res=int(res), samples=int(samples), out=out, name='tyre_' + kind, margin_px=0)
        files[kind] = r
    return {'ok': True, 'out': out, 'bakes': files}


if __name__ == '__main__':
    p = bx.parser(__doc__)
    p.add_argument('--out', default='//'); p.add_argument('--res', type=int, default=1024); p.add_argument('--samples', type=int, default=4)
    bx.cli(run, p)
