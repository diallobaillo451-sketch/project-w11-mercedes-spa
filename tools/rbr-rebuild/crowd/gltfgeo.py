"""charge les tuiles glTF d'un circuit (repère scène du jeu) : triangles monde + nom de matériau"""
import json, os, glob, numpy as np
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
def qmat(t, r, s):
    x, y, z, w = r
    R = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    M = np.eye(4); M[:3, :3] = R * np.array(s)[None, :]; M[:3, 3] = t; return M
def node_mat(n):
    if 'matrix' in n: return np.array(n['matrix']).reshape(4, 4).T
    return qmat(n.get('translation', [0, 0, 0]), n.get('rotation', [0, 0, 0, 1]), n.get('scale', [1, 1, 1]))
def load(path):
    g = json.load(open(path)); d = os.path.dirname(path); bufs = {}
    def buf(i):
        if i not in bufs: bufs[i] = open(os.path.join(d, g['buffers'][i]['uri']), 'rb').read()
        return bufs[i]
    def acc(i):
        a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]; dt = CT[a['componentType']]; nc = NC[a['type']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride', 0); isz = np.dtype(dt).itemsize * nc
        raw = buf(bv['buffer'])
        if stride and stride != isz:
            arr = np.frombuffer(raw, np.uint8, a['count'] * stride, off).reshape(a['count'], stride)[:, :isz].copy().view(dt).reshape(a['count'], nc)
        else: arr = np.frombuffer(raw, dt, a['count'] * nc, off).reshape(a['count'], nc)
        arr = arr.astype(np.float64)
        if a.get('normalized'): arr /= {np.int8: 127, np.uint8: 255, np.int16: 32767, np.uint16: 65535}.get(dt, 1)
        return arr
    out = []
    def walk(ni, M):
        n = g['nodes'][ni]; W = M @ node_mat(n)
        if 'mesh' in n:
            for p in g['meshes'][n['mesh']]['primitives']:
                if p.get('mode', 4) != 4: continue
                P = acc(p['attributes']['POSITION'])[:, :3]
                I = acc(p['indices'])[:, 0].astype(np.int64) if 'indices' in p else np.arange(len(P))
                Pw = (np.c_[P, np.ones(len(P))] @ W.T)[:, :3]
                mat = g['materials'][p['material']].get('name', '') if 'material' in p else ''
                out.append((Pw[I.reshape(-1, 3)], mat, n.get('name', '')))
        for c in n.get('children', []): walk(c, W)
    sc = g['scenes'][g.get('scene', 0)]
    for r in sc['nodes']: walk(r, np.eye(4))
    return out
import subprocess
def circuit_tris(scene_dir):
    allt = []; cache = '/tmp/dm/' + os.path.basename(scene_dir.rstrip('/')); os.makedirs(cache, exist_ok=True)
    for f in sorted(glob.glob(os.path.join(scene_dir, '*.gltf'))):
        b = os.path.basename(f)
        if '_lod' in b or '_lm' in b: continue
        g = json.load(open(f))
        if 'EXT_meshopt_compression' in (g.get('extensionsUsed') or []):
            o = os.path.join(cache, b)
            if not os.path.exists(o): subprocess.run(['node', '' + os.path.dirname(os.path.abspath(__file__)) + '/demeshopt.mjs', f, o], check=True)
            f = o
        allt += load(f)
    return allt
