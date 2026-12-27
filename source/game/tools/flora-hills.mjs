// Run after flora-bake. Move crowded back-row specimens to exposed shoulders
// using the full-resolution mesh. Original 66 layout stays available for A/B.
import * as T from 'three'
import {existsSync,readFileSync as read,writeFileSync as write} from 'node:fs'
import {join} from 'node:path'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {CIRCUITS} from '../src/core/circuit.ts'
import {TrackSurface,newSample} from '../src/track/surface.ts'
import {random,breadth} from '../src/render/flora/botany.ts'

globalThis.ProgressEvent??=class{}
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(parser=>{parser.assignTexture=async()=>null;return {name:'geometry-only'}})
const json=p=>JSON.parse(read(p))
const root=process.env.W11_ASSETS||'public'
for(const id of ['spa','redbull']){
  const c=CIRCUITS[id],dir=join(root,c.sceneDir),tr=join(root,c.trackDir)
  const track=new TrackSurface(json(join(tr,'surface.json')),new Uint16Array(Uint8Array.from(read(join(tr,'surface.bin'))).buffer))
  const spa=id==='spa',rng=random(spa?718235:83001)
  const boxes=spa?[
    // station interval, left offsets, count, typical height
    [383,672,39,81,168,16],[426,639,23,48,120,7],
    [410,627,21,34,55,4],[690,731,66,103,30,18],
  ]:[
    [269,420,58,112,48,17],[305,410,40,78,32,10],
    [787,1049,62,107,59,15],[885,952,-99,-54,28,12],
    [1112,1197,-115,-70,24,17],[1280,1460,49,121,45,20],
    [1320,1505,-106,-61,34,14],[2340,2695,-131,-81,48,18],
  ]
  const output='public/assets/flora66/'+id
  const bytes=read(output+'.bin'),offset=bytes.indexOf(10)+1
  const trees=[],sample=newSample()
  for(let i=offset;i<bytes.length;i+=12){
    const x=bytes.readInt16LE(i)/10,z=bytes.readInt16LE(i+4)/10
    const w=bytes.readUInt16LE(i+8)/100
    trees.push({x,z,w,i,d:Math.abs(track.sample(x,z,-1,sample).d)})
  }
  // Score overlaps in the forest interior. Keep isolated trees and all
  // near-track specimens. A tree cannot be both donor and surviving neighbour.
  const key=(x,z)=>Math.floor(x/16)*65536+Math.floor(z/16)
  const bins=new Map(),donors=[]
  function insert(a){
    const k=key(a.x,a.z)
    if(!bins.has(k))bins.set(k,[])
    bins.get(k).push(a)
  }
  function spacing(a){
    const k=key(a.x,a.z)
    let ratio=Infinity
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const group=bins.get(k+65536*i+j)
      if(group)for(const b of group)ratio=Math.min(ratio,Math.hypot(a.x-b.x,a.z-b.z)/(a.w+b.w))
    }
    return ratio
  }
  for(const t of trees.sort((a,b)=>a.d-b.d)){
    const overlap=spacing(t)
    if(t.d>65&&overlap<.43)donors.push({...t,overlap})
    else insert(t)
  }
  donors.sort((a,b)=>a.overlap-b.overlap)
  for(const d of donors)insert(d)

  // Index only the 8 m cells used by candidate roots. Vertical intersections
  // must hit bare ground first, never roofs, service roads or spectator tiers.
  const candidates=[],cells=new Map()
  for(const [s0,s1,a,b,n,height] of boxes){
    const group=[]
    candidates.push({group,n})
    for(let i=0;i<20*n;i++){
      const s=s0+rng()*(s1-s0),d=a+rng()*(b-a)
      const p=track.centre(s)
      const x=Math.round(10*(p.x+p.tz*d))*.1,z=Math.round(10*(p.z-p.tx*d))*.1
      const sm=track.sample(x,z,-1,sample)
      if(Math.abs(sm.d)<(spa?21:36)||Math.abs(sm.d)<Math.abs(d)*.75)continue
      const mix=Math.sin(.109*x+.035*z)+Math.sin(-.043*x+.17*z)
      const kind=height<8?(rng()>.7?0:1):(rng()+.13*mix<(spa?.72:.78)?0:1)
      const h=Math.max(spa?3:4,height*(.62+rng()*.59+.10*mix))
      const w=Math.min(spa?16:15,h*breadth[kind]*(.76+.31*rng()))
      const t={x,z,w,h,kind,y:-Infinity,base:p.y,allowed:false}
      group.push(t)
      const k=Math.floor(x/8)*65536+Math.floor(z/8)
      if(!cells.has(k))cells.set(k,[])
      cells.get(k).push(t)
    }
  }
  const v=[new T.Vector3(),new T.Vector3(),new T.Vector3()]
  for(const tile of json(join(dir,'tiles.json')).tiles){
    const orig=join(dir,tile.file),lm=orig.replace('.gltf','_lm.gltf'),j=json(existsSync(lm)?lm:orig)
    for(const b of j.buffers)if(b.uri)b.uri='data:application/octet-stream;base64,'+read(join(dir,b.uri)).toString('base64')
    const {scene}=await loader.parseAsync(JSON.stringify(j),'')
    scene.updateMatrixWorld(true)
    scene.traverse(m=>{
      if(!m.isMesh)return
      const mt=m.material,name=mt.name
      if(mt.transparent||/sky|cloud|shadow/i.test(name))return
      const allowed=spa?name==='construction_dirt.001':name==='Acuredbullring1051Mtl.003_39'
      const {position:p}=m.geometry.attributes,idx=m.geometry.index
      for(let k=0;k<(idx?.count??p.count);k+=3){
        for(let l=0;l<3;l++)v[l].fromBufferAttribute(p,idx?idx.getX(k+l):k+l).applyMatrix4(m.matrixWorld)
        const [a,b,c]=v,dx=b.x-a.x,dz=b.z-a.z,ex=c.x-a.x,ez=c.z-a.z
        const det=dx*ez-ex*dz
        if(Math.abs(det)<.001)continue
        const x1=Math.floor(Math.max(a.x,b.x,c.x)/8),z1=Math.floor(Math.max(a.z,b.z,c.z)/8)
        for(let ix=Math.floor(Math.min(a.x,b.x,c.x)/8);ix<=x1;ix++){
          for(let iz=Math.floor(Math.min(a.z,b.z,c.z)/8);iz<=z1;iz++){
            const row=cells.get(ix*65536+iz)
            if(!row)continue
            for(const t of row){
              const u=((t.x-a.x)*ez-(t.z-a.z)*ex)/det,f=(dx*(t.z-a.z)-dz*(t.x-a.x))/det
              if(u<0||f<0||f+u>1)continue
              const y=a.y+u*(b.y-a.y)+f*(c.y-a.y)
              if(y>t.y){
                t.y=y
                const slope=Math.hypot((b.y-a.y)*ez-(c.y-a.y)*dz,(c.y-a.y)*dx-(b.y-a.y)*ex)/Math.abs(det)
                t.allowed=allowed&&slope<.76&&Math.abs(t.y-t.base)<42
              }
            }
          }
        }
      }
    })
  }
  let moved=0
  for(const {group,n} of candidates){
    let count=0
    for(const t of group){
      if(moved>=donors.length||count>=n)break
      if(!t.allowed||spacing(t)<.39)continue
      const i=donors[moved++].i
      insert(t);count++
      bytes.writeInt16LE(Math.round(t.x*10),i)
      bytes.writeInt16LE(Math.round((t.y-.08)*40),i+2)
      bytes.writeInt16LE(Math.round(t.z*10),i+4)
      bytes.writeUInt16LE(Math.round(t.h*100),i+6)
      bytes.writeUInt16LE(Math.max(spa?170:200,Math.round(t.w*100)),i+8)
      bytes[i+10]=2*t.kind+Math.floor(2*rng())
    }
    console.log(id,count,'/',n)
  }
  if(!moved)throw Error('No safe hillside roots')
  console.log(id,'trees',trees.length,'moved',moved,'from',donors.length)
  write(output+'72.bin',bytes)
}
