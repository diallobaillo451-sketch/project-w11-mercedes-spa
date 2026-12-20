// W11_ASSETS=/path/to/site node tools/lighting/body.mjs
import { NodeIO, Logger } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { Matrix3,Matrix4,Vector3 } from 'three'
import assert from 'node:assert/strict'
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
  .setLogger(new Logger(Logger.Verbosity.ERROR))
await MeshoptDecoder.ready
const root=process.env.W11_ASSETS||'public'
async function shell(type){
  const doc=await io.read(join(root,'assets/w11_lh2020_high'+type+'.glb'))
  const meshes=doc.getRoot().listMeshes()
  const records=[],vertices=[],indices=[]
  const v=new Vector3(),tmp=[]
  for(const node of doc.getRoot().listNodes()){
    const mesh=node.getMesh()
    if(!mesh || node.getSkin() || /driver|gloves|helmet|visor|_spin|_hub|drs|steer|hans|decal|logo/i.test(node.getName()))continue
    const world=new Matrix4().fromArray(node.getWorldMatrix())
    const normal=new Matrix3().getNormalMatrix(world)
    for(const [primitive,p] of mesh.listPrimitives().entries()){
      const mt=p.getMaterial(),pos=p.getAttribute('POSITION'),norm=p.getAttribute('NORMAL')
      if(!mt || mt.getAlphaMode()!=='OPAQUE' || !pos || !norm || !p.getIndices() || p.getMode()!==4)continue
      const first=vertices.length/6
      records.push({mesh:meshes.indexOf(mesh),primitive,first,count:pos.getCount(),inverse:normal.clone().invert()})
      for(let i=0;i<pos.getCount();i++){
        v.fromArray(pos.getElement(i,tmp)).applyMatrix4(world).toArray(vertices,vertices.length)
        v.fromArray(norm.getElement(i,tmp)).applyMatrix3(normal).normalize().toArray(vertices,vertices.length)
      }
      for(const i of p.getIndices().getArray())indices.push(first+i)
    }
  }
  return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices),records}
}
const {vertices,indices,records}=await shell('')
const compressed=await shell('_ktx2')
assert.deepEqual(compressed.records,records)
assert.deepEqual(compressed.vertices,vertices)
assert.deepEqual(compressed.indices,indices)
const dir=mkdtempSync(join(tmpdir(),'w11-body-'))
try {
  const num=vertices.length/6
  const run=join(dir,'body')
  execFileSync('c++',['-O3','-fopenmp','-std=c++17','tools/lighting/body.cpp','-o',run,process.env.EMBREE_LIB||'-lembree4'])
  const input=Buffer.concat([new Uint32Array([num,indices.length]),vertices,indices].map(a=>Buffer.from(a.buffer)))
  const out=execFileSync(run,{input,maxBuffer:num*16+1024})
  const src=new Float32Array(out.buffer,out.byteOffset,num*4)
  const data=new Uint8Array(num*4)
  const b=new Vector3()
  const table=[0x38314257,records.length]
  for(const {mesh,primitive,first,count,inverse} of records){
    table.push(mesh,primitive,first,count)
    for(let i=first*4;i<(first+count)*4;i+=4){
      b.fromArray(src,i).applyMatrix3(inverse).normalize()
      for(let j=0;j<3;j++)data[i+j]=Math.round(127.5*(1+b.getComponent(j)))
      data[i+3]=Math.round(255*src[i+3])
    }
  }
  const bytes=Buffer.concat([Buffer.from(new Uint32Array(table).buffer),data])
  console.log(records.length,'primitives,',num,'vertices,',bytes.length,'bytes')
  writeFileSync('public/lighting/body.bin',bytes)
}finally{rmSync(dir,{recursive:true,force:true})}
