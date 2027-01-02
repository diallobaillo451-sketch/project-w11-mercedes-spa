import * as THREE from 'three'
import { lightingMap } from './routeLighting.ts'
import { matRole } from './livery.ts'

/** One lossless atlas per circuit. The index lives above the XZ slices,
 * so sampling trilinearly costs a single additional texture unit. */
const sampleField = /* glsl */ `
uniform highp sampler2D uVolume58;
uniform vec3 uState58; // active, sky coverage, adaptive quality step
vec4 lightAt58(vec3 p) {
  vec2 b = floor(p.xz/16.);
  ivec2 key = ivec2(mod(b,256.));
  ivec2 index = ivec2(key.x + (key.y%4)*256,key.y/4);
  vec4 meta = floor(texelFetch(uVolume58,index,0)*255.+.5);
  float level = (p.y-.75)/3.+128.-meta.b;
  if(meta.a<1. || level< -1. || level>7.) return vec4(-1.);
  float y = clamp(level,0.,6.);
  vec2 uv = meta.xy*vec2(7.,49.)+vec2(.5,64.5)+clamp((p.xz-b*16.)*.375,0.,6.);
  uv.y += 7.*floor(y);
  vec2 step58 = 1./vec2(textureSize(uVolume58,0));
  vec4 a = textureLod(uVolume58,uv*step58,0.);
  vec4 c = textureLod(uVolume58,(uv+vec2(0.,7.))*step58,0.);
  vec4 light = mix(a,c,fract(y));
  light.rgb *= 2.048*light.rgb;
  return light;
}
`

// A real lamp subtends a finite angle on lacquer. Use a soft lobe over the
// existing punctual BRDF. The strongest four are chosen once per frame.
const area = /* glsl */ `
uniform vec4 uBanks58[4];
uniform vec3 uLamp58;
float banks58(vec3 pos,vec3 dir,float rough) {
  float shine = 0.;
  float size = .034 + .59*rough*rough;
  for(int i=0;i<4;i++) {
    vec3 l = uBanks58[i].xyz-pos;
    float d2 = max(dot(l,l),4.);
    float spread = size + 1.15*inversesqrt(d2);
    float falloff = 1.+(1.-clamp(dot(dir,l*inversesqrt(d2)),0.,1.))*2./(spread*spread);
    shine += uBanks58[i].w / (falloff*falloff*max(.025,spread*spread));
  }
  return shine;
}
`

function shade(car:boolean,night:boolean,lightmap:boolean,ground:boolean) {
  const offset=car?'.12':ground?'.42':'.85'
  return /* glsl */ `
  {
    float weight58 = uState58.x * (1.-smoothstep(80.,160.,length(vViewPosition)*(1.+uState58.z*.35)));
    if(weight58>.001 ${!car?'&& uState58.z<2.5':''}) {
      vec3 p58 = cameraPosition - vViewPosition*mat3(viewMatrix);
      vec3 n58 = inverseTransformDirection(geometryNormal,viewMatrix);
      vec4 field58 = lightAt58(p58+n58*${offset});
      if(field58.a>=0.) {
        vec3 energy58 = field58.rgb;
        float lux58 = dot(energy58,vec3(.2126,.7152,.0722));
        ${night||ground?'':`
        // The volume contains the incident sky plus one coloured bounce.
        // Subtract a bounded sky component using the bake's daylight colour.
        // Retain local chroma on vertical and downward-facing surfaces.
        vec3 dome90=vec3(.84,.94,1.08);
        vec3 return90=clamp(energy58-dome90*(lux58*1.065),vec3(-.11),vec3(.21));
        float wall90=1.-smoothstep(-.4,.85,n58.y);
        float sun90=(1.-uState58.y)*(.36+.64*field58.a);
        vec3 bounce90=return90*(.44*sun90*wall90);
        `}
        ${car ? `
        // Light on an upward-facing nose and on the sidewalls comes from
        // different parts of the sky. Reflection direction is in world space.
        vec3 ray58 = inverseTransformDirection(reflect(-geometryViewDir,geometryNormal),viewMatrix);
        float sky58 = smoothstep(-.22,.19,ray58.y);
        float up58 = smoothstep(-.65,.91,n58.y);
        ${night ? `
        vec3 lamp58 = mix(vec3(.84,.94,1.12),uLamp58,.23);
        vec3 fill58 = lamp58*(.32+.92*min(1.3,lux58)) + energy58*.32;
        float source58 = banks58(p58,ray58,material.roughness);
        vec3 light58 = fill58 * (.075 + .65*sky58 + .13*up58) + lamp58*source58;
        ` : `
        float cloud58 = smoothstep(.28,.99,uState58.y);
        // Retain a sky return on the exposed shoulders even in the shade
        // of a grandstand. A closed sky scatters it across a wider angle.
        vec3 fill58 = energy58*vec3(.96,.975,1.)*(.32+.64*cloud58);
        vec3 light58 = fill58*mix(.11+.91*sky58,.14+.59*sky58,cloud58);
        fill58=max(vec3(0.),fill58+bounce90);
        light58=max(vec3(0.),light58+bounce90*(1.-sky58)*.44);
        `}
        reflectedLight.indirectDiffuse += weight58*material.diffuseContribution*fill58*(.08+.31*up58);
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          radiance += weight58*light58;
          #ifdef USE_CLEARCOAT
            clearcoatRadiance += weight58*light58;
          #endif
        #endif
        ` : night ? `
        // Treat the static night lightmap as area light on opaque architecture.
        // Leave luminous signs, window emitters and translucent cutouts alone.
        float lit58 = smoothstep(.11,1.42,lux58);
        float facing58 = .7+.3*max(n58.y,0.);
        float level58 = (.41+.58*lit58)*facing58;
        totalEmissiveRadiance *= mix(1.,level58,weight58);
        reflectedLight.indirectDiffuse += material.diffuseContribution*energy58*(.12*weight58);
        ` : `
        // Cycles already integrates sunlight. On other tiles maintain broad
        // shadows beyond the live car shadow map. Never darken a shadow twice.
        ${!lightmap ? `
        float direct58 = mix(1.,.26+.74*field58.a,weight58*(1.-uState58.y*.72));
        reflectedLight.directDiffuse *= direct58;
        reflectedLight.directSpecular *= direct58;
        `:''}
        ${ground?'':`
        energy58=max(vec3(0.),energy58+bounce90);
        energy58*=1.-.27*max(0.,-n58.y)*sun90;`}
        vec3 relative58 = clamp(energy58*vec3(1.12,1.,.90),vec3(.25),vec3(1.24));
        vec3 tint58 = mix(vec3(1.),relative58,weight58*${lightmap?'.18':'.78'});
        reflectedLight.indirectDiffuse *= tint58;
        reflectedLight.indirectDiffuse += material.diffuseContribution*weight58*energy58*
          (1.-max(0.,n58.y))*${lightmap?'.047':'.095'};
        `}
      }
    }
  }`
}

