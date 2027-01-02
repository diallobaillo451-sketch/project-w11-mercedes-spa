import * as THREE from 'three'
import { newSample, type TrackSurface } from '../track/surface.ts'
import { pavement57, castWall57, aggregateNormal, stoneLight } from './routeSurface.ts'
import { reflectedRoad } from './roadReflection.ts'
import { roadFinish } from './roadFinish.ts'
import { matRole, probeGain } from './livery.ts'

/** Geometry-only interception and diffuse return, baked at 24 m intervals.
 * Open directions retain Three's current sky PMREM and weather. The sampler
 * replaces part of the incoming light, before the BRDF and planar water pass. */
export function routeLayout(length:number) {
  const count = Math.max(2,Math.round(length/24))
  return {count, width:16*98, height:76*Math.ceil(count/16)}
}

const common = /* glsl */ `
uniform sampler2D uPanorama57, uVisibility57, uFinish57;
uniform vec3 uFinishScale57;
uniform float uQuality57; // 0 = full, 1..3 = existing adaptive steps
uniform vec4 uAnchor57;
uniform vec4 uRoute57; // inverse length, probes, weather brightness, enabled
uniform vec2 uCarSD57;
uniform vec2 uAtlasStep57;
#ifdef SHELL89
  uniform float uPaintHeight89;
#endif

vec4 hit57(vec2 uv, float k) {
  vec2 origin = vec2(mod(k,16.)*98., floor(k/16.)*76.);
  vec4 p = textureLod(uPanorama57, (origin+uv)*uAtlasStep57,0.);
  return vec4(2.*p.rgb*p.rgb*p.a,p.a);
}
vec4 sector57(vec2 coord, vec3 w) {
  return mix(hit57(coord,w.x),hit57(coord,w.y),w.z);
}
vec3 local57(vec3 sky, vec3 n, vec3 v, float rough, float along, float power, float strength) {
  vec3 d = inverseTransformDirection(reflect(-v,n),viewMatrix);
  #ifdef SHELL89
    // The survey panoramas sit on the centre line 0.97 m above the road.
    // Interpolate at the actual nose/sidepod/wing station. Project the
    // horizon onto a local track-side plane, not onto the distant sky.
    vec3 at89=cameraPosition-vViewPosition*mat3(viewMatrix);
    vec2 delta89=at89.xz-uAnchor57.xy;
    vec2 across89=vec2(-uAnchor57.w,uAnchor57.z);
    float lateral89=clamp(uCarSD57.y+dot(delta89,across89),-9.,9.);
    float height89=clamp(at89.y-uPaintHeight89,-.97,.85);
    float side89=dot(d.xz,across89);
    float horizon89=(1.-smoothstep(.26,.65,abs(d.y)))*(1.-smoothstep(.12,.43,rough));
    float invDist89=abs(side89)/max(5.,15.-sign(side89)*lateral89);
    d=normalize(d+vec3(across89.x*lateral89,height89,across89.y*lateral89)*horizon89*invDist89);
  #endif
  vec2 uv = vec2(.5+atan(d.z,d.x+1.e-7)*.15915494,.5+asin(clamp(d.y,-1.,1.))*.31830989);
  float s = fract(along*uRoute57.x)*uRoute57.y;
  vec3 w = vec3(floor(s),mod(floor(s)+1.,uRoute57.y),smoothstep(0.,1.,fract(s)));
  vec2 sharpUV = vec2(1.) + uv*vec2(96.,48.);
  vec2 midUV = vec2(1.,51.) + uv*vec2(48.,24.);
  vec2 broadUV = vec2(51.,51.) + uv*vec2(24.,12.);
  vec4 p;
  #ifdef COMPACT_RIVAL60
    // One prefiltered band, still interpolate continuously along the lap.
    p = sector57(rough>.44 ? broadUV : rough>.205 ? midUV : sharpUV,w);
  #else
  if (rough <= .08) p = sector57(sharpUV,w);
  else if (rough >= .47) p = sector57(broadUV,w);
  else if (rough > .265) p = mix(sector57(midUV,w),sector57(broadUV,w),smoothstep(.265,.47,rough));
  else p = mix(sector57(sharpUV,w),sector57(midUV,w),smoothstep(.08,.265,rough));
  #endif
  // No second Fresnel term. Reduce directional contrast as the specular
  // footprint becomes hemispherical. Coverage remains continuous at lap zero.
  float a = strength*(1.-.55*smoothstep(.35,.91,rough))*uRoute57.w;
  vec3 incident57=sky*(1.-a*p.a) + a*uRoute57.z*power*p.rgb;
  #ifdef SHELL89
    // A clear finish reflects the strip of bright sky between trackside
    // structures. Preserve the measured silhouette of stands and trees,
    // softening it as the cover becomes overcast or the lacquer roughens.
    float spec98=(1.-smoothstep(.10,.39,rough))*uRoute57.w;
    float sky98=smoothstep(-.065,.12,d.y)*(1.-p.a);
    float band98=1.-smoothstep(.11,.68,abs(d.y));
    float clear98=smoothstep(.52,.98,uRoute57.z);
    float local98=dot(p.rgb,vec3(.2126,.7152,.0722));
    vec3 fill98=vec3(.85,.93,1.)*sky98*(.23+.82*band98);
    incident57+=spec98*uRoute57.z*(fill98*(.45+.55*clear98)
      + p.rgb*power*(.16+.48*smoothstep(.18,.65,local98)));
  #endif
  return incident57;
}
`

