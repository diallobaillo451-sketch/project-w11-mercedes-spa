import assert from 'node:assert/strict'
import {boardGeometry} from '../src/render/trackBoards.ts'
import survey from '../src/render/boards.json' with {type:'json'}

for(const id of Object.keys(survey) as (keyof typeof survey)[]){
  let triangles=0, metres=0
  for(const tile of new Set(survey[id].map(row=>String(row[0])))){
    const g=boardGeometry(id,tile)!
    assert(g?.index)
    const p=g.getAttribute('position'),uv=g.getAttribute('uv'),n=g.getAttribute('normal')
    assert(p.count===uv.count && p.count===n.count)
    assert.equal(g.index.count%6,0)
    for(let i=0;i<g.index.count;i+=6){
      const a=g.index.getX(i),b=g.index.getX(i+1)
      assert.equal(a+2,b)
      assert(uv.getX(b)>uv.getX(a))
      assert(Math.abs(p.getY(a+1)-p.getY(a)-.794)<.0001)
      const length=Math.hypot(p.getX(b)-p.getX(a),p.getZ(b)-p.getZ(a))
      const size=length/(uv.getX(b)-uv.getX(a))
      assert(size>3.5 && size<5.4)
      assert(Math.abs(n.getY(a))<.001)
      assert(Math.hypot(n.getX(a),n.getZ(a))>.99)
      metres+=length;triangles+=2
    }
    g.dispose()
  }
  assert(triangles>0 && triangles<900)
  console.log(id,survey[id].length,'runs',Math.round(metres),'m',triangles,'triangles')
}
assert.equal(boardGeometry('yas','unknown'),null)
assert.equal(boardGeometry('imola','base'),null)