export class Irradiance {
  readonly bytes:number
  readonly uniforms
  private readonly night:boolean
  constructor(texture:THREE.Texture,night:boolean,lampColor=0xffe9cc) {
    this.night=night
    const {width,height}=texture.image as ImageBitmap
    this.bytes=width*height*4
    this.uniforms={
      uVolume58:{value:texture},
      uState58:{value:new THREE.Vector3(1,0,0)},
      uLamp58:{value:new THREE.Color(lampColor)},
      uBanks58:{value:Array.from({length:4},()=>new THREE.Vector4(0,0,0,0))},
    }
  }
  static async load(id:string,night:boolean,signal:AbortSignal,lampColor?:number) {
    const t=await lightingMap('./lighting/'+id+'-light.webp',signal,false)
    const {width,height}=t.image
    if(width!==1024 || height<113 || height>2048 || (height-64)%49!==0){
      t.image.close()
      t.dispose()
      throw Error('Format du volume incompatible')
    }
    return new Irradiance(t,night,lampColor)
  }
  update(cloud:number,fx:number,studio:boolean) {
    this.uniforms.uState58.value.set(studio?0:1,THREE.MathUtils.clamp(cloud,0,1),fx)
  }
  patch(m:THREE.MeshStandardMaterial,car=false) {
    if(!m.isMeshStandardMaterial || m.userData.irradiance58 || m.transparent || m.alphaTest) return
    const u=m.userData
    const finish=u.finish52 || u.finish
    const ground=['grass','gravel','sand','carpet'].includes(u.mobileGround||u.w11_class)
    if(car) {
      if(!['paint','carbon','tyre','glass','hub','caliper','disc','decal'].includes(matRole(m.name)))return
    } else {
      if(u.asph || u.tree || !ground && !finish)return
      if(this.night && ['glass','suite','tower'].includes(finish))return
    }
    const lm=!!u.lm
    const key=m.customProgramCacheKey(),prev=m.onBeforeCompile
    const lighting=shade(car,this.night,lm,ground)
    m.onBeforeCompile=(sh,r)=>{
      prev.call(m,sh,r)
      Object.assign(sh.uniforms,this.uniforms)
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+sampleField+(car&&this.night?area:''))
        .replace('#include <lights_fragment_end>',car ? lighting+'\n#include <lights_fragment_end>' : '#include <lights_fragment_end>\n'+lighting)
    }
    m.customProgramCacheKey=()=>key+'|irradiance58:'+Number(car)+Number(this.night)+Number(lm)+Number(ground)
    u.irradiance58=true
    m.needsUpdate=true
  }
  dispose(){
    const t=this.uniforms.uVolume58.value
    const image=t.image as ImageBitmap | null
    image?.close?.()
    t.dispose()
  }
}
