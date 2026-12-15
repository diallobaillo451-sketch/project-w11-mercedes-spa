import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
      count += im.count * (im.geometry.index?.count ?? im.geometry.attributes.position.count)/3
  }
  return Math.round(count / points.length)
}
for (const c of Object.values(CIRCUITS)) {
  const buf = Uint8Array.from(readFileSync(assets+'/'+c.trackDir+'crowd.bin')).buffer
  const n = new Uint32Array(buf)[0]
  const crowd = new Crowd(buf,c.id,true)
  const total = (lod:boolean) => crowd.chunks.reduce((sum,k)=>sum+(k.far===lod?k.im.count:0),0)
  assert.equal(total(true), total(false))
  assert.ok(total(true)>0)
  if (c.id==='spa') assert.equal(total(true),n)
  else {
    const row=masks[c.id]
    assert.equal(row[0],n)
    assert.equal(atob(String(row[1])).length,Math.ceil(n/8))
    assert.ok(total(true)<=n)
  }
  console.log(c.id,n,total(true))
  if (c.id==='silverstone') {
    const points=crowd.chunks.filter(k=>!k.far).map(k=>k.c)
    const baseline=estimates(new Crowd(buf),points), mobile=estimates(crowd,points)
    console.log({baseline,mobile,points:points.length})
    assert.ok(mobile<baseline)
  }
}
