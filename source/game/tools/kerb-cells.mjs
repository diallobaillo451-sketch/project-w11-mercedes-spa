import * as T from 'three'
import {readFileSync as read,existsSync,writeFileSync as write} from 'node:fs'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import {CIRCUITS} from '../src/core/circuit.ts'
import {TrackSurface,newSample} from '../src/track/surface.ts'
// Offline rasterization of the original Austrian kerb meshes onto the
// physical lattice. Record only newly verified cells, never a bounding box.
const J=p=>JSON.parse(read(p))
globalThis.ProgressEvent??=class{}
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(parser=>{parser.assignTexture=async()=>null;return {name:'geometry-only'}})
for(const id of ['redbull']){
 const c=CIRCUITS[id],root=(process.env.W11_ASSETS??'public')+'/',dir=root+c.sceneDir,tr=root+c.trackDir
 const s=new TrackSurface(J(tr+'surface.json'),new Uint16Array(read(tr+'surface.bin').buffer)),sm=newSample()
 const corrected=new Set()
 for(let tile of J(dir+'tiles.json').tiles){
 const file=existsSync(dir+tile.file)?tile.file:tile.file.replace('.gltf','_lm.gltf'),j=J(dir+file)
 for(const b of j.buffers)if(b.uri)b.uri='data:application/octet-stream;base64,'+read(dir+b.uri).toString('base64')
 const {scene}=await loader.parseAsync(JSON.stringify(j),'')
 scene.updateMatrixWorld(true)
 const A=new T.Vector3(),B=A.clone(),C=A.clone()
 scene.traverse(m=>{
 if(!m.isMesh)return
 const g=m.geometry, pos=g.attributes.position
 const get=(v,i)=>v.fromBufferAttribute(pos,g.index?g.index.getX(i):i).applyMatrix4(m.matrixWorld)
 if(m.material.userData.w11_class!=='kerb')return
 let hint=-1
 for(let i=0;i<(g.index?.count??pos.count);i+=3){
 get(A,i);get(B,i+1);get(C,i+2)
 const ax=B.x-A.x,az=B.z-A.z,bx=C.x-A.x,bz=C.z-A.z,det=ax*bz-az*bx
 if(Math.abs(det)<.00001)continue
 if(hint<0||Math.hypot(s.cx[hint]-A.x,s.cz[hint]-A.z)>18)hint=-1
 const r=s.sample(A.x,A.z,hint,sm)
 hint=r.i
 const rad=Math.ceil(Math.max(A.distanceTo(B),A.distanceTo(C))*1.6)+2
 for(let row=hint-rad;row<=hint+rad;row++){
  const n=(row+s.N)%s.N
  for(let lateral=-rad*4;lateral<=rad*4;lateral++){
   const j=Math.round((r.d-s.D0)/s.DS)+lateral
   if(j<0||j>=s.ND)continue
   const d=s.D0+j*s.DS,k=n*s.ND+j
   if(s.T[k]===2||s.T[k]===7||Math.abs(d)>14)continue
   const dx=s.cx[n]-s.tz[n]*d-A.x,dz=s.cz[n]+s.tx[n]*d-A.z
   const u=(dx*bz-dz*bx)/det,v=(dz*ax-dx*az)/det
   if(u<0||v<0||u+v>1)continue
   const y=A.y+u*(B.y-A.y)+v*(C.y-A.y)
   if(Math.abs(y-s.cy[n]-s.H[k])<.13)corrected.add(k)
  }
 }
 }
 })
 }
 console.log(id,corrected.size)
 write('src/track/redbullKerbs.json',JSON.stringify([...corrected].sort((a,b)=>a-b)))
}
