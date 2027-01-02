// W11_ASSETS=/path/to/site node tools/lighting/field.mjs
// One byte per static vertex. Keep the matching primitive and index counts,
// so a changed GLB falls back without attaching a different car's bake.
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {Matrix3,Vector3} from 'three'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fieldTeams} from '../../src/render/fieldOcclusion.ts'

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(parser=>{parser.assignTexture=async()=>null;return {name:'geometry-only'}})
const dir=mkdtempSync(join(tmpdir(),'w11-field-'))
const bin=join(dir,'trace'), path=process.env.W11_ASSETS||'public'
const records=[], chunks=[]
let count=0
async function trace(team,index,lod){
  const filename=team+(lod?'_lod1.glb':'_hi.glb')
  const {scene,parser}=await loader.parseAsync(Uint8Array.from(readFileSync(join(path,'cars',filename))).buffer,'')
  scene.updateMatrixWorld(true)
  const vertices=[],indices=[],v=new Vector3(),normal=new Matrix3(),seen=new Set()
  scene.traverse(o=>{
    if(!o.isMesh || o.material.transparent || o.material.alphaTest>0 || !o.geometry.index || o.isSkinnedMesh)return
    for(let n=o;n;n=n.parent)if(/^(W_|DRS_|dmg_|rear_light)|_spin|helmet|steer/i.test(n.name))return
    const a=parser.associations.get(o)
    const {position:p,normal:n}=o.geometry.attributes
    if(!p||!n||a?.meshes===undefined||a.primitives===undefined)return
    const start=vertices.length/6, key=a.meshes+'_'+a.primitives
    if(!seen.has(key)){
      seen.add(key)
      records.push(index,lod,a.meshes,a.primitives,p.count,o.geometry.index.count,count+start)
    }
    normal.getNormalMatrix(o.matrixWorld)
    for(let i=0;i<p.count;i++){
      v.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).toArray(vertices,vertices.length)
      v.fromBufferAttribute(n,i).applyMatrix3(normal).normalize().toArray(vertices,vertices.length)
    }
    for(const i of o.geometry.index.array)indices.push(start+i)
  })
  const num=vertices.length/6
  if(!num)throw Error(filename)
  const input=Buffer.concat([new Uint32Array([num,indices.length]),new Float32Array(vertices),new Uint32Array(indices)].map(a=>Buffer.from(a.buffer)))
  const out=execFileSync(bin,{input,maxBuffer:num*16+1024})
  const src=new Float32Array(out.buffer,out.byteOffset,num*4)
  const data=Buffer.alloc(num)
  for(let i=0;i<num;i++) data[i]=Math.round(255*Math.max(0,Math.min(1,1-src[4*i+3])))
  console.log(filename,num,seen.size)
  count+=num
  chunks.push(data)
}
try{
  execFileSync('c++',['-O3','-fopenmp','-std=c++17','tools/lighting/body.cpp','-o',bin,process.env.EMBREE_LIB||'-lembree4'])
  for(const [index,team] of fieldTeams.entries()){
    if(team!=='mercedes') await trace(team,index,0)
    await trace(team,index,1)
  }
  const header=new Uint32Array([0x39314c46,records.length/7,count,...records])
  writeFileSync('public/lighting/field.bin',Buffer.concat([Buffer.from(header.buffer),...chunks]))
  console.log(count,'vertices',records.length/7,'bindings')
}finally{rmSync(dir,{recursive:true,force:true})}
