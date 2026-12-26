import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import type {Mesh} from 'three'
import {fieldTeams,bindFieldOcclusion} from '../src/render/fieldOcclusion.ts'
import {repairWheelNormals,projectSidewalls} from '../src/render/wheelSurface.ts'
import {bindFieldTyres} from '../src/render/fieldTyres.ts'
import {cloneTyreMaterials} from '../src/render/tyreColor.ts'
import {treadPattern} from '../src/render/tyreWearAi.ts'
import {paintedBody,restorePaintDetail} from '../src/render/paintDetail.ts'
import {collectWheels} from '../src/render/wheelRig.ts'

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(parser=>{parser.assignTexture=async()=>null;return {name:'geometry-only'}})
const data=Uint8Array.from(readFileSync('public/lighting/field.bin')).buffer
const paint=Uint8Array.from(readFileSync('public/lighting/paint.bin')).buffer
let primitives=0, models=0, normals=0
for(const team of fieldTeams) {
  let hi
  const ordinary=team!=='mercedes' && team!=='alphatauri'
  for(const [lod,suffix] of ['hi','lod1','lod2'].entries()){
    if(!lod && team==='mercedes')continue
    const raw=readFileSync(resolve(process.env.W11_ASSETS??'public','cars',team+'_'+suffix+'.glb'))
    const gltf=await loader.parseAsync(Uint8Array.from(raw).buffer,'')
    const root=gltf.scene
    const repaired=repairWheelNormals(root)
    assert.equal(repaired>0,ordinary,team+'/'+suffix)
    assert.equal(repairWheelNormals(root),0)
    normals+=repaired
    if(lod===2)continue
    if(lod===1)projectSidewalls(root)
    assert.equal(bindFieldOcclusion(gltf,team,lod===0?0:1,data.slice(0,-1)),0)
    const bound=bindFieldOcclusion(gltf,team,lod===0?0:1,data)
    assert.ok(bound>0,team+'/'+suffix)
    if(!lod)hi=root
    if(lod===1 && hi){
      const before=paintedBody(root)!.geometry
      assert.equal(restorePaintDetail(hi,root,team,paint.slice(0,8)),false)
      assert.ok(restorePaintDetail(hi,root,team,paint),team)
      const g=paintedBody(root)!.geometry
      assert.ok(g.attributes.uv && g.attributes.cavity59 && g.index!.count<=before.index!.count)
      assert.ok(g.attributes.position.count<=before.attributes.position.count)
      assert.ok(g.index!.array.every(i=>i<g.attributes.position.count))
    }
    primitives+=bound
    models++
    root.traverse(o=>{
      const m=o as Mesh
      if(!m.isMesh)return
      const {position,normal,cavity59}=m.geometry.attributes
      if(cavity59){
        assert.equal(cavity59.count,position.count)
        assert.ok(cavity59.normalized)
      }
      if(ordinary && !lod && m.name==='FR_spin_Tyre'){
        let outward=0,total=0
        for(let i=0;i<position.count;i++){
          const y=position.getY(i),z=position.getZ(i)
          if(Math.hypot(y,z)<.292)continue
          if(y*normal.getY(i)+z*normal.getZ(i)>0)outward++
          total++
        }
        assert.ok(total>100 && outward/total>.995)
      }
    })
    const top=root.clone(),mid=root.clone(),materials=cloneTyreMaterials([top,mid])
    const wheels=bindFieldTyres(top,materials,1,mid)
    assert.equal(wheels.length,4)
    function rubber(scene:typeof top) {
      return collectWheels(scene).map(({spin})=>{
        const mesh=spin.getObjectByProperty('isMesh',true)
        let found
        spin.traverse(o=>{if((o as Mesh).isMesh && materials.includes((o as Mesh).material as typeof materials[number]))found=(o as Mesh).material})
        assert.ok(mesh && found)
        return found
      })
    }
    const a=rubber(top),b=rubber(mid)
    assert.equal(new Set(a).size,4)
    assert.ok(a.every((m,i)=>m===b[i]))
  }
}
assert.deepEqual(['C1','S','H','I','W'].map(treadPattern),[0,0,0,1,2])
assert.equal(models,19)
assert.equal(primitives,new Uint32Array(data,0,3)[1])
console.log({models,primitives,normals})
