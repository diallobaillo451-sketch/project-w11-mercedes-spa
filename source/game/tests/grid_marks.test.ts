import {readFileSync as read} from 'node:fs'
import {CIRCUITS,CIRCUIT_GP_CODE} from '../src/core/circuit.ts'
import {TrackSurface,newSample} from '../src/track/surface.ts'
import {gridSlot} from '../src/race/grid.ts'
import assert from 'node:assert/strict'
for (const c of Object.values(CIRCUITS)) {
 const dir=(process.env.W11_ASSETS??'public')+'/'+c.trackDir
 const t=new TrackSurface(JSON.parse(read(dir+'surface.json','utf8')),new Uint16Array(Uint8Array.from(read(dir+'surface.bin')).buffer))
 const gp=CIRCUIT_GP_CODE[c.id]
 let prev=Infinity, last=null,min=100
 for(let k=0;k<20;k++){
  const {s,d}=gridSlot(gp,k), p=t.centre(t.length+s)
  assert.ok(prev-s>5.7,gp+' '+k)
  prev=s
  const x=p.x-p.tz*d, z=p.z+p.tx*d
  if(last)min=Math.min(min,Math.hypot(x-last.x,z-last.z))
  last={x,z}
  for(const [off,l] of [[0,0],[.796,1.9],[-.796,1.9],[.776,-1.74],[-.776,-1.74]]){
   const sample=t.sample(x-p.tz*off+l*p.tx,z+p.tx*off+l*p.tz,p.i,newSample())
   assert.ok([1,3].includes(sample.type), [gp,k+1,off,sample.type].join(" "))
  }
 }
 assert.ok(min>6.1,gp)
 console.log(gp,min.toFixed(2))
}
