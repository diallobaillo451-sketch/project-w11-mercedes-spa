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
  barcelona: {tile:'fine',base:.106,samples:{'asph.001':.235,'asph.002':.235},rubber:.48},
  monza: {tile:'worn',base:.073,samples:{'asph.001':.235,'asph.002':.235},rubber:.88},
  redbull: {tile:'fine',base:.089,samples:{
    'Acuredbullring1051Mtl.003_29':.262,'Acuredbullring1051Mtl.003_37':.147,
  }},
  nurburgring: {tile:'worn',base:.084,samples:{
    'asph.003':.145,'asph_new.001':.145,'asph_mid.001':.115,
    'asph_old.001':.115,'asph_ext_new.001':.227,
  }},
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
    // Only the micro-surface tile. Keep the original track, paint and
    // brake marks at the profile's full anisotropy.
    tex.anisotropy=low?1:Math.min(anisotropy,2)
    return tex
  }
  const [road,gravel]=await Promise.all([load(recipe.tile).catch(()=>null),low?load('gravel').catch(()=>null):null])
  if(!road){gravel?.dispose();return null}
  return {road,gravel,dispose(){road.dispose();gravel?.dispose()}}
}
export type Pavement = Awaited<ReturnType<typeof loadPavement>>

export function preparePavement(m:T.MeshStandardMaterial,id:string) {
  const recipe=recipes[id],d=m.userData
  if(!recipe||d.pavement67||d.decal67)return
  if(m.transparent){
    // The exported tyre prints are already blended over the simulated rubber.
    // Keep their alpha pattern and avoid a second layer of simulated asphalt.
    if(recipe.rubber && /^groove\.\d+$/.test(m.name)){
      m.opacity*=recipe.rubber
      d.decal67=true
    }
    return
  }
  const mean=recipe.samples[m.name]
  if(!mean||m.alphaTest||m.normalMap||!m.map)return
  m.color.setScalar(recipe.base/mean)
  m.roughness=id==='monza' ? .86 : .83
  m.metalness=0
  d.pavement67=recipe.base
}

// The same shoulder on both paths. Preserve local contrast around mid-grey,
// roll off bright baked dust, and leave the downstream wear and water physical.
export function binder67(base:number,col:string) {
  return /* glsl */`{
    const float ref67=${base.toFixed(4)};
    float l67=dot(${col},vec3(.2126,.7152,.0722));
    float d67=l67-ref67;
    float tone67=ref67+.76*d67/(1.+abs(d67)*6.5);
    vec3 neutral67=vec3(1.02,1.,.959)*tone67+(${col}-l67)*.31;
    ${col}=mix(${col},max(neutral67,vec3(.006)),up);
  }`
}