// A single sample shared by direct visibility, ambient sky and short-range contact.
// Track UVs remain unwrapped when computing gradients across the start line.
function lighting(road:boolean, mobile:boolean, lm:boolean, gain:number, night:boolean, track:boolean, paint:boolean) {
  const sd = road ? mobile ? 'vRoad52' : 'vASD' : paint ?
    'vec3(uCarSD57.x+dot(cameraPosition.xz-(vViewPosition*mat3(viewMatrix)).xz-uAnchor57.xy,uAnchor57.zw),uCarSD57.y,1.)' : 'vec3(uCarSD57,1.)'
  const coverage = road ? 'smoothstep(.66,.93,inverseTransformDirection(nonPerturbedNormal,viewMatrix).y)' : '1.'
  return /* glsl */ `
  {
    vec3 loc57 = ${sd};
    float valid57 = clamp(loc57.z,0.,1.)*(1.-smoothstep(9.,11.9,abs(loc57.y)))*${coverage}*uRoute57.w;
    vec2 uv57 = vec2(loc57.y/24.+.5,loc57.x*uRoute57.x);
    vec3 vis57 = mix(vec3(1.),texture2D(uVisibility57,uv57).rgb,valid57);
    ${!lm && !night ? `
    float shadow57 = mix(${road ? '.29' : '.50'},1.,vis57.g);
    reflectedLight.directDiffuse *= shadow57;
    reflectedLight.directSpecular *= shadow57;
    ` : ''}
    #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
      float occ57 = mix(1.,vis57.r,${lm ? '.14' : '.55'})*mix(1.,vis57.b,${lm ? '.08' : '.35'});
      iblIrradiance *= occ57;
      ${track && !night ? `
      // The visible cloud deck replaces the sun, but the PMREM still holds
      // the original clear-sky horizon. Only couple the missing, broad skylight
      // into a film of water. Local occluders and planar pools take precedence.
      float film57 = smoothstep(.08,1.35,${mobile ? 'waterMm' : 'aWmm'});
      float cloud57 = 1.-smoothstep(.52,.77,uRoute57.z);
      // Occluded sky is partly replaced by diffuse trackside return.
      // A sunlit bank facing the road is warmer than the open sky in
      // its shadow. Keep the existing contact channel and baked lightmaps.
      float shelter90=(1.-vis57.r)*vis57.b;
      float skyShade90=(1.-vis57.g)*vis57.r;
      float clear90=(1.-cloud57)*(1.-film57)*${lm?'.26':'1.'};
      iblIrradiance*=1.+clear90*(vec3(.17,.072,-.015)*shelter90+
        vec3(-.092,.003,.138)*skyShade90);
      float open57 = valid57*vis57.r*cloud57*film57;
      vec3 overcast57 = vec3(.34,.385,.43)*(.65+.35*film57);
      radiance = mix(radiance,max(radiance,overcast57),open57);
      ` : ''}
      float power57 = ${gain.toFixed(3)};
      float strength57 = valid57*${road ? '.84*(1.-smoothstep(65.,185.,length(vViewPosition)*(1.+uQuality57)))' : '.93'};
      // Retain the water and polished-metal lobes under sustained load.
      // Dry, broad surfaces can rely on the filtered sky at the last step.
      ${road ? 'if (uQuality57>2.5 && material.roughness>.5) strength57=0.;' : ''}
      if (strength57>.001) {
        radiance = local57(radiance,geometryNormal,geometryViewDir,material.roughness,loc57.x,power57,strength57);
        #ifdef USE_CLEARCOAT
          clearcoatRadiance = local57(clearcoatRadiance,geometryClearcoatNormal,geometryViewDir,material.clearcoatRoughness,loc57.x,power57,strength57);
        #endif
      }
      ${track?reflectedRoad(mobile,night):''}
      ${track?stoneLight:''}
    #endif
  }`
}

