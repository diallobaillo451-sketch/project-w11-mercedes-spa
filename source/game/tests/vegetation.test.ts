// With W11_ASSETS pointing at the published track tree, also replay camera
// paths over every venue. This test exercises selection, not GPU rendering.
import {readFileSync as read} from 'node:fs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import * as T from 'three'
import sharp from 'sharp'
import {Grove,budgets} from '../src/render/flora/grove.ts'
import {venues} from '../src/render/flora/venues.ts'
import {CIRCUITS} from '../src/core/circuit.ts'
import {species,specimen} from '../src/render/flora/botany.ts'
import {alpineGeometry,selectAlpineFaces} from '../src/render/flora/strips.ts'
import {canopyShade,terrainFinish} from '../src/render/flora/terrain.ts'

// The distant photo and the foreground strips must not share a cached
// program. Only the folded panorama needs a canopy normal on both rows.
{
  const mask=canopyShade([{x:0,z:0,w:4,h:12}],32)
  const atlas=new T.Texture(),keys=new Set<string>()
  for(const [suffix,strip,correct] of [['93',false,true],['30',false,false],['',true,false]] as const){
    const m=new T.MeshStandardMaterial({name:'Acuredbullring1051Mtl.003_'+suffix})
    terrainFinish(m,venues.redbull,mask,new T.Vector4(),true,atlas,strip)
    const shader={...T.ShaderLib.standard,uniforms:{}}
    m.onBeforeCompile(shader as never,null as never)
    assert.equal(shader.fragmentShader.includes('normal=normalize(viewMatrix[1].xyz)'),correct)
    keys.add(m.customProgramCacheKey())
    m.dispose()
  }
  assert.equal(keys.size,3)
  atlas.dispose();mask.map.dispose()
}

// An isolated crown must not occlude itself. A ring of neighbours should
// shade the same root on both the compact and the full-size density maps.
for(const resolution of [512,1024]){
  const tree={x:0,z:0,w:8,h:15}
  const ring=Array.from({length:8},(_,i)=>({...tree,x:6*Math.cos(i*Math.PI/4),z:6*Math.sin(i*Math.PI/4)}))
  const lone=canopyShade([tree],resolution),wood=canopyShade([tree,...ring],resolution)
  assert.equal(lone.shelter(0,0,8),0)
  assert.ok(wood.shelter(0,0,8)>.9)
  lone.map.dispose();wood.map.dispose()
}

