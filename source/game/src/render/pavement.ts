import * as T from 'three'

// Linear reflectance of each source, before glTF factors or legacy exposure fixes.
// Match only the road layers inspected in the tiles. In particular asph.003 at
// Monza is pit concrete, asph-grv at Barcelona is runoff and _36 is a service road.
type Recipe = {
  tile: 'fine' | 'worn'
  base: number
  samples: Record<string,number>
  rubber?: number
}
const recipes: Record<string,Recipe> = {
  spa: {tile:'worn',base:0.078,samples:{'asph-grv.001':0.219,'asph_new.001':0.067},rubber:0.47},
  silverstone: {tile:'worn',base:0.091,samples:{'asph.001':0.15}},
  marina: {tile:'fine',base:0.108,samples:{'11001Mtl_14':0.259}},
  bahrain: {tile:'fine',base:0.115,samples:{'Material_41.001_71':0.262,'Material_41.001_93':0.427}},
  hungaroring: {tile:'worn',base:0.093,samples:{'drs_floor_a_01.001_56':0.24,'drs_floor_a_01.001_76':0.259}},
  interlagos: {tile:'worn',base:0.098,rubber:.41,samples:{'asph.001':0.281,'line.003':.16}},
  imola: {tile:'fine',base:0.079,samples:{'asphalt.001':0.08,'asphalt_dark.001':0.08}},
  albertpark: {tile:'fine',base:0.088,samples:{'PAT_rolex.004_65':0.127}},
  shanghai: {tile:'fine',base:0.092,samples:{'advert_side_a_22':0.128}},
  yas: {tile:'fine',base:0.109,samples:{'tentrail_32':0.127}},
  magnycours: {tile:'worn',base:0.089,samples:{'TYREWALLD1.004_13':0.125}},
  montreal: {tile:'worn',base:0.094,samples:{'AsphaltMat':0.186,'Asphalt02Mat':0.211,'Asphalt03Mat':0.186}},
  sepang: {tile:'fine',base:0.094,samples:{'Sepang691Mtl_22':0.222}},
  barcelona: {tile:'fine',base:.106,samples:{'asph.001':.235,'asph.002':.235},rubber:.48},
  monza: {tile:'worn',base:.073,samples:{'asph.001':.235,'asph.002':.235},rubber:.54},
  redbull: {tile:'fine',base:.089,samples:{
    'Acuredbullring1051Mtl.003_29':.262,'Acuredbullring1051Mtl.003_37':.147,
  }},
  nurburgring: {tile:'worn',base:.084,samples:{
    'asph.003':.145,'asph_new.001':.145,'asph_mid.001':.115,
    'asph_old.001':.115,'asph_ext_new.001':.227,
  }},
}

export function surveyedRoad(id:string,name:string) {
  return Object.hasOwn(recipes[id]?.samples??{},name)
}

export async function loadPavement(id:string,low:boolean,anisotropy:number) {
  const recipe=recipes[id]
  if(!recipe)return null
  const size=low?256:512
  async function load(tile:string) {
    const tex=await new T.TextureLoader().loadAsync('./assets/pavement67/'+tile+'-'+size+'.png')
    tex.name='pavement67_'+tile
    // RG = projected slope, B = roughness, A = relative diffuse with pore AO.
    tex.colorSpace=T.NoColorSpace
    tex.flipY=false
    tex.wrapS=tex.wrapT=T.RepeatWrapping
    tex.anisotropy=tile==='gravel'?1:anisotropy
    tex.generateMipmaps=true
    tex.minFilter=T.LinearMipmapLinearFilter
    return tex
  }
  const [road,gravel]=await Promise.all([load(recipe.tile).catch(()=>null),low?load('gravel').catch(()=>null):null])
  if(!road){gravel?.dispose();return null}
  return {road,gravel,dispose(){road.dispose();gravel?.dispose()}}
}
export type Pavement = Awaited<ReturnType<typeof loadPavement>>

// For the packed scans only. Both renderers decode the same (linear)
// displacement/albedo and roughness signals. Resolve exposed tips and
// cavities together so the diffuse, normal and GGX responses stay registered.
export const mineralBed = /* glsl */ `
vec3 bed90;
vec3 mineralBed90(float albedo,float rough,float pores,float footprint,float wear,float dry){
  float micro=1.-smoothstep(.007,.067,footprint);
  float meso=1.-smoothstep(.035,.21,footprint);
  float height=clamp((albedo-.62*rough)*micro+.47*pores*meso,-.42,.42);
  float pore=smoothstep(.012,.31,-height)*dry*(1.-.53*wear);
  float peak=smoothstep(.028,.28,height)*dry;
  return vec3(height*dry,pore,peak);
}
vec3 mineralDiffuse90(vec3 c,vec3 bed){
  return c*(1.+bed.x*.32-.21*bed.y+.05*bed.z);
}
float mineralGloss90(float r,vec3 bed,float wear){
  // Keep the unresolved binder lobe. A polished tip is a dielectric
  // rough surface, never a mirror. A full water film uses its own BRDF.
  float tips=mix(.45,.32,wear);
  return mix(mix(r,max(r,.87),bed.y*.74),min(r,tips),bed.z*(.57+.32*wear));
}`

/** Only blended road decals surveyed in the source glTFs. Opaque meshes
 * with a similar name can actually carry the base road. */
export function finishTyreDecal(m:T.MeshStandardMaterial,id:string) {
  if(!m.transparent || m.userData.decal67)return
  const groove=/^groove(?:[123]|_custom)?\.\d+$/.test(m.name)
  const montreal=id==='montreal' && m.name==='groove_01'
  if(!groove && !montreal)return
  m.opacity*=recipes[id]?.rubber??.52
  m.depthWrite=false
  m.metalness=0
  m.roughness=.86
  m.userData.decal67=true
}

export function preparePavement(m:T.MeshStandardMaterial,id:string) {
  const recipe=recipes[id],d=m.userData
  if(!recipe||d.pavement67||d.decal67)return
  if(m.transparent)return finishTyreDecal(m,id)
  const mean=recipe.samples[m.name]
  if(!mean||m.alphaTest||m.normalMap||!m.map)return
  m.color.setScalar(recipe.base/mean)
  m.roughness=id==='monza' ? .86 : .83
  m.metalness=0
  d.pavement67=recipe.base
  if(id==='interlagos' && m.name==='line.003')d.grid98=true
}

// The same shoulder on both paths. Preserve local contrast around mid-grey,
// roll off bright baked dust, and leave the downstream wear and water physical.
export function binder67(base:number,col:string,grid=false) {
  return /* glsl */`{
    const float ref67=${base.toFixed(4)};
    float l67=dot(${col},vec3(.2126,.7152,.0722));
    float d67=l67-ref67;
    // Keep baked mottling subordinate to the measured grain, tyre film
    // and aggregate normals. The source's warm dust is not a coating.
    float tone67=ref67+.34*d67/(1.+abs(d67)*9.);
    vec3 neutral67=vec3(1.013,1.,.981)*tone67+(${col}-l67)*.18;
    ${grid?`// White boxes and yellow stop marks are baked into the diffuse.
    // Keep their original coverage, including the filtered edges.
    float ink98=smoothstep(.121,.24,max(${col}.r,${col}.g));
    neutral67=mix(neutral67,${col}*1.14,ink98);`:''}
    ${col}=mix(${col},max(neutral67,vec3(.006)),up);
  }`
}