// Anchor reflections on short vertical surfaces along the local track tangent.
// The incidence is computed from the actual fragment, including in the mirrors.
// Only glossy window texels in a merged garage atlas receive a sharp lobe.
const facade = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
{
  vec3 worldPos = cameraPosition - vViewPosition*mat3(viewMatrix);
  vec2 rel = worldPos.xz-uAnchor57.xy;
  float nearby57 = 1.-smoothstep(24.,69.,length(rel));
  float reflect57 = (1.-smoothstep(.38,.62,material.roughness))*nearby57*uRoute57.w;
  if (uQuality57<1.5 && reflect57>.001) {
    float station = uCarSD57.x+dot(rel,uAnchor57.zw);
    radiance = local57(radiance,geometryNormal,geometryViewDir,material.roughness,station,1.,.84*reflect57);
  }
}
#endif
`

export async function lightingMap(url:string, signal:AbortSignal, vis:boolean, finish=false, resize?:ImageBitmapOptions) {
  const response = await fetch(url,{signal})
  if (!response.ok) throw Error(url+' '+response.status)
  const blob = await response.blob()
  const image = await createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none',...resize})
  if (signal.aborted) { image.close(); throw Error('aborted') }
  const t = new THREE.Texture(image)
  t.name = url
  t.colorSpace = THREE.NoColorSpace
  t.flipY = false
  if(finish) {
    t.wrapS=THREE.RepeatWrapping
    t.anisotropy=4
  }
  t.generateMipmaps = vis
  t.minFilter = vis ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  t.wrapT = vis ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  t.onUpdate = () => { image.close(); t.onUpdate=null }
  t.needsUpdate = true
  return t
}

/** Recovery on phones. One downsampled panorama atlas instead of re-rendering
 * the whole circuit in six directions every 150 m. Retain the HDR environment
 * in uncovered directions. The original atlas coordinates are normalised. */
export class CompactReflections {
  private readonly sample = newSample()
  readonly uniforms
  readonly bytes:number
  private readonly surface:TrackSurface
  private readonly night:boolean
  private readonly atlas:THREE.Texture
  constructor(surface:TrackSurface, night:boolean, atlas:THREE.Texture) {
    this.surface=surface;this.night=night;this.atlas=atlas
    const {count,width,height}=routeLayout(surface.length)
    const image=atlas.image as ImageBitmap
    this.bytes=image.width*image.height*4
    this.uniforms={
      uPanorama57:{value:atlas},
      uRoute57:{value:new THREE.Vector4(1/surface.length,count,1,1)},
      uCarSD57:{value:new THREE.Vector2()},
      uAtlasStep57:{value:new THREE.Vector2(1/width,1/height)},
    }
  }
  static async load(id:string,surface:TrackSurface,night:boolean,signal:AbortSignal){
    const {width,height}=routeLayout(surface.length)
    const tex=await lightingMap('./lighting/'+id+'.webp',signal,false,false,{
      resizeWidth:width/2,resizeHeight:height/2,resizeQuality:'low'
    })
    if(tex.image.width!==width/2 || tex.image.height!==height/2) {
      tex.image.close();tex.dispose()
      return null
    }
    return new CompactReflections(surface,night,tex)
  }
  setStudio(active:boolean){this.uniforms.uRoute57.value.w=active?0:1}
  update(position:THREE.Vector3,cloud:number){
    const s=this.surface.sample(position.x,position.z,this.sample.i,this.sample)
    this.uniforms.uCarSD57.value.set(s.s,s.d)
    this.uniforms.uRoute57.value.z=this.night ? .82 : 1-.56*THREE.MathUtils.clamp(cloud,0,1)
  }
  patch(m:THREE.MeshStandardMaterial) {
    const role=matRole(m.name)
    if (m.transparent || m.userData.route57 || !['paint','carbon','glass','hub'].includes(role))return
    const prev=m.onBeforeCompile,key=m.customProgramCacheKey(),gain=(probeGain(m.name)*.83).toFixed(3)
    m.onBeforeCompile=(sh,r)=>{
      prev.call(m,sh,r)
      Object.assign(sh.uniforms,this.uniforms)
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n#define COMPACT_RIVAL60\n'+common)
        .replace('#include <lights_fragment_maps>',`#include <lights_fragment_maps>
          #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          if(uRoute57.w>.5) {
            #ifdef USE_CLEARCOAT
              clearcoatRadiance=local57(clearcoatRadiance,geometryClearcoatNormal,geometryViewDir,material.clearcoatRoughness,uCarSD57.x,${gain},.91);
            #else
              radiance=local57(radiance,geometryNormal,geometryViewDir,material.roughness,uCarSD57.x,${gain},.84);
            #endif
          }
          #endif`)
    }
    m.customProgramCacheKey=()=>key+'|local81:'+gain
    m.userData.route57=role
    m.needsUpdate=true
  }
  dispose(){
    if(this.atlas.onUpdate)(this.atlas.image as ImageBitmap).close()
    this.atlas.dispose()
  }
}

