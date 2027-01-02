"""Blender 4.3. See tools/board_survey.py for the input BVH pass.
blender -b --factory-startup --python-exit-code 1 -P tools/boards/bake.py -- PUBLIC SURVEY_DIR OUTPUT [BLEND]
All geometry originates in editable Blender meshes. Export only the printed
surfaces and new supports. No copy of the race track or collision data.
"""
import bpy
import json
import struct
import sys
from pathlib import Path
from mathutils import Vector

HERE=Path(__file__).parent
ROOT,WORK,OUT,*SAVE=map(Path,sys.argv[sys.argv.index('--')+1:])
PLAN=json.loads((HERE/'venues.json').read_text())
NAMES='Pirelli Rolex Aramco Singapore Petronas GulfAir Etihad Lenovo DHL MSC Qatar Allianz ING AWS Bridgestone Steel'.split()
UP=Vector((0,1,0))
def blender(v):
    return (v.x,-v.z,v.y)
def gltf(v):
    return (v.x,v.z,-v.y)

def simplify(run):
    if len(run)<=2:
        return run
    a,d=run[0],run[-1]-run[0]
    # Distance to the chord, including elevation, is bounded to prevent
    # a flat decal cutting through the barrier on a bend.
    err,k=max(((p-a).cross(d).length/max(.001,d.length),j)
              for j,p in enumerate(run[1:-1],1))
    if err<.017:
        return [a,run[-1]]
    return simplify(run[:k+1])+simplify(run[k:])[1:]

class Sheet:
    def __init__(self):
        self.pos=[]
        self.faces=[]
        self.uv=[]
        self.labels=[]

    def quad(self,a,b,c,d,brand='Steel',u0=.25,u1=.5):
        row=NAMES.index(brand)
        v0=1-(row+.89)/16
        v1=1-(row+.11)/16
        if brand=='Steel':
            v0=v1=1-15.5/16
        self.faces.append(tuple(range(len(self.pos),len(self.pos)+4)))
        self.pos.extend(map(blender,(a,b,c,d)))
        self.uv.extend([(u0,v0),(u1,v0),(u1,v1),(u0,v1)])

    def print_run(self,name,brand,station,points,height,repeats):
        distances=[0]
        for a,b in zip(points,points[1:]):
            distances.append(distances[-1]+(b-a).length)
        count=len(points)-1
        self.labels.append([name,brand,station,len(self.faces),count])
        y=UP*(height*.5)
        for k,(a,b) in enumerate(zip(points,points[1:])):
            self.quad(a-y,b-y,b+y,a+y,brand,repeats*distances[k]/distances[-1],
                      repeats*distances[k+1]/distances[-1])

    def beam(self,a,b,depth,width,forward):
        # A square-section beam. The two end rings share the same local axes.
        x=(b-a).normalized()
        y=forward.cross(x).normalized()*width*.5
        z=x.cross(y).normalized()*depth*.5
        loop=[-y-z,y-z,y+z,-y+z]
        for j,k in zip(loop,loop[1:]+loop[:1]):
            self.quad(a+j,a+k,b+k,b+j)
        self.quad(*[a+w for w in reversed(loop)])
        self.quad(*[b+w for w in loop])

    def fascia(self,a,b,normal,height,brand,station):
        repeat=max(1,round((b-a).length/(height*5.2)))
        self.print_run('over',brand,station,[a,b],height,repeat)
        for sign in (-1,1):
            edge=UP*sign*(height*.5+.011)-normal*.022
            self.beam(a+edge,b+edge,.06,.036,normal)

    def mesh(self,scene,tile,mat):
        mesh=bpy.data.meshes.new(tile)
        mesh.from_pydata(self.pos,[],self.faces)
        mesh.update()
        if mesh.validate():raise ValueError('Invalid quads '+tile)
        uv=mesh.uv_layers.new(name='Vinyl')
        for loop in mesh.loops:
            uv.data[loop.index].uv=self.uv[loop.vertex_index]
        mesh.materials.append(mat)
        obj=bpy.data.objects.new(scene.name+'_'+tile,mesh)
        obj['tile']=tile
        obj['panels']=json.dumps(self.labels,separators=(',',':'))
        scene.collection.objects.link(obj)
        return obj

