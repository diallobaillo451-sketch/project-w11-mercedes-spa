// W11_ASSETS=/path/to/site node tools/lighting/stage.mjs [cars redbull spa ...]
// Meshopt and KTX2 cannot be read directly by Blender's stock glTF importer.
// Decode once, in the same primitive order as GLTFLoader. No GLB is rewritten.
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'
import {Matrix4,Vector3,Matrix3} from 'three'
import {closeSync,existsSync,mkdirSync,mkdtempSync,openSync,readFileSync,rmSync,writeFileSync,writeSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {gzipSync} from 'node:zlib'
import {CIRCUITS} from '../../src/core/circuit.ts'
import {fieldTeams} from '../../src/render/fieldOcclusion.ts'

const src=resolve(process.env.W11_ASSETS||'public'), out=resolve('public/lighting/relief71')
const tmp=mkdtempSync(join(tmpdir(),'w11-stage-'))
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
  .setLogger(new Logger(Logger.Verbosity.ERROR))
await MeshoptDecoder.ready
const excluded=/skybox|skydome|groove|shadow|skidmark|waterplane|cloud|horizon|tree|bush|leaf|leaves|people|crowd|spectat|forest|wire|fence|netting/i
const paving=/asph|road|tarmac|groove|grass|gravel|terrain|sand|marking|dirt|ground|paintline|runoff|kerb|curb|decal|grvl|racingline/i
async function geometry(file,tile,fd,parts,car){
  const scene=(await io.read(file)).getRoot()
  const meshes=scene.listMeshes(),seen=new Map()
  const p=new Vector3(), v=[]
  for(const node of scene.listNodes()){
    const mesh=node.getMesh()
    if(!mesh)continue
    const m=new Matrix4().fromArray(node.getWorldMatrix()), n=new Matrix3().getNormalMatrix(m)
    for(const [j,prim] of mesh.listPrimitives().entries()){
      if(prim.getMode()!==4)continue
      const a=prim.getAttribute('POSITION'),normal=prim.getAttribute('NORMAL'),idx=prim.getIndices()
      // Several Yas tiles retain empty indexed primitives in the export.
      if(!a || (idx?.getCount()??a.getCount())<3)continue
      const mt=prim.getMaterial(),label=mt?.getName()||'default'
      const name=label+' '+(mt?.getExtras().w11_class||'')
      // Skinned suit/gloves are in the bind pose, below the car until posed.
      const solid=!node.getSkin() && mt?.getAlphaMode()!=='BLEND' && !excluded.test(name) && (car || mt?.getAlphaMode()!=='MASK')
      const pos=new Float32Array(3*a.getCount()),norm=new Float32Array(pos.length)
      for(let i=0;i<a.getCount();i++){
        p.fromArray(a.getElement(i,v)).applyMatrix4(m).toArray(pos,3*i)
        if(normal)p.fromArray(normal.getElement(i,v)).applyNormalMatrix(n).toArray(norm,3*i)
      }
      const indices=idx?Uint32Array.from(idx.getArray()):Uint32Array.from({length:a.getCount()},(_,i)=>i)
      const part={tile,mesh:meshes.indexOf(mesh),prim:j,label,base:mt?.getBaseColorFactor()??[.6,.6,.6,1],
        count:a.getCount(),faces:indices.length/3,solid,receive:!car&&solid&&!!normal&&!paving.test(name)&&!seen.has(prim)}
      if(seen.has(prim))seen.get(prim).receive=false
      seen.set(prim,part)
      parts.push(part)
      writeSync(fd,pos);writeSync(fd,norm);writeSync(fd,indices)
    }
  }
}

async function stage(id,car){
  const parts=[],fd=openSync(join(tmp,'geometry'),'w')
  try {
    if(car)await geometry(join(src,id==='mercedes'?'assets/w11_lh2020_high.glb':'cars/'+id+'_hi.glb'),id,fd,parts,true)
    else {
      const dir=join(src,CIRCUITS[id].sceneDir)
      for(const tile of JSON.parse(readFileSync(join(dir,'tiles.json'))).tiles){
        const f=join(dir,tile.file), lm=f.replace('.gltf','_lm.gltf')
        await geometry(existsSync(lm)?lm:f,tile.id,fd,parts,false)
      }
    }
  }finally{closeSync(fd)}
  writeFileSync(join(tmp,'model.json'),JSON.stringify({id,car,parts}))
  execFileSync(process.env.BLENDER||'blender',['-b','--factory-startup','-t','2','--python-exit-code','1',
    '-P','tools/lighting/stage.py','--',tmp],{stdio:'inherit'})
  const result=readFileSync(join(tmp,'result'))
  if(car)return result
  const pack=gzipSync(result,{level:8})
  writeFileSync(join(out,id+'.bin'),pack)
  console.log(id,pack.length,'bytes')
}
try{
  mkdirSync(out,{recursive:true})
  const args=process.argv.slice(2)
  for(const id of args.length?args:['cars',...Object.keys(CIRCUITS)]){
    if(id==='cars'){
      const data=[]
      for(const team of fieldTeams)data.push(await stage(team,true))
      writeFileSync(join(out,'formation.bin'),gzipSync(Buffer.concat(data),{level:8}))
    }else if(CIRCUITS[id])await stage(id,false)
    else throw Error('Unknown circuit '+id)
  }
}finally{rmSync(tmp,{recursive:true,force:true})}
