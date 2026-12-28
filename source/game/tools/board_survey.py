"""blender -b -t 2 -P tools/board_survey.py -- public src/render/boards.json
Cast from the racing surface into bare barriers. Keep tile ownership, don't
cover existing advertising, bridge gaps, gates, or draw on horizontal faces.
The survey uses glTF metres / Y up throughout, including inside Blender.
"""
import json
import subprocess
import sys
from pathlib import Path
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def import_walls(root, circuit):
    # Blender's bundled glTF importer doesn't support these Meshopt tiles.
    decoder = Path(__file__).with_name('board_meshes.mjs')
    meshes, ownership = [], []
    with subprocess.Popen(['node', decoder, root, circuit], stdout=subprocess.PIPE) as pipe:
        for line in pipe.stdout:
            tile, mat, shift, xyz, idx = json.loads(line)
            mesh = bpy.data.meshes.new(mat)
            mesh.from_pydata(list(zip(*[iter(xyz)]*3)), [], list(zip(*[iter(idx)]*3)))
            mesh.update()
            obj = bpy.data.objects.new(tile, mesh)
            bpy.context.scene.collection.objects.link(obj)
            obj.location = shift
            meshes.append(obj)
            bare = mat.startswith('concrete-barrie-raw') or mat in ('Merged_materials', 'tentrail_15', 'fences.003')
            ownership.extend([tile if bare else None]*len(mesh.polygons))
        if pipe.wait():
            raise RuntimeError(circuit)
    bpy.context.view_layer.update()
    vertices, triangles = [], []
    for obj in meshes:
        start = len(vertices)
        world = obj.matrix_world
        vertices.extend(world @ v.co for v in obj.data.vertices)
        triangles.extend(tuple(i+start for i in p.vertices) for p in obj.data.polygons)
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(data)
    return BVHTree.FromPolygons(vertices, triangles, all_triangles=True), ownership


def simplify(run):
    # Keep deviations below the decal standoff, including vertically on grades.
    if len(run) <= 2:
        return run
    a, d = run[0], run[-1]-run[0]
    err, k = max(((p-a).cross(d).length/max(.001,d.length),i)
                 for i,p in enumerate(run[1:-1],1))
    if err < .014:
        return [a, run[-1]]
    return simplify(run[:k+1])[:-1] + simplify(run[k:])


def survey(root, circuit):
    path = root / ('track' if circuit == 'spa' else 'track_'+circuit)
    meta = json.loads((path/'surface.json').read_text())
    centres = list(map(Vector, zip(meta['cx'], meta['cy'], meta['cz'])))
    tree, owner = import_walls(root,circuit)
    n = len(centres)
    up = Vector((0,1,0))

    def probe(i, side):
        p = centres[i]
        t = centres[(i+2)%n]-centres[i-2]
        r = Vector((-t.z,0,t.x)).normalized()*side
        hit, normal, face, dist = tree.ray_cast(p+up*.60,r,30)
        if hit is None or not owner[face] or abs(normal.dot(r))<.79 or abs(normal.y)>.15 or dist<5:
            return
        # Fit around the nominal panel centre; allow for crossfall
        # without following the top of a tall retaining wall.
        for dh in (.38,.28,.48,.18,.58,.08,.68,-.02,-.12,-.22):
            top,_,f,D = tree.ray_cast(p+up*(.6+dh),r,30)
            if top is None or owner[f]!=owner[face] or abs(D-dist)>.065:
                continue
            bottom,_,b,B = tree.ray_cast(p+up*(dh-.22),r,30)
            if bottom is not None and owner[b]==owner[face] and abs(B-D)<.065:
                return owner[face], (top+bottom)*.5-r*.055
        return

    result = []
    for side in (-1,1):
        run, tile = [], None
        for i in range(n+1):
            sample = probe(i,side) if i<n else None
            if run and (not sample or tile!=sample[0] or
                        not .36 < (sample[1]-run[-1]).length < 1.8 or
                        abs(sample[1].y-run[-1].y)>.19):
                if len(run)>=14:
                    # Smooth the quantised height along the supported strip.
                    h = [p.y for p in run]
                    for j,p in enumerate(run):
                        window = h[max(0,j-3):j+4]
                        p.y = max(p.y-.07,min(p.y+.025,sum(window)/len(window)))
                    points = simplify(run)
                    result.append([tile, round((i-len(run))*meta['ds']), side,
                                   [round(v,3) for p in points for v in p]])
                run = []
            if sample:
                tile, point = sample
                run.append(point)
    return result


root, out = map(Path, sys.argv[sys.argv.index('--')+1:])
data = {}
for circuit in ['interlagos','marina','barcelona','monza','spa','yas']:
    rows = survey(root,circuit)
    print(circuit, len(rows), sum(len(row[3])//3 for row in rows), flush=True)
    data[circuit] = rows
out.write_text(json.dumps(data,separators=(',',':'))+'\n')
