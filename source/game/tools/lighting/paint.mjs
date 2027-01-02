import fs from 'node:fs'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {MeshoptSimplifier as simplify, MeshoptEncoder} from 'meshoptimizer'
import {fieldTeams} from '../../src/render/fieldOcclusion.ts'
import {paintedBody} from '../../src/render/paintDetail.ts'
import {join} from 'node:path'
const assets=process.env.W11_ASSETS||'public'
const header=new Uint32Array(1+fieldTeams.length*6)
header[0]=0x39544e50
const chunks=[Buffer.from(header.buffer)]
let offset=header.byteLength
const l=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
l.register(parser => { parser.assignTexture = async () => null; return { name:'geometry-only'} })
await Promise.all([simplify.ready,MeshoptEncoder.ready])
for(const team of fieldTeams.slice(1)){
 const [hi,mid]=await Promise.all(['hi','lod1'].map(async suffix=>{
  const g=await l.parseAsync(Uint8Array.from(fs.readFileSync(join(assets,'cars',team+'_'+suffix+'.glb'))).buffer,'')
  return paintedBody(g.scene)
 }))
 if(!hi||!mid||!hi.matrixWorld.equals(mid.matrixWorld))throw Error(team)
 const g=hi.geometry,{position:p,normal:n,uv:t}=g.attributes
 const attrs=new Float32Array(p.count*5),pos=new Float32Array(p.count*3)
 for(let i=0;i<p.count;i++){
  attrs.set([n.getX(i),n.getY(i),n.getZ(i),t.getX(i),t.getY(i)],5*i)
  pos.set([p.getX(i),p.getY(i),p.getZ(i)],3*i)
 }
 const [idx,err]=simplify.simplifyWithAttributes(new Uint32Array(g.index.array),pos,3,attrs,5,[.018,.018,.018,.45,.45],null,mid.geometry.index.count,.05,['Permissive'])
 if(new Set(idx).size>mid.geometry.attributes.position.count || idx.length>mid.geometry.index.count || p.count>65535)throw Error(team)
 const block=MeshoptEncoder.encodeIndexBuffer(new Uint8Array(Uint16Array.from(idx).buffer),idx.length,2)
 header.set([p.count,g.index.count,mid.geometry.index.count,idx.length,offset,block.byteLength],1+fieldTeams.indexOf(team)*6)
 chunks.push(block)
 offset+=block.byteLength
 console.log(team,new Set(idx).size,idx.length/3,err.toFixed(5))
}
fs.writeFileSync('public/lighting/paint.bin',Buffer.concat(chunks))