def build(scene,meta,data,plan,material):
    sheets={}
    def sheet(tile):
        if tile not in sheets:sheets[tile]=Sheet()
        return sheets[tile]
    def centre(i):
        j=i%meta['N']
        return Vector((meta['cx'][j],meta['cy'][j],meta['cz'][j]))
    def heading(i):
        d=centre(i+3)-centre(i-3)
        d.y=0
        return d.normalized()

    # Keep timber, openings, screens, distance markers and the original
    # printed barriers outside the allowlist. Keep pockets of unprinted wall.
    selected=[]
    for tile,mat,start,side,raw in data['walls']:
        if mat not in plan['walls'] or len(raw)<14:
            continue
        selected.append((tile,mat,start,side,raw))
    for tile,mat,start,side,raw in selected:
        # Keep a maximum of 108 metres per run with breathing room before
        # and after. On long pit walls leave a break for the next marshal.
        for begin in range(0,len(raw),171):
            block=raw[begin:begin+110]
            if len(block)<14:continue
            i=start+begin
            brand=next(b for s,b in reversed(plan['sectors']) if i>=s)
            points=[Vector(p) for p in block]
            h=[p.y for p in points]
            for j,p in enumerate(points):
                heights=h[max(0,j-3):j+4]
                p.y=max(p.y-.047,min(p.y+.025,sum(heights)/len(heights)))
            if side==1:points.reverse()
            points=simplify(points)
            length=sum((a-b).length for a,b in zip(points,points[1:]))
            if length<9:continue
            sheet(tile).print_run('wall',brand,i,points,.794,max(2,round(length/4.55)))

    # Do not infer sponsors from material names. Match specific surveyed
    # bridge faces with their local partner and preserve all other signs.
    for s,material_name,brand in plan['facades']:
        row=next(row for row in data['over'] if row[2:4]==[material_name,s])
        q,tile,_,_,right,l,r,top,base,h=row
        right=Vector(right)
        normal=right.cross(UP)
        if normal.dot(heading(s))>-.84 or h-base<3.3:raise ValueError((s,tile))
        mid=Vector(q)+normal*.092+UP*((top-base)/2)
        height=min(top+base-.028,3.8)
        sheet(tile).fascia(mid-right*(l-.03),mid+right*(r-.03),normal,height,brand,s)

    # Interlagos has no transverse sponsor decks on these straights.
    # Both feet are measured on the backs of existing walls. Leave the
    # original timing gantry at 34 m, start lights and pit openings alone.
    for s,brand in plan.get('structures',[]):
        f=heading(s)
        right=Vector((-f.z,0,f.x))
        p=centre(s)
        feet=[]
        for side in (-1,1):
            tile,mat,start,_,pts=next(run for run in selected if run[3]==side
                and run[2]+2<=s<run[2]+len(run[4])-2)
            v=Vector(pts[s-start])
            clearance=(v-p).dot(right)*side
            if clearance<meta['wl' if side<0 else 'wr'][s]-.2:raise ValueError('Unsafe support')
            feet.append(p+right*side*(clearance+.41)-UP*.46)
        obj=sheet(tile)
        a,b=[v+UP*6.86-f*.44 for v in feet]
        obj.fascia(a,b,-f,2.24,brand,s)
        for k,end in enumerate((a,b)):
            obj.beam(feet[k],end+f*.44+UP*1.12,.52,.52,-f)
        for sign in (-1,1):
            off=UP*(1.025*sign)+f*.48
            obj.beam(a+off-right*.25,b+off+right*.25,.87,.19,-f)
        obj.beam(a+f*.09-right*.245,b+f*.09+right*.245,.13,2.22,-f)
        for i in range(12):
            aa=a.lerp(b,i/12)+UP*(.99 if i%2 else -.99)
            bb=a.lerp(b,(i+1)/12)-UP*(.99 if i%2 else -.99)
            obj.beam(aa+f*.82,bb+f*.82,.115,.115,-f)
    if SAVE:
        # A low-resolution guide for the artist, excluded from game exports.
        guide=bpy.data.meshes.new('Road guide')
        verts=[]
        for i in range(0,meta['N'],5):
            f=heading(i)
            r=Vector((-f.z,0,f.x))
            verts.extend([blender(centre(i)-r*meta['wl'][i]),blender(centre(i)+r*meta['wr'][i])])
        n=len(verts)
        guide.from_pydata(verts,[],[(k,k+1,(k+3)%n,(k+2)%n) for k in range(0,n,2)])
        guide.materials.append(asphalt)
        obj=bpy.data.objects.new('Road guide - excluded',guide)
        obj.hide_render=True
        scene.collection.objects.link(obj)
    return [sheets[t].mesh(scene,t,material) for t in sorted(sheets)]

