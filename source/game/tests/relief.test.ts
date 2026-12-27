import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {BufferAttribute,BufferGeometry,Group,Mesh,MeshStandardMaterial,ShaderLib} from 'three'
import {CIRCUITS} from '../src/core/circuit.ts'
import {fieldTeams} from '../src/render/fieldOcclusion.ts'
import {bindRelief,footprint,parseRelief} from '../src/render/relief.ts'

const assets=process.env.W11_ASSETS
const json=(file:string)=>JSON.parse(readFileSync(file,'utf8'))
let total=0,probes=0,blocks=0
function load(id:string){
  const packed=readFileSync('public/lighting/relief71/'+id+'.bin')
  assert(packed.length<1024*1024,id)
  total+=packed.length
  return gunzipSync(packed)
}

for(const c of Object.values(CIRCUITS)){
  const bytes=load(c.id)
  const tiles=parseRelief(bytes)
  assert(tiles && tiles.size>0,c.id)
  assert.equal(parseRelief(bytes.subarray(0,-1)),null)
  const dir=assets?join(assets,c.sceneDir):''
  const files=assets?json(join(dir,'tiles.json')).tiles:[]
  for(const [id,tile] of tiles){
    let model
    if(assets){
      const entry=files.find((t:{id:string})=>(t.id==='base'?0:Number(t.id.slice(1))+1)===id)
      assert(entry,c.id+' '+id)
      const path=join(dir,entry.file),lm=path.replace('.gltf','_lm.gltf')
      model=json(existsSync(lm)?lm:path)
    }
    for(const [key,record] of tile){
      if(model){
        const p=model.meshes[Math.floor(key/65536)].primitives[key%65536]
        assert.equal(record.values.length,model.accessors[p.attributes.POSITION].count,c.id+' vertex count')
        assert.equal(3*record.triangles,model.accessors[p.indices??p.attributes.POSITION].count,c.id+' indices')
      }
      probes+=record.values.length
      blocks++
    }
  }
}
assert(total<10*1024*1024)
assert.equal(parseRelief(new Uint8Array(8)),null)
assert.equal(parseRelief(null),null)
const data=load('formation')
for(const id of ['w11',...fieldTeams]){
  const tex=footprint(data,id)
  assert(tex)
  const {width:w,height:h,data:pixels}=tex.image
  assert(w===96&&h===224)
  let near=0,far=0
  for(let i=0;i<w*h;i++){
    const a=pixels[4*i+3]
    if(i<w||i>=w*(h-1)||i%w===0||i%w===w-1)assert.equal(a,0)
    if(a>125)i<w*h/2?near++:far++
  }
  assert(near>400&&far>400,id)
  tex.dispose()
}
assert.equal(footprint(data,'gt296'),null)
assert.equal(footprint(data.subarray(1),'w11'),null)

const geometry=new BufferGeometry()
geometry.setAttribute('position',new BufferAttribute(new Float32Array(9),3))
const material=new MeshStandardMaterial(),mesh=new Mesh(geometry,material)
const scene=new Group().add(mesh)
const gltf={scene,parser:{associations:new Map([[mesh,{meshes:1,primitives:2}]])}} as never
const record={triangles:2,values:new Uint8Array([0,44,255])}
const pack=new Map([[2,new Map([[65538,record]])]])
assert.equal(bindRelief(gltf,'t01',pack),0)
assert(!geometry.hasAttribute('relief71'))
record.triangles=1
assert.equal(bindRelief(gltf,'t01',pack),3)
assert.equal(bindRelief(gltf,'t01',pack),3)
const sh={...ShaderLib.standard}
material.onBeforeCompile(sh as never,null as never)
assert.equal(sh.vertexShader.match(/attribute float relief71/g)?.length,1)
assert(sh.fragmentShader.includes('reflectedLight.indirectDiffuse*=occlusion71'))
geometry.dispose()
material.dispose()
console.log('OK',blocks,'primitives,',probes,'vertices,',total,'compressed bytes,',fieldTeams.length,'contacts')
