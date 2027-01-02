import assert from 'node:assert/strict'
import {MeshPhysicalMaterial,Texture,ShaderLib,Mesh,PlaneGeometry} from 'three'
import {classifyGround,groundRole,resetGround} from '../src/render/groundRoles.ts'
import type {TrackSurface} from '../src/track/surface.ts'
import sharp from 'sharp'
import {preparePavement,loadPavement} from '../src/render/pavement.ts'
import {applyMobileGround,mobileGrain} from '../src/render/mobileGround.ts'
import {applyAsphalt} from '../src/render/asphalt.ts'
import {meadowCards} from '../src/render/flora/terrain.ts'

const original=mobileGrain()
const maps={road:new Texture(),gravel:new Texture(),dispose(){}}
function shader(m:MeshPhysicalMaterial){
  const sh={...ShaderLib.physical,uniforms:{} as Record<string,{value:unknown}>}
  m.onBeforeCompile(sh as never,null as never)
  return sh
}
for(const [id,names] of Object.entries({
  spa:['asph-grv.001','asph_new.001'],
  silverstone:['asph.001'],
  marina:['11001Mtl_14'],
  bahrain:['Material_41.001_71','Material_41.001_93'],
  hungaroring:['drs_floor_a_01.001_56','drs_floor_a_01.001_76'],
  interlagos:['asph.001','line.003'],
  imola:['asphalt.001','asphalt_dark.001'],
  albertpark:['PAT_rolex.004_65'],
  shanghai:['advert_side_a_22'],
  yas:['tentrail_32'],
  magnycours:['TYREWALLD1.004_13'],
  montreal:['AsphaltMat','Asphalt02Mat','Asphalt03Mat'],
  sepang:['Sepang691Mtl_22'],
  redbull:['Acuredbullring1051Mtl.003_29','Acuredbullring1051Mtl.003_37'],
  monza:['asph.001','asph.002'],barcelona:['asph.001','asph.002'],
  nurburgring:['asph.003','asph_new.001','asph_mid.001','asph_old.001','asph_ext_new.001'],
})){
  for(const name of names)for(const low of [false,true]){
    const m=new MeshPhysicalMaterial({name,map:new Texture()})
    preparePavement(m,id)
    const color=m.color.clone()
    preparePavement(m,id)
    assert(m.color.equals(color)&&color.r>0&&color.r<1.2)
    assert(m.userData.pavement67>0&&m.userData.pavement67<.12)
    if(low)applyMobileGround(m,id,original,maps)
    else assert.equal(applyAsphalt(m,id,maps),'track')
    const {fragmentShader:frag,uniforms}=shader(m)
    assert.equal(uniforms[low?'uGrain47':'uAMic'].value,maps.road)
    assert.equal(frag.match(/const float ref67=/g)?.length,1)
    assert.equal(frag.match(/bed90=mineralBed90\(/g)?.length,1)
    assert.equal(frag.match(/roughnessFactor=mineralGloss90\(/g)?.length,1)
    assert.equal(frag.match(/texture2D\(uABrk,/g)?.length,1)
    assert.equal(frag.match(/=filledBed90\(/g)?.length,1)
    assert(frag.includes('roadWaterRoughness('))
    assert(m.customProgramCacheKey().includes('surface67'))
    const grid=id==='interlagos' && name==='line.003'
    assert.equal(frag.includes('float ink98='),grid)
    assert.equal(m.customProgramCacheKey().endsWith('|grid98'),grid)
    m.map!.dispose();m.dispose()
  }
}
for(const [id,name] of [['monza','asph.003'],['barcelona','asph-grv.002'],['redbull','Acuredbullring1051Mtl.003_36'],['nurburgring','lines.001'],['spa','asph.001']]){
  const m=new MeshPhysicalMaterial({name,map:new Texture()})
  preparePavement(m,id)
  assert.equal(m.userData.pavement67,undefined)
  assert.equal(m.color.r,1)
  m.map!.dispose();m.dispose()
}
// Classified props at road height must not receive the pavement shader.
const g=new PlaneGeometry(4,4,4,4).rotateX(-Math.PI/2)
let samples=0
const surface={D0:-8, ND:16, DS:1, wl:[6],wr:[6], sample(){
  samples++
  return {i:0,d:0,h:0,type:1}
}} as unknown as TrackSurface
for(const name of ['props.008','tarmac.001']){
  const m=new MeshPhysicalMaterial({name})
  const prop=name.startsWith('props')
  m.userData.w11_class=prop?'props':'road'
  classifyGround(new Mesh(g,m),surface,'test')
  assert.equal(groundRole('test',name),prop?null:'track')
  assert.equal(samples,prop?0:32)
  m.dispose()
}
resetGround('test')
g.dispose()
const groove=new MeshPhysicalMaterial({name:'groove.001',transparent:true,opacity:.8})
for(let i=0;i<2;i++)preparePavement(groove,'barcelona')
assert.equal(groove.opacity,.8*.48)
assert.equal(applyAsphalt(groove,'barcelona',maps),null)
const gravel=new MeshPhysicalMaterial({name:'GravelMat'})
applyMobileGround(gravel,'monza',original,maps)
assert.equal(shader(gravel).uniforms.uGrain47.value,maps.gravel)
assert(!shader(gravel).fragmentShader.includes('mineralBed90'))
for(const [id,name,src,match] of [
  ['redbull','sand_new','Acuredbullring1051Mtl.003_26','flint71'],
  ['spa','construction_dirt.001','construction_dirt.001','cover71'],
  ['spa','sand_new','sand_new',''],
]){
  const m=new MeshPhysicalMaterial({name})
  m.userData.w11_src=src
  applyMobileGround(m,id,original,maps)
  const frag=shader(m).fragmentShader
  assert(match?frag.includes(match):!frag.includes('source71'))
  m.dispose()
}
const tufts=new MeshPhysicalMaterial({map:new Texture(),alphaTest:.4})
for(let i=0;i<2;i++)meadowCards(tufts,true)
assert(tufts.userData.skipGroundBake&&tufts.alphaToCoverage)
assert.equal(shader(tufts).fragmentShader.match(/float tuft67/g)?.length,1)
assert(shader(tufts).fragmentShader.includes('nonPerturbedNormal=normal'))
tufts.map!.dispose();tufts.dispose()
assert.equal(await loadPavement('unknown',true,1),null)
for(const label of ['fine','worn','gravel'])for(const n of label==='gravel'?[256]:[256,512]){
  const img=sharp('public/assets/pavement67/'+label+'-'+n+'.png')
  const meta=await img.metadata()
  assert.equal(meta.width,n);assert.equal(meta.height,n);assert.equal(meta.channels,4)
  for(const c of (await img.stats()).channels)assert(Math.abs(c.mean-127.5)<5&&c.stdev>1)
}
console.log('OK · track and gravel maps, streamed tiles, decals, exclusion zones, both shader paths')