export class RouteLighting {
  readonly uniforms
  private readonly baseBytes:number
  private readonly circuit:string
  private sideAbort?:AbortController
  private sideReady=0
  private sideRetryAt=0
  private sideAttempts=0
  get bytes(){return this.baseBytes+(this.uniforms.uSides58.value?Math.ceil(128*4096*4*4/3):0)}
  private readonly sample = newSample()
  private readonly night:boolean
  private readonly surface:TrackSurface
  constructor(surface:TrackSurface,night:boolean,panorama:THREE.Texture,vis:THREE.Texture,finish:THREE.Texture,id:string) {
    const {count,width,height} = routeLayout(surface.length)
    this.surface=surface
    this.night=night
    this.circuit=id
    this.baseBytes=width*height*4 + Math.ceil((64*4096+512*768)*4*4/3)
    const [frequency,roughness]=roadFinish(id)
    const cycles=frequency*surface.length/24
    this.uniforms = {
      uQuality57:{value:0},
      uPaintHeight89:{value:.97},
      uSides58:{value:null as THREE.Texture|null},
      uSideBlend58:{value:0},
      uAnchor57:{value:new THREE.Vector4()},
      uFinish57:{value:finish},
      uFinishScale57:{value:new THREE.Vector3(Math.max(1,Math.round(cycles)),Math.max(1,Math.round(cycles*.43)),roughness)},
      uPanorama57:{value:panorama}, uVisibility57:{value:vis},
      uRoute57:{value:new THREE.Vector4(1/surface.length,count,1,1)},
      uCarSD57:{value:new THREE.Vector2()},
      uAtlasStep57:{value:new THREE.Vector2(1/width,1/height)},
    }
  }
  static async load(id:string,surf:TrackSurface,night:boolean,signal:AbortSignal) {
    const [a,b,c]=await Promise.allSettled([
      lightingMap('./lighting/'+id+'.webp',signal,false),
      lightingMap('./lighting/'+id+'-vis.webp',signal,true),
      lightingMap('./lighting/pavement.webp',signal,true,true)
    ])
    if (a.status==='fulfilled' && b.status==='fulfilled' && c.status==='fulfilled') {
      const {width,height}=routeLayout(surf.length)
      if(a.value.image.width===width && a.value.image.height===height && b.value.image.width===64 && b.value.image.height===4096 &&
        c.value.image.width===512 && c.value.image.height===768)
        return new RouteLighting(surf,night,a.value,b.value,c.value,id)
    }
    for(const result of [a,b,c]) if(result.status==='fulfilled') { result.value.image.close(); result.value.dispose() }
    throw Error('atlas incomplet ou incompatible')
  }
  // No fetch, allocation or extra pass on a dry start. Keep angular IBL if
  // offline, interrupted during a track switch or missing the optional file.
  private async loadSides() {
    const abort=this.sideAbort=new AbortController()
    // Loading is asynchronous. A long first frame must never cancel an
    // otherwise healthy decode. Track teardown is the cancellation boundary.
    this.sideAttempts++
    try{
      const t=await lightingMap('./lighting/'+this.circuit+'-sides.webp',abort.signal,true)
      if(abort.signal.aborted || t.image.width!==128 || t.image.height!==4096){
        t.image.close()
        t.dispose()
        return
      }
      this.uniforms.uSides58.value=t
      this.sideReady=performance.now()
    }catch{
      if(!abort.signal.aborted && this.sideAttempts<2) {
        this.sideRetryAt=performance.now()+15000
        this.sideAbort=undefined
      }
    }
  }
  prepareWet(wetness:number,fxLevel:number) {
    if(wetness>.16 && fxLevel<2 && !this.sideAbort && performance.now()>=this.sideRetryAt)
      void this.loadSides()
  }
  update(position:THREE.Vector3,cloud:number,fxLevel:number,wetness=0) {
    this.prepareWet(wetness,fxLevel)
    if(this.sideReady) this.uniforms.uSideBlend58.value=Math.min(1,(performance.now()-this.sideReady)/350)
    this.uniforms.uQuality57.value=fxLevel
    const sm=this.surface.sample(position.x,position.z,this.sample.i,this.sample)
    this.uniforms.uCarSD57.value.set(sm.s,sm.d)
    this.uniforms.uPaintHeight89.value=sm.h+.97
    this.uniforms.uAnchor57.value.set(position.x,position.z,this.surface.tx[sm.i],this.surface.tz[sm.i])
    this.uniforms.uRoute57.value.z = this.night ? .82 : 1-.56*THREE.MathUtils.clamp(cloud,0,1)
  }
  setStudio(active:boolean) { this.uniforms.uRoute57.value.w=active?0:1 }
  patch(m:THREE.MeshStandardMaterial,road=false) {
    if (!m.isMeshStandardMaterial || m.userData.route57 || m.transparent) return
    const mobile=!!m.userData.mobileGround
    const role=road ? (m.userData.asph || m.userData.mobileGround) : matRole(m.name)
    if (road ? !['track','kerb'].includes(role) : !['paint','carbon','hub','glass','tyre'].includes(role)) return
    if (road && role==='track') {
      // Some source glTFs have a Fresnel multiplier of 0.047 even at grazing incidence.
      const p=m as THREE.MeshPhysicalMaterial
      if (p.isMeshPhysicalMaterial && !p.specularIntensityMap) p.specularIntensity=Math.max(p.specularIntensity,.83)
    }
    const prev=m.onBeforeCompile,key=m.customProgramCacheKey(),lm=!!m.userData.lm
    const gain=road ? .85 : probeGain(m.name)*.83
    const surface=road && role==='track' ? pavement57(mobile,!!m.userData.pavement67) : ''
    const extra=surface?'\nuniform sampler2D uSides58; uniform float uSideBlend58;':''
    const body=lighting(road,mobile,lm,gain,this.night,role==='track',role==='paint')
    m.onBeforeCompile=(sh,r)=>{
      prev.call(m,sh,r)
      if (surface) sh.fragmentShader=sh.fragmentShader
        .replace('#include <normal_fragment_begin>',surface+'\n#include <normal_fragment_begin>')
        .replace('#include <lights_physical_fragment>',aggregateNormal+`
          #include <lights_physical_fragment>
          #ifdef USE_DIFFUSE_ROUGHNESS
            material.diffuseRoughness *= diffuseSpread58;
          #endif`)
      Object.assign(sh.uniforms,this.uniforms)
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+(role==='paint'?'#define SHELL89\n':'')+common+extra)
        .replace('#include <lights_fragment_maps>','#include <lights_fragment_maps>\n'+body)
    }
    m.customProgramCacheKey=()=>key+'|route57:'+role+':'+Number(mobile)+':'+Number(lm)+':'+Number(this.night)+':'+gain
    m.userData.route57=role
    m.needsUpdate=true
  }
  /** A shared team material can appear on both cars in one draw list. Project
   * the fragment onto the local straight, fading to the world-space volume
   * before the track tangent becomes unreliable through a corner. */
  patchRival(m:THREE.MeshStandardMaterial,compact=false) {
    const role=matRole(m.name)
    if(m.transparent || m.userData.route57 || !['paint','carbon','glass','hub'].includes(role))return
    const prev=m.onBeforeCompile,key=m.customProgramCacheKey()
    const gain=probeGain(m.name)*.83
    m.onBeforeCompile=(sh,r)=>{
      prev.call(m,sh,r)
      Object.assign(sh.uniforms,this.uniforms)
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+(compact?'#define COMPACT_RIVAL60\n':'')+(role==='paint'?'#define SHELL89\n':'')+common)
        .replace('#include <lights_fragment_maps>',`#include <lights_fragment_maps>
          #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          {
            vec3 world59=cameraPosition-vViewPosition*mat3(viewMatrix);
            vec2 rel59=world59.xz-uAnchor57.xy;
            float radius59=max(length(rel59),length(vViewPosition));
            float weight59=(1.-smoothstep(14.,42.,radius59*(1.+uQuality57*.6)))*uRoute57.w;
            if(weight59>.001 && uQuality57<2.5) {
              float along59=uCarSD57.x+dot(rel59,uAnchor57.zw);
              radiance=local57(radiance,geometryNormal,geometryViewDir,material.roughness,along59,${gain.toFixed(3)},.88*weight59);
              #ifdef USE_CLEARCOAT
                clearcoatRadiance=local57(clearcoatRadiance,geometryClearcoatNormal,geometryViewDir,material.clearcoatRoughness,along59,${gain.toFixed(3)},.92*weight59);
              #endif
            }
          }
          #endif`)
    }
    m.customProgramCacheKey=()=>key+'|rival60:'+role+':'+Number(compact)
    m.userData.route57=role
    m.needsUpdate=true
  }
  patchStructure(m:THREE.MeshStandardMaterial) {
    const finish=m.userData.finish52 || m.userData.finish
    if (!m.isMeshStandardMaterial || !finish || m.userData.route57 || m.userData.mobileGround || m.userData.asph || m.alphaTest) return
    const wall=finish==='concrete' && m.userData.wetg && !m.normalMap && !m.userData.detail
    if (!wall && !['glass','suite','garage','cladding','steel'].includes(finish)) return
    const prev=m.onBeforeCompile,key=m.customProgramCacheKey()
    m.onBeforeCompile=(sh,r)=>{
      prev.call(m,sh,r)
      Object.assign(sh.uniforms,this.uniforms)
      if (wall) {
        sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D uFinish57;')
          .replace('#include <lights_physical_fragment>',castWall57+'\n#include <lights_physical_fragment>')
      } else {
        sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+common)
          .replace('#include <lights_fragment_maps>','#include <lights_fragment_maps>\n'+facade)
      }
    }
    m.customProgramCacheKey=()=>key+(wall?'|cast57':'|building57')
    m.userData.route57=finish
    m.needsUpdate=true
  }
  dispose(){
    this.sideAbort?.abort()
    this.sideRetryAt=Infinity
    const side=this.uniforms.uSides58.value
    if(side) {
      const bitmap=side.image as ImageBitmap
      bitmap.close()
      side.dispose()
      this.uniforms.uSides58.value=null
    }
    for(const t of [this.uniforms.uPanorama57.value,this.uniforms.uVisibility57.value,this.uniforms.uFinish57.value]){
      const image=t.image as ImageBitmap | null
      image?.close?.()
      t.dispose()
    }
  }
}