def export(objects,path):
    # glTF 2.0 in Blender's Y-up export frame. Explicit buffers avoid
    # glTF add-on version differences and 17 duplicate copies of the atlas.
    blob=bytearray()
    doc=dict(asset=dict(version='2.0',generator='Blender '+bpy.app.version_string+' W11 signage'),
             scene=0,scenes=[{'nodes':[]}],nodes=[],meshes=[],accessors=[],bufferViews=[])
    def accessor(values,fmt,typ,target):
        while len(blob)%4:blob.append(0)
        start=len(blob)
        for value in values:blob.extend(struct.pack('<'+fmt,*value))
        entry=dict(bufferView=len(doc['bufferViews']),componentType=5123 if fmt=='H' else 5126,
                   count=len(values),type=typ)
        if typ=='VEC3':
            entry.update(min=list(map(min,zip(*values))),max=list(map(max,zip(*values))))
        doc['bufferViews'].append(dict(buffer=0,byteOffset=start,byteLength=len(blob)-start,target=target))
        doc['accessors'].append(entry)
        return len(doc['accessors'])-1
    for obj in objects:
        mesh=obj.data
        uv=mesh.uv_layers.active.data
        pos,tex,idx=[],[],[]
        for poly in mesh.polygons:
            if len(poly.vertices)!=4 or poly.area<.00001:raise ValueError(obj.name)
            k=len(pos)
            for loop in poly.loop_indices:
                pos.append(gltf(mesh.vertices[mesh.loops[loop].vertex_index].co))
                u,v=uv[loop].uv
                tex.append((u,1-v))
            idx.extend([(k,),(k+1,),(k+2,),(k,),(k+2,),(k+3,)])
        attributes=dict(POSITION=accessor(pos,'fff','VEC3',34962),TEXCOORD_0=accessor(tex,'ff','VEC2',34962))
        primitive=dict(attributes=attributes,indices=accessor(idx,'H','SCALAR',34963))
        doc['scenes'][0]['nodes'].append(len(doc['nodes']))
        doc['nodes'].append(dict(name=obj['tile'],mesh=len(doc['meshes']),extras=dict(panels=json.loads(obj['panels']))))
        doc['meshes'].append(dict(primitives=[primitive]))
    doc['buffers']=[dict(byteLength=len(blob))]
    header=json.dumps(doc,separators=(',',':')).encode()
    header+=b' '*(-len(header)%4)
    path.write_bytes(struct.pack('<4sIIII',b'glTF',2,len(header)+len(blob)+28,len(header),0x4e4f534a)+header+
                     struct.pack('<II',len(blob),0x004e4942)+blob)

bpy.ops.wm.read_factory_settings(use_empty=True)
asphalt=bpy.data.materials.new('Road guide')
asphalt.diffuse_color=(.115,.126,.14,1)
mat=bpy.data.materials.new('Trackside print')
mat.use_nodes=True
bsdf=mat.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Roughness'].default_value=.59
tex=mat.node_tree.nodes.new('ShaderNodeTexImage')
tex.image=bpy.data.images.load(str((OUT/'print-1024.webp').resolve()))
tex.image.pack()
mat.node_tree.nodes.active=tex
mat.node_tree.links.new(tex.outputs['Color'],bsdf.inputs['Base Color'])
for i,(cid,plan) in enumerate(PLAN.items()):
    name={'albertpark':'albert_park_2018','imola':'imola_2024'}.get(cid,cid)
    meta=json.loads((ROOT/('track' if cid=='spa' else 'track_'+name)/'surface.json').read_text())
    scene=bpy.context.scene if i==0 else bpy.data.scenes.new(cid)
    scene.name=cid
    objects=build(scene,meta,json.loads((WORK/(cid+'.data')).read_text()),plan,mat)
    export(objects,OUT/(cid+'.glb'))
    print(cid,len(objects),sum(len(o.data.polygons) for o in objects),'quads',flush=True)
if SAVE:
    bpy.context.window.scene=bpy.data.scenes['interlagos']
    # Frame the front of the first gantry in the opening 3D viewport.
    eye,target=Vector((4,-98,6)),Vector((.45,-137,8.5))
    for area in bpy.context.window.screen.areas:
        if area.type!='VIEW_3D':continue
        space=area.spaces.active
        space.clip_end=16000
        space.shading.type='SOLID'
        space.shading.color_type='TEXTURE'
        space.shading.light='FLAT'
        space.overlay.show_overlays=False
        view=space.region_3d
        view.view_location=target
        view.view_distance=(eye-target).length
        view.view_rotation=(target-eye).to_track_quat('-Z','Y')
        view.view_perspective='PERSP'
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(SAVE[0].resolve()),compress=True)
