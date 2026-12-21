import * as T from 'three'
import {readFileSync as read,mkdirSync,existsSync,writeFileSync as write} from 'node:fs'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import {CIRCUITS} from '../src/core/circuit.ts'
import {TrackSurface,newSample} from '../src/track/surface.ts'
// Verified stepped grandstand materials. Exclude platforms and adjacent roofs.
const materials={
 barcelona:/^MOTOROLA_97$/,montreal:/^EnvironmentMat$/,shanghai:/_(87|93)$/,
 sepang:/_(3|17|24)$/,marina:/_(8|87)$/,yas:/_(7|61)$/
}
const J=p=>JSON.parse(read(p))
globalThis.ProgressEvent??=class{}
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(parser=>{parser.assignTexture=async()=>null;return {name:'geometry-only'}})
for(const id of Object.keys(materials)){
 if(process.argv.length>2&&!process.argv.slice(2).includes(id))continue
 const c=CIRCUITS[id],root=(process.env.W11_ASSETS??'public')+'/',dir=root+c.sceneDir,tr=root+c.trackDir
 const s=new TrackSurface(J(tr+'surface.json'),new Uint16Array(read(tr+'surface.bin').buffer)),sm=newSample()
 const grid=new Map(),rows=[]
 for(let i=0;i<s.N;i+=5){let k=Math.floor(s.cx[i]/30)*10000+Math.floor(s.cz[i]/30);for(let u=-2;u<=2;u++)for(let v=-2;v<=2;v++){let g=k+u*10000+v;let a=grid.get(g);if(!a)grid.set(g,a=[]);a.push(i)}}
 function loc(x,z){
 let a=grid.get(Math.floor(x/30)*10000+Math.floor(z/30));if(!a)return null
 let k=-1,b=90**2;for(let i of a){let d=(s.cx[i]-x)**2+(s.cz[i]-z)**2;if(d<b){k=i;b=d}}
 if(k<0)return null
 return s.sample(x,z,k,sm)
 }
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
 const name=m.material.name; if(!materials[id].test(name))return
 for(let i=0;i<(g.index?.count??pos.count);i+=3){
 get(A,i);get(B,i+1);get(C,i+2)
 const lo=Math.min(A.y,B.y,C.y),hi=Math.max(A.y,B.y,C.y),h=hi-lo

if(h>.05)continue
// Horizontal treads. Diagonal of the triangle pair is the row centre.
const edges=[[A,B],[B,C],[C,A]].sort(([a,b],[c,d])=>a.distanceToSquared(b)-c.distanceToSquared(d))
const [[p,q],[u,v],[f,l]]=edges,depth=p.distanceTo(q),length=u.distanceTo(v)
if(depth<(id==="barcelona"?.165:.42)||depth>1.55||length<(id==="barcelona"?1.6:2.8)||length>65)continue
let tx=(v.x-u.x)/length,tz=(v.z-u.z)/length
if(Math.abs((p.x-q.x)*tx+(p.z-q.z)*tz)>.18*depth)continue
const X=(f.x+l.x)/2,Z=(f.z+l.z)/2,r=loc(X,Z)
if(!r||Math.abs(r.d)<12||hi<s.cy[r.i]-.5)continue
const dot=(s.cx[r.i]-X)*tz-(s.cz[r.i]-Z)*tx
if(Math.abs(dot)<.34*Math.abs(r.d))continue
if(dot<0){tx=-tx;tz=-tz}
rows.push({x:X,y:hi,z:Z,tx,tz,length,name})
}
})
}
// Require adjacent rows, descending towards the circuit. Reject stairs,
// flat decks and roof panels. Deduplicate the two triangles of each row.
const accepted=[],seen=new Set(),counts={}
for(const r of rows){
const {x,y,z,tx,tz,length,name}=r
const key=[x,y,z].map(v=>Math.round(v*10)).join(',')
if(seen.has(key))continue
seen.add(key)
let front=false,back=false
for(const o of rows){
 const dy=o.y-y
 if(Math.abs(dy)<.135||Math.abs(dy)>.72||o.name!==name||o.tx*tx+o.tz*tz<.97)continue
 const dx=o.x-x,dz=o.z-z,dist=dx*tz-dz*tx
 if(Math.abs(dist)<.48||Math.abs(dist)>1.65||dist*dy>=0||Math.abs(dx*tx+dz*tz)>length*.23||Math.abs(length-o.length)>length*.28)continue
 if(dy>0)back=true;else front=true
 if(front&&back)break
}
if(id==="barcelona"?!front&&!back:!front||!back)continue
counts[name]=(counts[name]||0)+1
accepted.push([x,y,z,tx,tz,length].map((v,j)=>Math.round(v*(j===3||j===4?10000:100))))
}
console.log(id,rows.length,accepted.length,counts)
if(accepted.length){
 const dest='public/'+c.trackDir
 mkdirSync(dest,{recursive:true})
 write(dest+'stands65.json',JSON.stringify(accepted))
}
}
