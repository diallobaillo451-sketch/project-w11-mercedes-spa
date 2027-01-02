import assert from 'node:assert/strict'
import {readFileSync as read,existsSync} from 'node:fs'
import {join} from 'node:path'
import {Group,Vector3,Vector4} from 'three'
import sharp from 'sharp'
import {CIRCUITS} from '../src/core/circuit.ts'
import {readBoards} from '../src/render/trackBoards.ts'
import {gantries,GantryLight,wallStrips} from '../src/render/gantryLight.ts'
import plan from '../tools/boards/venues.json' with {type:'json'}
import sources from '../tools/boards/sources.json' with {type:'json'}

const dir='public/assets/boards96'
const root=process.env.W11_ASSETS??'public'
const rows='Pirelli Rolex Aramco Singapore Petronas GulfAir Etihad Lenovo DHL MSC Qatar Allianz ING AWS Bridgestone'.split(' ')
assert.deepEqual(Object.keys(plan).sort(),Object.keys(CIRCUITS).sort())
assert.deepEqual(Object.keys(sources.editions).sort(),Object.keys(CIRCUITS).sort())
assert.deepEqual(Object.keys(sources.logos).map(k=>k.split('.')[0]),rows)
for(const width of [512,1024]){
  const m=await sharp(join(dir,'print-'+width+'.webp')).metadata()
  assert.equal(m.width,width)
  assert.equal(m.height,width*2)
}
let signs=0,metres=0,high=0,triangles=0
for(const {id,trackDir} of Object.values(CIRCUITS)){
  const glb=read(join(dir,id+'.glb'))
  const tiles=await readBoards(Uint8Array.from(glb).buffer)
  const file=join(root,trackDir,'surface.json')
  const road=existsSync(file)?JSON.parse(read(file,'utf8')):null
  if(process.env.W11_ASSETS)assert.ok(road,'Missing track geometry for '+id)
  const campaigns=new Set<string>()
  let walls=0,bridges=0,length=0,tris=0
  for(const [tile,g] of tiles){
    const root=new Group(),group=new Group(),lights=new GantryLight()
    root.add(group)
    lights.register(group,g)
    const strips=wallStrips(g)
    for(const {span,print} of strips){
      assert.ok(span.z>=2.5 && print.x>=1 && Math.abs(print.w-.794)<.001)
      assert.ok(print.y>print.z && print.z>0)
    }
    if(id==='interlagos' && tile==='t06'){
      const eye=new Vector3(0,3.3,65)
      lights.update(root,eye,new Vector4(0,65,0,1))
      const l=lights.uniforms.uLeft98.value,r=lights.uniforms.uRight98.value
      assert.ok(l.origin.w>.95 && l.origin.x>8 && l.axis.y>.99)
      assert.ok(r.origin.w>.95 && r.origin.x<-8 && r.axis.y<-.99)
      lights.update(root,eye)
      assert.equal(l.origin.w+r.origin.w,0)
    }
    const faces=gantries(g)
    assert.equal(faces.length,g.userData.panels.filter(([type])=>type==='over').length)
    for(const {center,span,print} of faces){
      assert.ok(span.z>4 && span.w>.7 && Math.abs(1-Math.hypot(span.x,span.y))<1e-6,id)
      assert.ok(print.x>=1 && print.y>print.z && print.z>0,id)
      lights.update(root,center)
      const uniform=lights.uniforms.uCenter98.value
      assert.equal(uniform.w,1)
      assert.equal(uniform.y,center.y)
      group.visible=false
      lights.update(root,center)
      assert.equal(uniform.w,0)
      group.visible=true
      lights.update(root,new Vector3(1e6,0,0))
      assert.equal(uniform.w,0)
    }
    assert.match(tile,/^(?:base|t\d+)$/)
    const p=g.getAttribute('position'),uv=g.getAttribute('uv'),n=g.getAttribute('normal')
    assert(p.count===uv.count && p.count===n.count)
    assert.equal(g.index!.count%6,0)
    assert.ok([...p.array,...uv.array,...n.array].every(Number.isFinite))
    tris+=g.index!.count/3
    for(const [type,brand,s,start,count] of g.userData.panels) {
      const row=rows.indexOf(brand),wall=type==='wall'
      assert(row>=0 && count>0 && (start+count)*6<=g.index!.count)
      campaigns.add(brand)
      if(wall)walls++
      else {assert.equal(type,'over');bridges++}
      let run=0
      for(let j=start;j<start+count;j++) {
        const a=g.index!.getX(j*6),b=a+1,top=a+3
        assert(uv.getX(b)>uv.getX(a))
        assert(uv.getY(top)<uv.getY(a))
        assert.equal(Math.floor(uv.getY(top)*16),row)
        assert.equal(Math.floor(uv.getY(a)*16),row)
        const height=p.getY(top)-p.getY(a)
        if(wall)assert(Math.abs(height-.794)<.0006)
        else assert(height>.7 && height<=3.81)
        const len=Math.hypot(p.getX(b)-p.getX(a),p.getZ(b)-p.getZ(a))
        assert(len>.1)
        const aspect=len/(height*(uv.getX(b)-uv.getX(a)))
        assert(aspect>2.5 && aspect<8,id+' image aspect '+aspect)
        assert(Math.abs(n.getY(a))<.002)
        assert(Math.hypot(n.getX(a),n.getZ(a))>.99)
        if(road){
          const i=s%road.N
          const v=(k:number)=>new Vector3(road.cx[k],road.cy[k],road.cz[k])
          const face=new Vector3().fromBufferAttribute(n,a)
          if(wall){
            const point=new Vector3().fromBufferAttribute(p,a)
            // Length along a curved barrier differs from centre line
            // distance. Search only within the surveyed run.
            let j=i
            for(let k=i+1;k<Math.min(i+110,road.N);k++)
              if(v(k).distanceToSquared(point)<v(j).distanceToSquared(point))j=k
            assert(v(j).sub(point).dot(face)>2,id+' wall facing away '+s)
          }else{
            const forward=v((i+3)%road.N).sub(v((i+road.N-3)%road.N)).normalize()
            assert(forward.dot(face)<-.8,id+' reversed '+s)
            assert(p.getY(a)-road.cy[i]>3.1,id+' clearance '+s)
          }
        }
        run+=len
      }
      const end=uv.getX((start+count-1)*4+1)
      assert.equal(end,Math.round(end))
      if(wall)length+=run
    }
    g.dispose()
  }
  assert.ok(walls>0 && bridges>0 && campaigns.size>=2,id)
  const {titlePartner}=sources.editions[id]
  if(titlePartner)assert.ok(campaigns.has(titlePartner),id+' missing '+titlePartner)
  const venue=plan[id]
  const overhead=venue.facades.length+('structures' in venue?venue.structures.length:0)
  assert.equal(bridges,overhead,id+' overhead face count')
  assert(tris<2200 && glb.length<110000,id)
  console.log(id,walls,bridges,Math.round(length),tris)
  signs+=walls;high+=bridges;metres+=length;triangles+=tris
}
console.log({signs,high,metres:Math.round(metres),triangles})