const camera=new T.PerspectiveCamera(62,2.1,.12,9000)
const sun=new T.Vector3(.2,.8,.42).normalize()
const env={wind:[2,0,-1.8],wetness:.3,cloud:.25}
for(const kind of species.keys())for(let v=0;v<2;v++){
  const [a,b]=[0,1].map(level=>specimen(kind,v,level))
  assert(a.index!.count>b.index!.count)
  for(const g of [a,b]){
    for(const attr of Object.values(g.attributes))assert(attr.array.every(Number.isFinite))
    assert(g.getAttribute('uv').array.every(n=>n>=0&&n<=1))
    assert(g.index!.array.every(n=>n<g.getAttribute('position').count))
    g.dispose()
  }
}
assert(!venues.redbull.cards.test('Acuredbullring1051Mtl.003_93'))
assert(!venues.redbull.cards.test('Acuredbullring1051Mtl.003_34'))
{
  const mixed=new T.BufferGeometry()
  mixed.setAttribute('uv',new T.Float32BufferAttribute([-.12,0,-.12,-.12,-.02,-.12,0,-1.82,.1,-1.63,.1,-1.82,0,-1,.4,-.88,0,-.88],2))
  mixed.setIndex([0,1,2,3,4,5,6,7,8])
  const strips=mixed.clone()
  assert.equal(selectAlpineFaces(strips,true),6)
  assert.equal(selectAlpineFaces(mixed,false),3)
  assert.deepEqual([...mixed.index!.array],[3,4,5])
  const data=Uint8Array.from(read('public/assets/flora66/alps.bin')).buffer
  assert.throws(()=>alpineGeometry(data.slice(0,-30)))
  const stripsMesh=alpineGeometry(data)
  assert.equal(stripsMesh.getAttribute('position').count,3068*3)
  stripsMesh.computeBoundingBox()
  assert(stripsMesh.boundingBox!.max.y>590&&stripsMesh.boundingBox!.min.y<0)
  const uv=stripsMesh.getAttribute('uv')
  for(let i=0;i<uv.count;i++)assert(uv.getY(i)>=0&&uv.getY(i)<=1)
  stripsMesh.dispose()
}
// Compare the actual, decoded sRGB atlases. Reject missing species, an
// excessive green cast, or an accidental palette change in the phone downsample.
async function colours(name:string){
  const {data,info}=await sharp('public/assets/flora66/'+name+'.webp').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const size=info.width/8
  assert.equal(info.height,4*size)
  return species.map((_,kind)=>{
    const sums=[0,0,0]
    let count=0
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const i=4*(y*info.width+kind*size+x)
      if(data[i+3]<150)continue
      count++
      for(let c=0;c<3;c++)sums[c]+=data[i+c]
    }
    const rgb=sums.map(s=>s/count)
    assert(count>.22*size*size&&count<.72*size*size)
    assert(rgb[1]>rgb[0]&&rgb[1]>rgb[2]&&rgb[1]<135&&rgb[1]>65)
    return rgb
  })
}
const [full,compact]=await Promise.all(['crown','compact'].map(colours))
for(const i of species.keys())for(let c=0;c<3;c++)assert(Math.abs(full[i][c]-compact[i][c])<6,species[i])
for(const c of Object.values(CIRCUITS)){
  const site=venues[c.id], name='public/assets/flora66/'+c.id
  const original=read(name+'.bin')
  const file=['spa','redbull'].includes(c.id)?read(name+'72.bin'):original
  assert.equal(file.byteLength,original.byteLength)
  assert.equal(file.indexOf(10),original.indexOf(10))
  if(file!==original){
    let moved=0
    for(let i=file.indexOf(10)+1;i<file.length;i+=12){
      if(original.subarray(i,i+12).equals(file.subarray(i,i+12)))continue
      moved++
      const height=file.readUInt16LE(i+6)*.01,width=file.readUInt16LE(i+8)*.01
      assert(height>=site.height[0]&&height<=site.height[1])
      assert(width>=site.crown[0]&&width<=site.crown[1])
    }
    assert(moved>0)
  }
  const data=Uint8Array.from(file).buffer
  assert.equal(site.mix.reduce((n,m)=>n+m[1],0),100)
  assert.throws(()=>new Grove(data.slice(0,-12),c.id,'low',new T.Texture(),undefined,false,false))
  const route=process.env.W11_ASSETS?JSON.parse(read(resolve(process.env.W11_ASSETS,c.trackDir,'surface.json'),'utf8')):null
  for(const q of ['low','medium','high','ultra'] as const){
    const height={low:390,medium:540,high:720,ultra:1080}[q]
    let disposed=0,transitions=0,peak=0,calls=0,maxTrees=0,closest=0,distance=0,casts=0
    const times:number[]=[]
    const atlas=new T.Texture()
    atlas.addEventListener('dispose',()=>disposed++)
    const forest=new Grove(data,c.id,q,atlas,q==='low'?undefined:new T.Texture(),q!=='low',!!c.night)
    if(c.id==='redbull')assert(!forest.tiles.has('base'))
    const s=forest.stats
    assert(s.sites>0&&s.sites<=site.limit)
    const cap=budgets[q].counts.map(n=>Math.ceil(n*site.render))
    const n=route?route.N:240, step=route?Math.max(1,Math.round((c.id==='spa'?4:12)/route.ds)):1
    const laps=route&&c.id==='spa'?3:1
    for(let k=0;k<n*laps;k+=step){
      const i=k%n
      if(route){
        const {cx,cy,cz,ds}=route,j=(i+Math.round(24/ds))%n
        camera.position.set(cx[i],cy[i]+1.6,cz[i]);camera.lookAt(cx[j],cy[j]+1.6,cz[j])
      }else{
        camera.position.set(i*2,4,0);camera.lookAt(i*2+30,4,Math.sin(i*.025)*32)
      }
      camera.updateMatrixWorld()
      forest.update(camera,height,route?step*route.ds/78:.03,env,sun,k>n&&k<2*n?2:0)
      assert.equal(s.submitted,s.l0+s.l1+s.l2+s.l3-s.transitions)
      assert(s.l0<=2*cap[0]&&s.l1<=2*cap[1]&&s.l2<=2*cap[2])
      assert(s.submitted<=s.sites&&s.draws<=4*site.mix.length+3)
      assert(Number.isFinite(s.triangles)&&s.triangles>=2*s.submitted)
      transitions+=s.transitions;peak=Math.max(peak,s.triangles);calls=Math.max(calls,s.draws)
      maxTrees=Math.max(maxTrees,s.submitted);casts=Math.max(casts,s.casting)
      const score=s.l0*20+s.l1*3+s.l2
      if(score>closest){closest=score;distance=Math.round(i*(route?.ds??1))}
      times.push(s.ms)
    }
    times.sort((a,b)=>a-b)
    const pct=(f:number)=>+times[Math.floor(f*times.length)].toFixed(3)
    console.log(JSON.stringify({id:c.id,q,laps,sites:s.sites,steps:times.length,transitions,peak,calls,casts,maxTrees,distance,p50:pct(.5),p95:pct(.95)}))
    forest.dispose()
    assert.equal(disposed,1);assert.equal(forest.group.children.length,0)
  }
}
