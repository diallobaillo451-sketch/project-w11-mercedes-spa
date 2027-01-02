// W11_ASSETS=/path/to/site node tools/lighting/grid.mjs redbull 85 /path/to/scene.blend
// Editable inspection scene with embedded textures. Keeps the W11 hierarchy,
// source UVs and the full-resolution tiles. No dependency at game runtime.
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {unpartition} from '@gltf-transform/functions'
import {MeshoptDecoder} from 'meshoptimizer'
import {mkdtempSync,existsSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {CIRCUITS} from '../../src/core/circuit.ts'
import {TrackSurface,newSample} from '../../src/track/surface.ts'

const [id='redbull',station='85',file='W11-'+id+'.blend']=process.argv.slice(2)
const root=resolve(process.env.W11_ASSETS||'public'), circuit=CIRCUITS[id],target=resolve(file)
if(!circuit||!Number.isFinite(+station)||!target.endsWith('.blend')||existsSync(target))throw Error('Choose a circuit, distance and new .blend output')
const scene=join(root,circuit.sceneDir),track=join(root,circuit.trackDir)
const json=p=>JSON.parse(readFileSync(p))
const surface=new TrackSurface(json(join(track,'surface.json')),new Uint16Array(Uint8Array.from(readFileSync(join(track,'surface.bin'))).buffer))
const {x,z,tx,tz,i}=surface.centre(+station)
const {h,nx,ny,nz}=surface.sample(x,z,i,newSample())
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
  .setLogger(new Logger(Logger.Verbosity.ERROR))
await MeshoptDecoder.ready
const tmp=mkdtempSync(join(tmpdir(),'w11-grid-'))
async function unpack(input,name){
  const doc=await io.read(input),r=doc.getRoot()
  for(const ext of r.listExtensionsUsed())if(ext.extensionName==='EXT_meshopt_compression')ext.dispose()
  await doc.transform(unpartition())
  if(name==='W11')return io.write(join(tmp,name+'.glb'),doc)
  // Use one copy of each external tile texture in Blender.
  for(const [j,t] of r.listTextures().entries()){
    const src=t.getURI(),leaf=src.split('/').pop()
    t.setURI(src&&!src.startsWith('data:')?leaf:name+'-'+j+'.'+t.getMimeType().split('/')[1])
  }
  await io.write(join(tmp,name+'.gltf'),doc)
}
try{
  const tiles=json(join(scene,'tiles.json')).tiles
  for(const t of tiles){
    const orig=join(scene,t.file),lm=orig.replace('.gltf','_lm.gltf')
    await unpack(existsSync(lm)?lm:orig,t.id)
  }
  await unpack(join(root,'assets/w11_lh2020_high.glb'),'W11')
  writeFileSync(join(tmp,'stage.json'),JSON.stringify({
    id,target,tiles:tiles.map(t=>t.id),position:[x,-z,h],tangent:[tx,-tz,0],up:[nx,-nz,ny],
  }))
  execFileSync(process.env.BLENDER||'blender',['-b','--factory-startup','-t','2','--python-exit-code','1',
    '-P','tools/lighting/grid.py','--',tmp],{stdio:'inherit'})
}finally{rmSync(tmp,{recursive:true,force:true})}
