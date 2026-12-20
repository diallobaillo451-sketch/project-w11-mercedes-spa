import { Color, Vector4 } from 'three'
import type { Camera, MeshStandardMaterial, Object3D, Scene } from 'three'
import { teamAccent } from '../data/drivers.ts'
import { matRole } from './livery.ts'

/** One ray against the nearby cars in the paint's environment lobe. The
 * chassis is approximated by a tapered body and a raised engine cover.
 * All coordinates remain in metres. No cube cameras or scene copies. */
const reflected=/* glsl */`
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
if(uCount60>0 && dot(vViewPosition,vViewPosition)<900.) {
  vec3 world60=cameraPosition-vViewPosition*mat3(viewMatrix);
  vec3 ray60=inverseTransformDirection(reflect(-geometryViewDir,geometryNormal),viewMatrix);
  float near60=14.;
  vec3 light60=vec3(0.);
  float mask60=0.;
  for(int i=0;i<GRID60;i++){
    if(i>=uCount60)break;
    vec4 car=uPose60[i], paint=uTint60[i];
    vec3 rel=world60-car.xyz;
    vec2 axis=vec2(car.w,paint.w);
    vec2 right=vec2(axis.y,-axis.x);
    vec3 o=vec3(dot(rel.xz,right),rel.y,dot(rel.xz,axis));
    if((abs(o.x)<1.17 && abs(o.z)<3.15) || dot(rel,rel)>225.)continue;
    vec3 d=vec3(dot(ray60.xz,right),ray60.y,dot(ray60.xz,axis));
    vec3 scale=vec3(1.13,2.38,.405);
    vec3 origin=(o-vec3(0.,.42,0.))*scale;
    vec3 dir=d*scale;
    float t=-dot(origin,dir)/max(dot(dir,dir),.001);
    if(t<0. || t>=near60)continue;
    vec3 point=o+d*t;
    float dist=length(origin+dir*t);
    #if GRID60>2
      vec3 top=(point-vec3(0.,.71,.48))*vec3(2.5,2.9,.8);
      dist=min(dist,length(top));
    #endif
    float blur=.08+(.27+.17*t)*material.roughness;
    float weight=(1.-smoothstep(1.-blur,1.+blur,dist))*(1.-smoothstep(5.,14.,t));
    if(weight<.003)continue;
    float wheel=smoothstep(1.1,1.58,abs(point.z))*smoothstep(.24,.66,abs(o.x));
    float livery=(1.-wheel)*smoothstep(.02,.38,point.y);
    // Keep an unlit car dark at night. Only redirect incident environment light.
    vec3 albedo=mix(vec3(.035),paint.rgb*.77+.045,livery);
    light60=albedo*(dot(radiance,vec3(.21,.72,.07))+.025);
    mask60=weight;
    near60=t;
  }
  radiance=mix(radiance,light60,mask60*.82*(1.-smoothstep(.28,.65,material.roughness)));
  #ifdef USE_CLEARCOAT
    clearcoatRadiance=mix(clearcoatRadiance,light60,mask60*.87);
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
  readonly uniforms={uPose60:{value:vectors()},uTint60:{value:vectors()},uCount60:{value:0}}
  private readonly chosen:Object3D[]=[]
  private readonly distances=new Float32Array(capacity)
  private readonly patched=new WeakSet<MeshStandardMaterial>()
  private field?:Object3D
  limit=capacity
  patch(m:MeshStandardMaterial) {
    if(!this.limit || this.patched.has(m) || m.transparent || !['paint','glass'].includes(matRole(m.name)))return
    const prev=m.onBeforeCompile,key=m.customProgramCacheKey(),limit=this.limit
    this.uniforms.uPose60.value.length=this.uniforms.uTint60.value.length=limit
    m.onBeforeCompile=(sh,r)=>{
      prev.call(m,sh,r)
      Object.assign(sh.uniforms,this.uniforms)
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
        #define GRID60 ${limit}
        uniform int uCount60;
        uniform vec4 uPose60[GRID60],uTint60[GRID60];`)
        .replace('#include <lights_fragment_maps>','#include <lights_fragment_maps>\n'+reflected)
    }
    m.customProgramCacheKey=()=>key+'|grid60:'+limit
    m.needsUpdate=true
    this.patched.add(m)
  }
  update(scene:Scene,player:Object3D,model:string,camera:Camera,fx:number) {
    const u=this.uniforms
    u.uCount60.value=0
    if(!this.limit || fx>=2)return
    if(this.field?.parent!==scene)this.field=scene.children.find(o=>o.name==='field')
    if(!this.field?.visible)return
    const cap=fx===1 ? 2 : this.limit
    const list=this.chosen,dists=this.distances,eye=camera.position
    list.length=0
    player.updateWorldMatrix(true,false)
    const field=this.field.children
    for(let i=-1;i<field.length;i++) {
      const o=i<0?player:field[i]
      if(!o.visible || (i>=0 && !o.userData.team60))continue
      const e=o.matrixWorld.elements
      const d=(e[12]-eye.x)**2+(e[13]-eye.y)**2+(e[14]-eye.z)**2
      if(d>42*42 || (list.length===cap && d>=dists[cap-1]))continue
      let j=Math.min(list.length,cap-1)
      while(j>0 && d<dists[j-1]) { list[j]=list[j-1]; dists[j]=dists[j-1]; j-- }
      list[j]=o
      dists[j]=d
    }
    if(list.length<2)return
    for(let i=0;i<list.length;i++) {
      const o=list[i],e=o.matrixWorld.elements,c=tint(o===player?model:o.userData.team60)
      const n=Math.hypot(e[8],e[10])||1
      u.uPose60.value[i].set(e[12],e[13],e[14],e[8]/n)
      u.uTint60.value[i].set(c.r,c.g,c.b,e[10]/n)
    }
    u.uCount60.value=list.length
  }
}
