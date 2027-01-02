// node tools/bake_grid.mjs /path/to/complete/public [team ...]
// Preserve W11's actual material matches, LOD transforms, UV repairs, paint
// seams, tyre orientation and baked occlusion, without shipping the HD donor.
import { readFileSync, mkdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { NodeIO, Document } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions'
import { copyToDocument, prune, unpartition } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import { read, write } from 'ktx-parse'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Texture } from 'three'
import { mirrorLeftTyres, transferUVs } from '../src/render/fieldUV.ts'
import { repairWheelNormals, projectSidewalls } from '../src/render/wheelSurface.ts'
import { bindFieldOcclusion, fieldTeams } from '../src/render/fieldOcclusion.ts'
import { rejectBrokenParts } from '../src/render/fieldLod.ts'
import { restorePaintDetail } from '../src/render/paintDetail.ts'
import { bindLivery, matRole } from '../src/render/livery.ts'
import { collectWheels } from '../src/render/wheelRig.ts'
const base = resolve(process.argv[2] || 'public'), out = resolve('public/cars/grid78')
mkdirSync(out,{recursive:true})
const bytes = path => new Uint8Array(readFileSync(resolve(base,path))).buffer
const field = bytes('lighting/field.bin'), paint = bytes('lighting/paint.bin')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder
})
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader({})
loader.register(parser=>{
  parser.loadTextureImage=async()=>new Texture()
  return {name:'offline-skip-pixels'}
})
async function bake(id){
  const paths = [id==='mercedes'?'assets/w11_lh2020_high_ktx2.glb':'cars/'+id+'_hi.glb',
    'cars/'+id+'_lod1.glb','cars/'+id+'_lod2.glb']
  const glbs=await Promise.all(paths.map(p=>loader.parseAsync(bytes(p),'')))
  const [hi,mid,far]=glbs.map(g=>g.scene)
  const materials=new Map()
  for(const [k,g] of glbs.entries()){
    repairWheelNormals(g.scene)
    mirrorLeftTyres(g.scene)
    if(k)rejectBrokenParts(g.scene)
    g.scene.traverse(o=>{
      if(!o.isMesh)return
      const idx=g.parser.associations.get(o.material)?.materials
      if(idx!=null)materials.set(o.material,[k,idx])
    })
  }
  if(id!=='mercedes')bindFieldOcclusion(glbs[0],id,0,field)
  bindFieldOcclusion(glbs[1],id,1,field)
  const seam=restorePaintDetail(hi,mid,id,paint)
  transferUVs(hi,[mid,far])
  projectSidewalls(mid)
  const mats=new Set()
  hi.traverse(o=>{if(o.isMesh)mats.add(o.material)})
  for(const root of [mid,far])assert(bindLivery(root,[...mats],new Set()).hit>0)
  const doc=new Document(), buffer=doc.createBuffer()
  const scene=doc.createScene(id)
  doc.getRoot().setDefaultScene(scene)
  const used=new Set()
  for(const root of [mid,far])root.traverse(o=>{if(o.isMesh)used.add(o.material)})
  const copied=new Map()
  for(let k=0;k<3;k++){
    const source=await io.read(resolve(base,paths[k]))
    // copyToDocument moves material properties, but the destination still
    // needs writers for the texture and clearcoat/specular extensions.
    for(const ext of source.getRoot().listExtensionsUsed()){
      if(ext.extensionName==='EXT_meshopt_compression')continue
      doc.createExtension(ext.constructor).setRequired(ext.isRequired())
    }
    const entries=[...used].filter(m=>materials.get(m)?.[0]===k)
    const keys=entries.map(m=>source.getRoot().listMaterials()[materials.get(m)[1]])
    const mapping=copyToDocument(doc,source,[...new Set(keys)])
    entries.forEach((m,i)=>copied.set(m,mapping.get(keys[i])))
  }
  const limits=new Map()
  for(const m of copied.values()){
    const color=m.getBaseColorTexture()
    if(color)limits.set(color,Math.max(limits.get(color)||0,matRole(m.getName())==='paint'?1024:512))
  }
  for(const t of doc.getRoot().listTextures()){
    if(t.getMimeType()!=='image/ktx2')continue
    const cap=limits.get(t)||256,ktx=read(t.getImage())
    if(ktx.supercompressionScheme!==2)continue
    while(Math.max(ktx.pixelWidth,ktx.pixelHeight)>cap && ktx.levels.length>1){
      ktx.levels.shift(); ktx.levelCount--
      ktx.pixelWidth=Math.max(1,ktx.pixelWidth>>1)
      ktx.pixelHeight=Math.max(1,ktx.pixelHeight>>1)
    }
    t.setImage(write(ktx))
  }
  const acc=(type,array,norm=false)=>doc.createAccessor().setBuffer(buffer).setType(type).setArray(array).setNormalized(norm)
  function add(o,parent){
    const node=doc.createNode(o.userData.name||o.name)
    node.setTranslation(o.position.toArray()).setRotation(o.quaternion.toArray()).setScale(o.scale.toArray())
    parent.addChild(node)
    if(o.isMesh && o.visible){
      const g=o.geometry, mat=copied.get(o.material)
      assert(mat,id+': '+o.material.name)
      const p=doc.createPrimitive().setMaterial(mat)
      for(const [key,sem] of Object.entries({position:'POSITION',normal:'NORMAL',uv:'TEXCOORD_0',cavity59:'_CAVITY59',tangent:'TANGENT',color:'COLOR_0'})){
        const attr=g.attributes[key]
        if(!attr)continue
        const n=attr.itemSize,unit=key==='cavity59',snorm=key==='normal'||key==='tangent'
        const data=new (unit?Uint8Array:snorm?Int8Array:Float32Array)(attr.count*n)
        for(let i=0;i<attr.count;i++)for(let j=0;j<n;j++){
          const v=attr.getComponent(i,j)
          data[i*n+j]=unit?Math.round(v*255):snorm?Math.round(Math.max(-1,Math.min(1,v))*127):v
        }
        p.setAttribute(sem,acc(n===1?'SCALAR':'VEC'+n,data,unit||snorm))
      }
      if(g.index)p.setIndices(acc('SCALAR',g.index.array.slice()))
      node.setMesh(doc.createMesh().addPrimitive(p))
    }
    for(const c of o.children)add(c,node)
    return node
  }
  add(mid,scene).setName('GridNear')
  add(far,scene).setName('GridFar')
  const seat=id==='mercedes'?[0,0,0]:JSON.parse(readFileSync(resolve(base,'cars/'+id+'.json'))).seat_gltf
  scene.setExtras({id,seat})
  doc.createExtension(KHRMeshQuantization).setRequired(true)
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:'QUANTIZE'})
  await doc.transform(prune({keepAttributes:true,keepLeaves:true}),unpartition())
  const path=out+'/'+id+'.glb'
  await io.write(path,doc)
  const raw=readFileSync(path)
  const json=JSON.parse(raw.subarray(20,20+raw.readUInt32LE(12)))
  assert(json.extensionsRequired.includes('KHR_texture_basisu'))
  assert(json.textures.some(t=>t.extensions?.KHR_texture_basisu))
  const baked=await loader.parseAsync(bytes(path),'')
  assert.equal(baked.scene.userData.id,id)
  const near=baked.scene.getObjectByName('GridNear')
  assert.equal(collectWheels(near).length,4)
  assert(baked.scene.getObjectByName('GridFar'))
  let uv=0,occ=0
  near.traverse(o=>{if(o.geometry?.attributes.uv)uv++;if(o.geometry?.attributes._cavity59)occ++})
  assert(uv>0)
  console.log(id,statSync(path).size,{uv,occ,seam})
}
for(const id of process.argv.length>3?process.argv.slice(3):fieldTeams)await bake(id)
