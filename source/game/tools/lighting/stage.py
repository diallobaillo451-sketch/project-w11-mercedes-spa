"""Blender 4.3. Physical units are metres. Run via stage.mjs.
The two meshes isolate alpha cards from solid geometry for BVH tracing.
Optionally set W11_BLEND_DIR to keep the geometry scenes for inspection.
"""
import bpy
import numpy as np
from math import cos, sin, sqrt, pi, exp
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from pathlib import Path
import json, os, struct, sys, time

start = time.perf_counter()
folder = Path(sys.argv[-1])
model = json.loads((folder/'model.json').read_text())
asset, car = model['id'], model['car']
parts = model['parts']
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = asset
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

with (folder/'geometry').open('rb') as f:
    for p in parts:
        def read(dtype, n):
            return np.fromfile(f, dtype, n*3).reshape(-1,3)
        p['v'] = read('<f4',p['count'])
        p['n'] = read('<f4',p['count'])
        p['i'] = read('<u4',p['faces'])
        # glTF (+Y up, -Z forward) -> Blender (+Z up, +Y forward)
        for a in (p['v'],p['n']):
            a[:,[1,2]] = a[:,[2,1]]
            a[:,1] *= -1

def add_mesh(solid):
    sub = [p for p in parts if p['solid']==solid]
    if not sub:
        return
    name = asset+(' · surfaces' if solid else ' · cards')
    m = bpy.data.meshes.new(name)
    n = sum(p['count'] for p in sub)
    nf = sum(p['faces'] for p in sub)
    m.vertices.add(n)
    m.loops.add(3*nf)
    m.polygons.add(nf)
    m.vertices.foreach_set('co',np.concatenate([p['v'] for p in sub]).ravel())
    indices = np.empty((nf,3),dtype=np.int32)
    slots = np.empty(nf,dtype=np.int32)
    materials = {}
    i = j = 0
    for p in sub:
        key = p['label']
        if key not in materials:
            materials[key] = len(materials)
            mat = bpy.data.materials.new(key)
            mat.diffuse_color = p['base']
            m.materials.append(mat)
        slots[i:i+p['faces']] = materials[key]
        indices[i:i+p['faces']] = p['i']+j
        i += p['faces']
        j += p['count']
    m.loops.foreach_set('vertex_index',indices.ravel())
    m.polygons.foreach_set('loop_start',np.arange(0,nf*3,3,dtype=np.int32))
    m.polygons.foreach_set('material_index',slots)
    m.update(calc_edges=True)
    obj = bpy.data.objects.new(name,m)
    scene.collection.objects.link(obj)
    return obj

solid = add_mesh(True)
add_mesh(False)
bpy.context.view_layer.update()
if os.getenv('W11_BLEND_DIR'):
    path = Path(os.environ['W11_BLEND_DIR'])
    path.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path/(asset+'.blend')),compress=True)
bvh = BVHTree.FromObject(solid,bpy.context.evaluated_depsgraph_get())
cast = bvh.ray_cast
print(asset, sum(p['faces'] for p in parts),'triangles',len(parts),'parts',flush=True)

def contact():
    # Project actual geometry into the existing three height bands. The
    # transparent channel carries cosine-weighted finite-distance occlusion.
    width,height = 96,224
    points = np.concatenate([p['v'] for p in parts if p['solid']])
    ground = float(np.percentile(points[:,2],.015))
    print('Bounds',points.min(axis=0),points.max(axis=0),'ground',ground,flush=True)
    assert -0.5<ground<0.25 and 4.3<np.ptp(points[:,1])<7
    tex = np.zeros((height,width,4),dtype=np.float32)
    rays = []
    for k in range(20):
        r = sqrt((k+.5)/20)
        rays.append(Vector((r*cos(k*2.399963),r*sin(k*2.399963),sqrt(1-r*r))))
    up = Vector((0,0,1))
    for j in range(height):
        y = ((j+.5)/height-.5)*5.6
        for i in range(width):
            x = ((i+.5)/width-.5)*2.3
            origin = Vector((x,y,ground+.006))
            occluded = 0
            for d in rays:
                dist = cast(origin,d,1.8)[3]
                if dist is not None:
                    occluded += exp(-dist*1.6)
            tex[j,i,3] = min(1.0,1.46*occluded/len(rays))
            for z,lo,hi in ((0,-.02,.315),(1,.315,.695),(2,.695,1.33)):
                if cast((x,y,ground+lo),up,hi-lo)[0] is not None:
                    tex[j,i,z] = 1
    # Separable tent penumbra, softer for elevated surfaces.
    for layer,count in enumerate((2,4,7,3)):
        a = tex[:,:,layer]
        for k in range(count):
            for axis in (0,1):
                a[:] = .25*(np.roll(a,1,axis)+np.roll(a,-1,axis))+.5*a
    tex[:2] = tex[-2:] = 0
    tex[:,:2] = tex[:,-2:] = 0
    return np.rint(255*tex).astype('u1').tobytes()

def relief():
    # Share ray samples across UV seams and densely tessellated planar faces.
    # A vertex on the other side of a thin wall gets its own normal bucket.
    sub = [p for p in parts if p['receive']]
    out = bytearray(struct.pack('<II',0x71314F41,len(sub)))
    if not sub:
        return out
    xyz = np.concatenate([p['v'] for p in sub])
    normals = np.concatenate([p['n'] for p in sub])
    cells = np.rint(xyz*9).astype('<i4')
    bins = np.rint(normals*2).astype('<i4')+2
    key = ((cells[:,0].astype('i8')*131071+cells[:,1])*65537+cells[:,2])*125 + bins @ [25,5,1]
    _,first,remap = np.unique(key,return_index=True,return_inverse=True)
    print(asset,len(xyz),'receivers',len(first),'probes',flush=True)
    # Short rays carry seam and joint occlusion; longer rays measure shelter
    # under grandstands, gantries and service buildings.
    directions=[]
    for i in range(9):
        r = sqrt((i+.5)/9)
        directions.append((r*cos(i*2.399963),r*sin(i*2.399963),sqrt(1-r*r)))
    values = np.zeros(len(first),dtype='u1')
    up,side = Vector((0,0,1)),Vector((0,1,0))
    for i,(point,normal) in enumerate(zip(xyz[first].tolist(),normals[first].tolist())):
        n = Vector(normal)
        if n.length_squared<.5:
            continue
        n.normalize()
        t = n.cross(up if abs(n.z)<.94 else side).normalized()
        b = n.cross(t)
        start = Vector(point)+n*.023
        close = shelter = 0.
        for x,y,z in directions:
            d = t*x+b*y+n*z
            dist = cast(start,d,8.)[3]
            if dist is not None:
                close += max(0.,1.-dist/.68)**2
                shelter += max(0.,1.-dist/8.)*max(.0,d.z)
        values[i] = min(15,round(close*3.1)) + 16*min(15,round(shelter*5.2))
    values = values[remap]
    offset=0
    for p in sub:
        n = p['count']
        tile = 0 if p['tile']=='base' else 1+int(p['tile'][1:])
        out.extend(struct.pack('<HHHII',tile,p['mesh'],p['prim'],n,p['faces']))
        out.extend(values[offset:offset+n].tobytes())
        offset+=n
    return out

(folder/'result').write_bytes(contact() if car else relief())
print(asset,'Blender',round(time.perf_counter()-start,2),'seconds',flush=True)
