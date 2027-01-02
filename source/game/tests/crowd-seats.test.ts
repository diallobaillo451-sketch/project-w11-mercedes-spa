import assert from 'node:assert/strict'
import { existsSync,readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { CIRCUITS } from '../src/core/circuit.ts'
import { Crowd } from '../src/render/crowd.ts'
import masks from '../src/render/seatMasks.json' with {type:'json'}

const assets = process.env.W11_ASSETS ?? 'public'
function estimates(crowd: Crowd, points: Vector3[]) {
  // Upper bound before frustum culling, not a GPU time measurement.
  let count = 0
  for (const point of points) {
    crowd.update(point)
    for (const {im} of crowd.chunks) if (im.visible)
      count += im.count * Math.min(im.geometry.drawRange.count,im.geometry.index?.count ?? im.geometry.attributes.position.count)/3
  }
  return Math.round(count / points.length)
}
for (const c of Object.values(CIRCUITS)) {
  const buf = Uint8Array.from(readFileSync(assets+'/'+c.trackDir+'crowd.bin')).buffer
  const n = new Uint32Array(buf)[0]
  const path=new URL('../public/'+c.trackDir+'stands65.json',import.meta.url)
  const rows=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):[]
  const crowd = new Crowd(buf,c.id,true,rows)
  const lean = new Crowd(buf,c.id,true,rows,true)
  assert.equal(lean.chunks.length,crowd.chunks.length)
  assert.equal(lean.flags?.count,crowd.flags?.count)
  assert.ok((lean.flags?.geometry.attributes.position.count??0)<=(crowd.flags?.geometry.attributes.position.count??0))
  for(let i=0;i<lean.chunks.length;i+=2){
    const near=lean.chunks[i].im,far=lean.chunks[i+1].im
    assert.equal(near.count,crowd.chunks[i].im.count)
    assert.equal(near.instanceMatrix,far.instanceMatrix)
    assert.deepEqual(near.instanceMatrix.array,crowd.chunks[i].im.instanceMatrix.array)
    assert.ok(near.geometry.drawRange.count/3<=36)
    assert.equal(near.geometry.index?.count,near.geometry.drawRange.count)
    assert.ok(near.geometry.attributes.normal.array.every(Number.isFinite))
  }
  const total = (lod:boolean) => crowd.chunks.reduce((sum,k)=>sum+(k.far===lod?k.im.count:0),0)
  assert.equal(total(true), total(false))
  assert.ok(total(true)>0)
  const row=masks[c.id]
  assert.equal(row[0],n)
  assert.equal(atob(String(row[1])).length,Math.ceil(n/8))
  if(c.id==='spa'){
    assert.equal(atob(String(row[2])).length,n)
    assert.ok(total(true)<n && total(true)>8000)
  }
  if(c.id==='barcelona')assert.ok(total(true)>12000)
  for(let j=0;j<crowd.chunks.length;j+=2){
    const a=crowd.chunks[j].im,b=crowd.chunks[j+1].im
    assert.equal(a.instanceMatrix,b.instanceMatrix)
    assert.equal(a.instanceColor,b.instanceColor)
    if(j===0){
      assert.deepEqual(a.geometry.drawRange,{start:0,count:300})
      assert.equal(b.geometry.index!.count/3,4)
      // The buffer contains both poses. Check vertices used by each draw.
      const indices=a.geometry.index!.array
      assert.equal(indices.length,408)
      assert.equal(new Set(indices.slice(0,300)).size,116)
      assert.equal(new Set(indices.slice(300)).size,36)
      assert.ok(a.geometry.attributes.normal.array.every(Number.isFinite))
    }else{
      assert.equal(a.geometry.index,crowd.chunks[0].im.geometry.index)
      assert.equal(a.geometry.attributes.position,crowd.chunks[0].im.geometry.attributes.position)
      assert.notEqual(a.geometry.attributes.aSkin,crowd.chunks[0].im.geometry.attributes.aSkin)
    }
  }
  console.log(c.id,n,total(true))
  if (c.id==='silverstone') {
    const points=crowd.chunks.filter(k=>!k.far).map(k=>k.c)
    const baseline=estimates(new Crowd(buf),points), mobile=estimates(crowd,points)
    console.log({baseline,mobile,points:points.length})
    assert.ok(mobile<baseline)
  }
}
// Exercise the projected height hysteresis at fixed camera distance.
const one=new ArrayBuffer(20)
new Uint32Array(one)[0]=1
const c=new Crowd(one)
const {c:centre,r,im}=c.chunks[0], camera=centre.clone()
camera.z+=r+20
for(const [pixels,start] of [[34,0],[24,0],[20,300],[24,300],[32,0]]) {
  c.update(camera,1/60,pixels*20/1.35)
  assert.equal(im.visible,true)
  assert.equal(im.geometry.drawRange.start,start)
  assert.equal(im.geometry.drawRange.count,start?108:300)
  assert.ok(im.geometry.drawRange.count+start<=im.geometry.index!.count)
}
