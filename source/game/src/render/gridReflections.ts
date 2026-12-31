import { Color, Vector3, Vector4, ClampToEdgeWrapping, SRGBColorSpace, type Texture } from 'three'
import { DEFAULT_ANCHORS, type RearAnchors } from './rearLightUnit.ts'
import type { Camera, MeshStandardMaterial, Object3D, Scene } from 'three'
import { teamAccent } from '../data/drivers.ts'
import { matRole } from './livery.ts'

import { fieldTeams } from './fieldOcclusion.ts'
import { lightingMap } from './routeLighting.ts'
import { vehicleImage } from './vehicleImage.ts'

/** Face the ray in the neighbour's local frame, including banking and
 * suspension pitch. Atlas layout is shared with tools/lighting/reflectionAtlas.
 * Coordinates are metres around the contact plane, not normalized car UVs. */
const reflected=/* glsl */`
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
if(uCount60>0 && dot(vViewPosition,vViewPosition)<900.) {
  vec3 world63=cameraPosition-vViewPosition*mat3(viewMatrix);
  vec3 n63=inverseTransformDirection(geometryNormal,viewMatrix);
  vec3 ray63=inverseTransformDirection(reflect(-geometryViewDir,geometryNormal),viewMatrix);
  float rough63=material.roughness;
  #ifdef USE_CLEARCOAT
    rough63=material.clearcoatRoughness;
    ray63=inverseTransformDirection(reflect(-geometryViewDir,geometryClearcoatNormal),viewMatrix);
  #endif
  float near63=14., cover63=0.;
  vec3 light63=vec3(0.), transfer63=vec3(1.);
  for(int i=0;i<GRID60;i++){
    if(i>=uCount60)break;
    vec3 rel=world63-uPose60[i].xyz;
    if(dot(rel,rel)>225.)continue;
    vec4 right63=uRight63[i];
    vec3 back63=uBack63[i].xyz;
    mat3 basis=mat3(right63.xyz,cross(back63,right63.xyz),back63);
    vec3 o=rel*basis;
    if(abs(o.x)<1.14 && abs(o.z)<3.12)continue;

    // A close sidepod blocks ambient light and returns some of its own
    // colour. The response is strongest at axle height on the facing panel.
    vec3 offset=clamp(o,vec3(-.72,.1,-2.),vec3(.72,.72,2.))-o;
    float r2=dot(offset,offset);
    if(r2<9.) {
      float viewFactor=clamp(dot(n63*basis,offset)*inversesqrt(.03+r2),0.,1.)*
        (1.-smoothstep(.3,9.,r2))/(1.+1.8*r2);
      transfer63*=1.-viewFactor*(.50-.29*uTint60[i].rgb);
    }
    float along91=-dot(ray63,rel);
    if(along91<=0. || dot(rel,rel)-along91*along91>7.5)continue;
    vec3 d=ray63*basis;
    // Slabs of the body and wings. A single filtered sample at the entry
    // face resolves the livery, wing cutouts and the gaps behind the tyres.
    vec2 inv63=1./mix(min(d.xz,vec2(-.0001)),max(d.xz,vec2(.0001)),step(vec2(0.),d.xz));
    vec2 center=-o.xz*inv63;
    vec2 span=vec2(.78,2.28)*abs(inv63);
    vec2 entry=center-span;
    float t=max(entry.x,entry.y);
    if(t<=0. || t>=near63 || t>min(center.x+span.x,center.y+span.y))continue;
    vec3 p=o+d*t;
    if(p.y<-.21 || p.y>1.24)continue;
    bool flank=entry.x>=entry.y;
    float x=flank ? (d.x<0. ? 96.-30.*p.z : 288.+30.*p.z)
                  : (d.z<0. ? 432.+30.*p.x : 528.-30.*p.x);
    vec2 uv=vec2(x,48.*max(right63.w,0.)+clamp(39.-30.*p.y,4.,44.))/vec2(576.,480.);
    float footprint=max(1.,t*rough63*rough63*20.);
    vec4 hit=vec4(uTint60[i].rgb,.52);
    if(uAtlasReady63 && right63.w>=0.) {
      hit=textureLod(uGrid63,uv,min(3.,log2(footprint)));
    }
    float mask=hit.a*(1.-smoothstep(5.,14.,t))*(1.-smoothstep(6.,23.,footprint));
    if(mask<.008)continue;
    float energy=dot(iblIrradiance*.23+radiance*.38,vec3(.2126,.7152,.0722));
    light63=(hit.rgb+.012)*energy;
    cover63=mask;
    near63=t;
  }
  float fade63=1.-smoothstep(17.,30.,length(vViewPosition));
  iblIrradiance*=mix(vec3(1.),transfer63,fade63);
  cover63*=fade63;
  radiance=mix(radiance,light63,cover63*(1.-smoothstep(.23,.66,material.roughness)));
  #ifdef USE_CLEARCOAT
    clearcoatRadiance=mix(clearcoatRadiance,light63,cover63);
  #endif
}
#endif`

