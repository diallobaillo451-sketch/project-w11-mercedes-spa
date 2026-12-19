import assert from 'node:assert/strict'
import * as T from 'three'
import { TrackVisibility } from '../src/render/trackVisibility.ts'

// Two stands surround a gap. A bridge may span both sides in a single face.
for (const indexed of [true,false]) for (const bridge of [true,false]) {
  const pos:number[] = []
  for (let i=0; i<4096; i++) {
    const x = i%2 ? -80 : 80
    pos.push(x,0,-20,x+2,0,-20,x,5,-20)
  }
  if (bridge) pos.push(-80,0,-20,80,0,-20,80,5,-20)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  if (indexed) geometry.setIndex(Array.from({length:pos.length/3},(_,i)=>i))
  const track = new T.Group(), tile = new T.Group(), mesh = new T.Mesh(geometry)
  track.add(tile); tile.add(mesh)
  tile.position.set(13,0,9)
  mesh.matrixAutoUpdate = false
  const caster = mesh.clone()
  caster.castShadow = true
  tile.add(caster)
  const camera = new T.PerspectiveCamera(45,1,.1,200)
  camera.position.copy(tile.position)
  const vis = new TrackVisibility()
  vis.register(tile)
  vis.prepare(track,0)
  vis.prepare(track,Infinity)
  vis.begin(track,camera)
  assert.equal(mesh.visible,bridge)
  assert.ok(caster.visible)
  vis.end()
  assert.ok(mesh.visible)
  for (const x of [-80,80]) {
    camera.lookAt(x+13,1,-11)
    vis.begin(track,camera)
    assert.ok(mesh.visible)
    vis.end()
  }
  tile.visible = false
  vis.begin(track,camera)
  vis.end()
  assert.equal(tile.visible,false)
}
console.log('OK: separated stands, crossing faces, camera changes and shadow casters')
