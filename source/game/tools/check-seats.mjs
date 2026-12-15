import {readFileSync as read,existsSync} from 'node:fs'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import {CIRCUITS} from '../src/core/circuit.ts'
import {mkdirSync} from 'node:fs'
const output = process.argv[2] ?? '/tmp/stands'
mkdirSync(output,{recursive:true})
globalThis.ProgressEvent ??= class {}
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(parser=>{parser.assignTexture=async()=>null;return {name:'geometry-only'}})
const json=p=>JSON.parse(read(p,'utf8'))
for(const c of Object.values(CIRCUITS)){
  const dir=(process.env.W11_ASSETS??'public')+"/"+c.sceneDir,tr=(process.env.W11_ASSETS??'public')+"/"+c.trackDir
 const data=read(tr+'crowd.bin'), a=new Float32Array(data.buffer,data.byteOffset+4,data.readUInt32LE()*4)
 const n=a.length/4, cells=new Map(),lookup=(x,z)=>Math.floor(x/4)*100000+Math.floor(z/4)
 const hit=Array(n).fill('none'),dy=new Float32Array(n).fill(10)
 for(let i=0;i<n;i++){const key=lookup(a[4*i],a[4*i+2]);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i)}
 const tiles=json(dir+'tiles.json').tiles
 for(const tile of tiles) {
  const file=existsSync(dir+tile.file)?tile.file:tile.file.replace('.gltf','_lm.gltf')
  const j=json(dir+file)
  for(const b of j.buffers)if(b.uri)b.uri='data:application/octet-stream;base64,'+read(dir+b.uri).toString('base64')
  const {scene}=await loader.parseAsync(JSON.stringify(j),'')
 scene.updateMatrixWorld(true)
 const A=new T.Vector3(),B=A.clone(),C=A.clone()
 scene.traverse(m=>{
 if(!m.isMesh)return
 const g=m.geometry, pos=g.attributes.position
 const get=(v,i)=>v.fromBufferAttribute(pos,g.index?g.index.getX(i):i).applyMatrix4(m.matrixWorld)
 const name=(m.name+'|'+m.material.name)
 for(let i=0;i<(g.index?.count??pos.count);i+=3){
 get(A,i);get(B,i+1);get(C,i+2)
 const bx=B.x-A.x,bz=B.z-A.z,cx=C.x-A.x,cz=C.z-A.z,det=bx*cz-bz*cx
 if(Math.abs(det)<.001)continue
 const z1=Math.floor(Math.max(A.z,B.z,C.z)/4),x1=Math.floor(Math.max(A.x,B.x,C.x)/4)
 for(let x=Math.floor(Math.min(A.x,B.x,C.x)/4);x<=x1;x++)for(let z=Math.floor(Math.min(A.z,B.z,C.z)/4);z<=z1;z++){
 const ids=cells.get(x*100000+z);if(!ids)continue
 for(const j of ids){
 const dx=a[j*4]-A.x,dz=a[j*4+2]-A.z,u=(dx*cz-dz*cx)/det,v=(dz*bx-dx*bz)/det
 if(u<0||v<0||u+v>1)continue
 const diff=A.y+(B.y-A.y)*u+(C.y-A.y)*v-a[j*4+1]
 if(Math.abs(diff)<Math.abs(dy[j])){dy[j]=diff;hit[j]=name}
 }
 }
 }
 })
 }
 const counts={}
 for(const [i,h] of hit.entries()){const key=h+' '+dy[i].toFixed(1);counts[key]=(counts[key]??0)+1}
 console.log(c.id,n,Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k,v])=>v+' '+k).join(';'))
 writeFileSync(output+'/'+c.id+'.json',JSON.stringify({hit,dy:[...dy],tr}))
}
import * as T from 'three'
import {writeFileSync} from 'node:fs'