const capacity=5
const vectors=()=>Array.from({length:capacity},()=>new Vector4())
const colours=new Map<string,Color>()
function tint(team:string) {
  let c=colours.get(team)
  if(!c) {
    c=new Color(team==='redbull'?'#222f5c':team==='w11'||team==='mercedes'?'#475357':teamAccent(team))
    colours.set(team,c)
  }
  return c
}

export function appleDevice(ua:string,platform:string,touch:number,gpu:string) {
  return /iPhone|iPod|iPad/.test(ua) || (platform==='MacIntel' && touch>1) || /Apple (?:GPU|[AM]\d+)/i.test(gpu)
}

export class GridReflections {
  readonly uniforms={uReceivers75:{value:0},uPose60:{value:vectors()},uTint60:{value:vectors()},uCount60:{value:0},
    uRight63:{value:vectors()},uBack63:{value:vectors()},
    uGrid63:{value:null as Texture|null},uAtlasReady63:{value:false}}
  private readonly chosen:Object3D[]=[]
  private readonly previous:Object3D[]=[]
  private readonly forward=new Vector3()
  private readonly distances=new Float32Array(capacity+1)
  // The bonnet blocks the player's own reflection on the road in an
  // onboard view. Keep it in the paint and glazing sets for side-by-side cars.
  readonly road={uPose60:{value:vectors()},uRight63:{value:vectors()},uBack63:{value:vectors()},uRear91:{value:vectors()}}
  private readonly rear={value:vectors()}
  private size(limit:number){
    for(const u of [this.uniforms,this.road]){
      u.uPose60.value.length=u.uRight63.value.length=u.uBack63.value.length=limit
    }
    this.uniforms.uTint60.value.length=this.rear.value.length=this.road.uRear91.value.length=limit
  }
  private readonly patched=new WeakSet<MeshStandardMaterial>()
  private field?:Object3D
  limit=capacity
  get bytes() {
    // Includes mipmaps. ImageBitmap dimensions are gone after upload.
    return this.uniforms.uAtlasReady63.value ? 576*48*fieldTeams.length*4*4/3 : 0
  }
  async load(signal: AbortSignal) {
    const tex=await lightingMap('./lighting/grid63.webp',signal,true)
    if(signal.aborted || tex.image.width!==576 || tex.image.height!==48*fieldTeams.length) {
      tex.image.close()
      tex.dispose()
      return
    }
    tex.colorSpace=SRGBColorSpace
    tex.wrapT=ClampToEdgeWrapping
    this.uniforms.uGrid63.value=tex
    this.uniforms.uAtlasReady63.value=true
  }
  dispose() {
    const tex=this.uniforms.uGrid63.value
    if(tex?.onUpdate)(tex.image as ImageBitmap).close()
    tex?.dispose()
    this.uniforms.uGrid63.value=null
    this.uniforms.uAtlasReady63.value=false
  }
  private receivers=false
  patchReceiver(m:MeshStandardMaterial, kind:'compact'|'road'|'window') {
    if(!this.limit || this.patched.has(m) || !m.isMeshStandardMaterial)return
    this.receivers=true
    const limit=this.limit,prior=m.onBeforeCompile,key=m.customProgramCacheKey()
    this.size(limit)
    m.onBeforeCompile=(sh,r)=>{
      prior.call(m,sh,r)
      Object.assign(sh.uniforms,this.uniforms,kind==='window'?{uRear91:this.rear}:this.road)
      // Route panorama and, if enabled, the local planar pass are already
      // resolved here. Do not write to the PMREM or mix a second Fresnel.
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
        #define GRID60 ${limit}
        uniform int uReceivers75;
        uniform vec4 uRear91[GRID60];
        uniform vec4 uPose60[GRID60],uRight63[GRID60],uBack63[GRID60];
        uniform sampler2D uGrid63;
        uniform bool uAtlasReady63;`)
        .replace('#include <lights_fragment_end>',vehicleImage(kind)+'\n#include <lights_fragment_end>')
    }
    m.customProgramCacheKey=()=>key+'|vehicle-image:'+kind+':'+limit
    m.needsUpdate=true
    this.patched.add(m)
  }
  patch(m:MeshStandardMaterial) {
    if(!this.limit || this.patched.has(m) || m.transparent || !['paint','glass'].includes(matRole(m.name)))return
    const prev=m.onBeforeCompile,key=m.customProgramCacheKey(),limit=this.limit
    this.size(limit)
    m.onBeforeCompile=(sh,r)=>{
      prev.call(m,sh,r)
      Object.assign(sh.uniforms,this.uniforms)
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
        #define GRID60 ${limit}
        uniform int uCount60;
        uniform vec4 uPose60[GRID60],uTint60[GRID60];
        uniform vec4 uRight63[GRID60],uBack63[GRID60];
        uniform sampler2D uGrid63;
        uniform bool uAtlasReady63;`)
        .replace('#include <lights_fragment_maps>','#include <lights_fragment_maps>\n'+reflected)
    }
    m.customProgramCacheKey=()=>key+'|grid63:'+limit
    m.needsUpdate=true
    this.patched.add(m)
  }
  update(scene:Scene,player:Object3D,model:string,camera:Camera,fx:number) {
    const u=this.uniforms
    u.uCount60.value=u.uReceivers75.value=0
    if(!this.limit || fx>=2)return
    if(this.field?.parent!==scene)this.field=scene.children.find(o=>o.name==='field')
    if(!this.field?.visible && !this.receivers)return
    const cap=fx===1 ? Math.min(2,this.limit) : this.limit
    const list=this.chosen,dists=this.distances,eye=camera.position
    const forward=camera.getWorldDirection(this.forward)
    const old=this.previous
    old.length=Math.min(cap,list.length)
    for(let i=0;i<old.length;i++)old[i]=list[i]
    list.length=0
    player.updateWorldMatrix(true,false)
    const pe=player.matrixWorld.elements
    const onboard=this.receivers && player.visible && Math.abs(eye.y-pe[13])<2 &&
      (eye.x-pe[12])**2+(eye.z-pe[14])**2<1.6
    const slots=onboard?cap+1:cap
    this.field?.updateWorldMatrix(true,false)
    const field=this.field?.visible ? this.field.children : undefined
    for(let i=-1;i<(field?.length??0);i++) {
      const o=i<0?player:field![i]
      if(!o.visible || (i>=0 && !o.userData.team60))continue
      // AI transforms are assigned manually and may not yet have been drawn.
      if(i>=0)o.updateWorldMatrix(false,false)
      const e=o.matrixWorld.elements
      const x=e[12]-eye.x,y=e[13]-eye.y,z=e[14]-eye.z
      const distance=x*x+y*y+z*z
      if(distance>42*42)continue
      const behind=Math.max(0,-(x*forward.x+y*forward.y+z*forward.z)-2.8)
      // Preserve side-by-side reflections. Hysteresis prevents two
      // similarly distant rivals from trading the last slot every frame.
      const d=onboard && o===player?-1:(distance+behind*behind*12)*(old.includes(o)?.86:1)
      if(list.length===slots && d>=dists[slots-1])continue
      let j=Math.min(list.length,slots-1)
      while(j>0 && d<dists[j-1]) { list[j]=list[j-1]; dists[j]=dists[j-1]; j-- }
      list[j]=o
      dists[j]=d
    }
    if(!list.length || (list.length<2 && !this.receivers))return
    const skip=onboard && list.length>cap ? 1:0
    for(let i=0;i<list.length;i++) {
      const o=list[i],e=o.matrixWorld.elements,team=o===player?model:o.userData.team60
      const c=tint(team)
      const side=fieldTeams.indexOf(team==='w11'?'mercedes':team)
      const sx=Math.hypot(e[0],e[1],e[2])||1, sz=Math.hypot(e[8],e[9],e[10])||1
      const a:RearAnchors=o.userData.rear91??DEFAULT_ANCHORS
      const primary=i<cap,j=i-skip
      const dst=primary?u:this.road,slot=primary?i:j
      const right=dst.uRight63.value[slot].set(e[0]/sx,e[1]/sx,e[2]/sx,side)
      const back=dst.uBack63.value[slot].set(e[8]/sz,e[9]/sz,e[10]/sz,o.userData.rain75??0)
      const pose=dst.uPose60.value[slot].set(e[12],e[13],e[14],a.cz)
      const rear=(primary?this.rear:this.road.uRear91).value[slot].set(a.cx,a.cy,o.userData.noWing91?-1:a.ex,a.ey)
      if(primary)u.uTint60.value[i].set(c.r,c.g,c.b,1)
      if(primary && this.receivers && j>=0){
        this.road.uRight63.value[j].copy(right)
        this.road.uBack63.value[j].copy(back)
        this.road.uPose60.value[j].copy(pose)
        this.road.uRear91.value[j].copy(rear)
      }
    }
    const count=Math.min(cap,list.length)
    u.uCount60.value=count>=2?count:0
    u.uReceivers75.value=this.receivers?count:0
  }
}
