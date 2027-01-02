"""Survey the production meshes with Blender 4.3 before running boards/bake.py.
blender -b --factory-startup --python-exit-code 1 -P tools/board_survey.py -- PUBLIC SURVEY_DIR [CIRCUIT ...]
"""
import sys,json,subprocess
from pathlib import Path
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
UP=Vector((0,1,0))
ROOT,WORK,*IDS=sys.argv[sys.argv.index('--')+1:]
WORK=Path(WORK)
def read_scene(circuit):
    verts,tri,owner=[],[],[]
    decoder=Path(__file__).with_name('board_meshes.mjs')
    with subprocess.Popen(['node',decoder,ROOT,circuit],stdout=subprocess.PIPE) as pipe:
        while line:=pipe.stdout.readline():
            tile,mat,m,np_,ni=json.loads(line)
            p=np.frombuffer(pipe.stdout.read(4*np_),dtype='<f4').reshape(-1,3)
            t=np.frombuffer(pipe.stdout.read(4*ni),dtype='<u4').reshape(-1,3)
            A=np.array(m).reshape(4,4).T
            p=p@A[:3,:3].T+A[:3,3]
            a,b,c=p[t[:,0]],p[t[:,1]],p[t[:,2]]
            normal=np.cross(b-a,c-a)
            # Omit horizontal caps, sub-centimetre slivers and ground.
            t=t[(np.linalg.norm(normal,axis=1)>.016)&(abs(normal[:,1])<.52*np.linalg.norm(normal,axis=1))]
            if not len(t):continue
            u,ii=np.unique(t.ravel(),return_inverse=True)
            tri.extend((ii.reshape(-1,3)+len(verts)).tolist())
            verts.extend(p[u].tolist())
            owner.extend([(tile,mat)]*len(t))
        if pipe.wait():raise ValueError(circuit)
    print(circuit,len(verts),len(tri),flush=True)
    return BVHTree.FromPolygons(verts,tri,all_triangles=True),owner

def frame(c):
    name={'albertpark':'albert_park_2018','imola':'imola_2024'}.get(c,c)
    m=json.loads((Path(ROOT)/('track' if c=='spa' else 'track_'+name)/'surface.json').read_text())
    centres=list(map(Vector,zip(m['cx'],m['cy'],m['cz'])))
    n=len(centres)
    def at(i):
        d=centres[(i+3)%n]-centres[(i-3)%n]
        d.y=0
        d.normalize()
        return centres[i%n],d,Vector((-d.z,0,d.x))
    return m,at

def survey(c):
    meta,at=frame(c)
    n=meta['N']
    tree,owner=read_scene(c)
    walls,gantries=[],[]
    def wall(i,side):
        p,t,r=at(i)
        r*=side
        hit,norm,face,d=tree.ray_cast(p+UP*.60,r,29)
        if face is None or abs(norm.dot(r))<.8 or abs(norm.y)>.15 or d<max(4.5,meta['wl' if side<0 else 'wr'][i]-.25):
            return
        for dh in (.38,.28,.48,.18,.58,.08,.68,-.02,-.12,-.22):
            top,_,f,D=tree.ray_cast(p+UP*(.6+dh),r,29)
            if f is None or owner[f]!=owner[face] or abs(D-d)>.065:continue
            bot,_,b,B=tree.ray_cast(p+UP*(dh-.22),r,29)
            if b is not None and owner[b]==owner[face] and abs(B-D)<.065:
                return owner[face],(top+bot)*.5-r*.052
    for side in (-1,1):
        run=[]
        for i in range(n+1):
            sm=wall(i,side) if i<n else None
            if run and (not sm or sm[0]!=key or not .36<(sm[1]-run[-1]).length<1.8 or abs(sm[1].y-run[-1].y)>.19):
                if len(run)>=11:
                    walls.append([*key,i-len(run),side,[[round(x,3) for x in v]for v in run]])
                run=[]
            if sm:
                key,v=sm
                run.append(v)
    # Locate usable cross-track faces from the forward direction. A central
    # hit alone is insufficient (start lights, timing gantries, wires).
    for i in range(0,n,3):
        p,t,r=at(i)
        for h in (5.4,6.6,7.8,4.7,9.,10.4):
            q,norm,f,d=tree.ray_cast(p+UP*h,t,3.8)
            if f is None or abs(norm.dot(t))<.85 or abs(norm.y)>.22:continue
            if norm.dot(t)>0:norm=-norm
            normal=Vector((norm.x,0,norm.z)).normalized()
            right=Vector((normal.z,0,-normal.x))
            if any((v-q).length<3.0 for v,*_ in gantries):continue
            def fits(x,y):
                a,_,j,l=tree.ray_cast(q+right*x+UP*y+normal*.42,-normal,.55)
                return j is not None and owner[j][1]==owner[f][1] and abs(l-.42)<.085
            if not all(fits(x,0)for x in (-5,-3,3,5)):continue
            def span(x,y,n):
                for k in range(1,n+1):
                    if not fits(k*x,k*y):return k-1
                return n
            left=span(-.25,0,76)*.25
            rt=span(.25,0,76)*.25
            top=min([next((k-1 for k in range(1,38) if not fits(x,.1*k)),37) for x in (-4,0,4)])*.1
            base=min([next((k-1 for k in range(1,38) if not fits(x,-.1*k)),37) for x in (-4,0,4)])*.1
            if top+base>=.8 and min(left,rt)>=4.75:
                gantries.append([q,*owner[f],round(i+d),list(right),left,rt,top,base,h])
    raw={'walls':walls,'over':[[list(q),*tail]for q,*tail in gantries]}
    (WORK/(c+'.data')).write_text(json.dumps(raw,separators=(',',':')))
    print(c,len(walls),len(gantries),flush=True)

WORK.mkdir(parents=True,exist_ok=True)
for circuit in IDS or json.loads((Path(__file__).parent/'boards'/'venues.json').read_text()):
    survey(circuit)
