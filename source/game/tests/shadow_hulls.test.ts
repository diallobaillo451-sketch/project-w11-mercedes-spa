import assert from 'node:assert/strict'
import {readFileSync as read,existsSync} from 'node:fs'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {CarShadow,shadowHull} from '../src/render/carShadow.ts'
import {fieldTeams} from '../src/render/fieldOcclusion.ts'

const sun=new T.DirectionalLight()
sun.castShadow=true
Object.assign(sun.shadow.camera,{left:-24,right:24})
sun.shadow.mapSize.set(1024,1024)
const main=new T.PerspectiveCamera()
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(parser=>{
  parser.assignTexture=async()=>null
  return {name:'geometry-only'}
})
const assets=process.env.W11_ASSETS??'public'
const names=['grid78/player',...fieldTeams.slice(1).map(t=>t+'_hi'),'gt296_hi']
for(const name of names){
  const file=assets+'/cars/'+name+'.glb'
  if(!process.env.W11_ASSETS && !existsSync(file))continue
  const {scene}=await loader.parseAsync(Uint8Array.from(read(file)).buffer,'')
  const models:T.Mesh[]=[]
  scene.traverse(o=>{if(o.isMesh){o.castShadow=true;models.push(o)}})
  const triangles=(m:T.Mesh)=>(m.geometry.index?.count??m.geometry.attributes.position.count)/3
  const before=models.reduce((s,m)=>s+triangles(m),0)
  const stage=new CarShadow()
  stage.advance(scene,sun,0)
  // An unfinished hull must never suppress its original mesh.
  for(const m of models)assert.ok(m.castShadow||m.children.some(c=>c.castShadow))
  const start=performance.now()
  stage.advance(scene,sun,5000)
  const ms=performance.now()-start
  let after=0,bytes=0
  const counts=scene.children.length
  for(const m of models){
    if(m.castShadow){after+=triangles(m);continue}
    const proxies=m.children.filter(c=>c.name==='depth_only')
    assert.equal(proxies.length,1)
    const h=proxies[0] as T.Mesh
    assert.ok(h.castShadow && !main.layers.test(h.layers) && sun.shadow.camera.layers.test(h.layers))
    assert.ok(!m.isSkinnedMesh)
    assert.ok(triangles(h)<triangles(m))
    const p=h.geometry.attributes.position,idx=h.geometry.index!
    bytes+=p.array.byteLength+idx.array.byteLength
    for(let i=0;i<idx.count;i++)assert.ok(idx.getX(i)<p.count)
    after+=triangles(h)
  }
  stage.advance(scene,sun,5000)
  assert.equal(scene.children.length,counts)
  assert.ok(after<before,name)
  console.log(name,before,after,bytes,'bytes',ms.toFixed(2),'ms build')
}

// Position clusters on a centimetre grid cannot displace the surface
// outside the cell, even at a panel seam. Unsupported geometry is left alone.
const g=new T.SphereGeometry(.34,224,128)
const run=shadowHull(g,.01)
let next=run.next()
while(!next.done)next=run.next()
assert.ok(next.value)
const p=next.value.attributes.position
for(let i=0;i<p.count;i++)assert.ok(Math.abs(Math.hypot(p.getX(i),p.getY(i),p.getZ(i))-.34)<.00001)
g.setDrawRange(3,9000)
assert.equal(shadowHull(g,.01).next().value,null)
