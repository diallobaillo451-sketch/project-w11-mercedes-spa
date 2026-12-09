# Arbre Poly Haven -> (1) LOD proche décimé (GLB) (2) imposteur 8 vues (atlas couleur + alpha, PNG) pour le moyen/lointain.
# usage : blender -b -P bake_lod.py -- <nom> <hauteur_cible_m> <ratio_decim_branches> <ratio_decim_feuilles>
import bpy,sys,math,mathutils,os
a=sys.argv[sys.argv.index('--')+1:]; name=a[0]; H=float(a[1]); rb=float(a[2]); rl=float(a[3]); ld=float(a[4]) if len(a)>4 else 1.0
OUT='/workspace/w11-work/trees_ph/out'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f'/workspace/w11-work/trees_ph/{name}/{name}.gltf')
objs=[o for o in bpy.data.objects if o.type=='MESH']
mn=mathutils.Vector((1e9,)*3);mx=-mn
for o in objs:
    for c in o.bound_box:
        v=o.matrix_world@mathutils.Vector(c);mn=mathutils.Vector(map(min,mn,v));mx=mathutils.Vector(map(max,mx,v))
s=H/(mx.z-mn.z); ctr=(mn+mx)/2
root=bpy.data.objects.new('root',None);bpy.context.scene.collection.objects.link(root)
for o in objs:
    if o.parent is None: o.parent=root
root.location=(-ctr.x*s,-ctr.y*s,-mn.z*s);root.scale=(s,s,s)
bpy.context.view_layer.update()
# séparation par matériau (tronc / branches / feuilles traités à part)
for o in list(objs):
    bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
    if len(o.data.materials)>1: bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.separate(type='MATERIAL');bpy.ops.object.mode_set(mode='OBJECT')
objs=[o for o in bpy.data.objects if o.type=='MESH']
# décimation par matériau (feuilles : ratio plus fort, les cartes restent des quads alpha)
tris0=tris1=0
for o in objs:
    me=o.data;me.calc_loop_triangles();tris0+=len(me.loop_triangles)
    leaf=all(m and ('leaves' in m.name or 'twig' in m.name or ('branches' in m.name and 'fir' in name)) for m in me.materials if m) and len(me.materials)>0
    if not leaf:
        mod=o.modifiers.new('dec','DECIMATE');mod.ratio=rb;mod.use_collapse_triangulate=True; continue
    # feuilles : éclaircissage par îlots (on garde une feuille sur N, agrandie de √N) — la décimation classique fond les feuilles en boules
    import bmesh,random
    random.seed(7);bm=bmesh.new();bm.from_mesh(me);bm.verts.ensure_lookup_table()
    seen=set();isl=[]
    for f0 in bm.faces:
        if f0.index in seen: continue
        st=[f0];comp=[];seen.add(f0.index)
        while st:
            f1=st.pop();comp.append(f1)
            for e in f1.edges:
                for f2 in e.link_faces:
                    if f2.index not in seen: seen.add(f2.index);st.append(f2)
        isl.append(comp)
    kill=[];grow=1/math.sqrt(rl)
    for comp in isl:
        if random.random()>rl: kill+=comp; continue
        vs={v for f1 in comp for v in f1.verts};c=sum((v.co for v in vs),mathutils.Vector())/len(vs)
        g=grow*random.uniform(0.85,1.15)
        for v in vs: v.co=c+(v.co-c)*g
    bmesh.ops.delete(bm,geom=list(set(kill)),context='FACES');bm.to_mesh(me);bm.free()
    print('LEAVES',o.name,'islands',len(isl))
    if ld<1: mod=o.modifiers.new('dec','DECIMATE');mod.ratio=ld;mod.use_collapse_triangulate=True
dg=bpy.context.evaluated_depsgraph_get()
for o in objs:
    e=o.evaluated_get(dg);m=e.to_mesh();m.calc_loop_triangles();tris1+=len(m.loop_triangles);e.to_mesh_clear()
bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}_lod0.glb',export_format='GLB',export_apply=True,export_image_format='JPEG',export_jpeg_quality=85,export_texcoords=True,export_normals=True)
print('LOD0',name,'tris',tris0,'->',tris1)
# imposteur : 8 vues autour (caméra orthographique), fond transparent
sc=bpy.context.scene;sc.render.engine='CYCLES';sc.cycles.samples=32;sc.cycles.device='CPU';sc.render.film_transparent=True
R=512;sc.render.resolution_x=R;sc.render.resolution_y=R
w=bpy.data.worlds.new('w');sc.world=w;w.use_nodes=True;bg=w.node_tree.nodes['Background'];bg.inputs[0].default_value=(0.75,0.82,0.95,1);bg.inputs[1].default_value=1.0
sun=bpy.data.objects.new('sun',bpy.data.lights.new('sun','SUN'));sun.data.energy=3.0;sun.rotation_euler=(math.radians(35),0,math.radians(20));sc.collection.objects.link(sun)
cam=bpy.data.objects.new('cam',bpy.data.cameras.new('cam'));sc.collection.objects.link(cam);sc.camera=cam
cam.data.type='ORTHO';W=max((mx.x-mn.x),(mx.y-mn.y))*s;cam.data.ortho_scale=max(H,W)*1.04
for i in range(8):
    ang=i*math.pi/4;d=60
    cam.location=(math.cos(ang)*d,math.sin(ang)*d,H/2);cam.rotation_euler=(mathutils.Vector((0,0,H/2))-cam.location).to_track_quat('-Z','Y').to_euler()
    sun.rotation_euler=(math.radians(40),0,ang+math.radians(35))   # lumière fixe relative à la vue : l'éclairage réel est fait en jeu
    sc.render.filepath=f'{OUT}/{name}_imp{i}.png';bpy.ops.render.render(write_still=True)
print('IMP',name,'ortho',round(cam.data.ortho_scale,2))
