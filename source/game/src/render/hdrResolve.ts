import { edgeResolve } from './edgeResolve.ts'
import { lensFilm } from './lensFilm.ts'
import { Vector4 } from 'three'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

/** Grade in scene-linear light. Applying contrast to R,G,B separately
 * changes team colours with exposure. Use one luminance gain instead,
 * ease out of contrast in the shadows, and leave the HDR shoulder to ACES. */
export function linearGrade(rgb:string, sat:string, con:string){
  return /* glsl */ `/*w11grade*/ {
    vec3 plate86=max(${rgb},vec3(0.));
    float y86=dot(plate86,vec3(.2126,.7152,.0722));
    float toe86=1.-smoothstep(.004,.095,y86);
    float gain86=pow(max(y86,.004)/.22,(${con}-1.)*(1.-toe86)*(1.-smoothstep(.55,2.4,y86)));
    ${rgb}=max(mix(vec3(y86),plate86,${sat}),0.)*gain86*(1.+.085*toe86);
  }`
}

/** Luminance-based toe and peak-aware shoulder followed by a soft excursion limit
 * around the mapped grey. Bright, saturated paint keeps its hue through the
 * transition instead of clipping the brightest channel independently. */
export const filmic58 = /* glsl */ `
vec3 ACESFilmicToneMapping( vec3 color ) {
  vec3 hdr58 = clamp(color*(toneMappingExposure*1.12),0.,65504.);
  float y58 = dot(hdr58,vec3(.2126,.7152,.0722));
  float p64=max(hdr58.r,max(hdr58.g,hdr58.b));
  // Roll the toe smoothly into diffuse grey. Use a longer, unit-slope
  // shoulder so texture in sunlit clouds and wet reflections survives.
  float toe58=.54+.46*smoothstep(.018,.218,y58);
  float meter58=mix(y58,p64,.55);
  float knee64=max(0.,meter58-.32);
  float shoulder58=.32+knee64/(1.+knee64/.68);
  float gain58=toe58*min(1.,shoulder58/max(meter58,1e-6));
  // A glint takes on the illuminant at high radiance. Compress towards
  // neutral before the gamut boundary to avoid hue twists on bright inks.
  float white64=smoothstep(1.4,8.,p64);
  float mapped58=mix(y58,meter58,.78*white64)*gain58;
  vec3 chroma58=(hdr58-y58)*gain58*(1.-.78*white64);
  float peak58 = max(chroma58.x,max(chroma58.y,chroma58.z));
  float room58 = max(1e-5,1.-mapped58);
  float ratio58 = peak58/room58;
  float overflow58 = max(0.,ratio58-.82);
  float gamut58 = min(ratio58,.82) + .18*overflow58/(.18+overflow58);
  return saturate(vec3(mapped58)+chroma58*(ratio58>1e-5?gamut58/ratio58:1.));
}
vec3 ACES_orig58( vec3 color ) {`

/** Keep the existing single HDR target pair. Resolve low-contrast texture,
 * thin edges, heat haze and peripheral velocity before extracting bloom. */
export function hdrResolve(saturation:number,contrast:number,sharpness:number,haze:Vector4){
  const pass=new ShaderPass({
    uniforms:{
      tDiffuse:{value:null},sat:{value:saturation},con:{value:contrast},cas:{value:sharpness},
      uLens76:{value:new Vector4()},uK:{value:0},uAsp:{value:1},uHz:{value:haze},
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float sat,con,cas,uK,uAsp;
      uniform vec4 uHz;
      varying vec2 vUv;
      bool bad58(vec3 c){return any(isnan(c))||any(isinf(c));}
      float luma58(vec3 v){return dot(v,vec3(.2126,.7152,.0722));}
      vec3 read58(vec2 uv,vec3 fallback){
        vec3 s=texture2D(tDiffuse,uv).rgb;
        return bad58(s)?fallback:clamp(s,0.,48.);
      }
      ${edgeResolve}
      ${lensFilm}
      #ifdef SHUTTER74
      uniform bool uReuse59;
      uniform mat4 uReproject;
      uniform vec2 uClip,uOffset;
      #ifdef CAR_MOTION60
        uniform sampler2D uNormals60;
        uniform mat4 uChassis60[CAR_MOTION60];
      #endif
      // 180 degree shutter, centred on the current sample. Reject depths on
      // the other side of a silhouette. Cars use their own motion transforms.
      vec3 expose74(vec3 c,vec2 uv,vec2 px,inout float amount){
        if(!uReuse59 || uK<=.001) return c;
        float z=textureLod(tDiffuse,uv,0.).a;
        if(z<=uClip.x || z>=uClip.y*.995) return c;
        float depth=uClip.y*(z-uClip.x)/(z*(uClip.y-uClip.x));
        vec4 clip=vec4(uv*2.-1.,depth*2.-1.,1.);
        vec4 old=uReproject*clip;
        #ifdef CAR_MOTION60
          int id=int(-textureLod(uNormals60,uv+uOffset*px,0.).a)-1;
          if(id>=0 && id<CAR_MOTION60)old=uChassis60[id]*clip;
        #endif
        if(old.w<=0.)return c;
        vec2 trail=(old.xy/old.w-clip.xy)*.25;
        float pixels=length(trail/px);
        if(pixels<.65)return c;
        // Limit the footprint at low frame rates and during abrupt pans.
        // Keep the 180° exposure near the asphalt. Avoid smearing signs
        // and facade lettering at the same rate as the foreground.
        float roadside76=(1.-smoothstep(.46,.79,uv.y))*smoothstep(.23,.52,abs(uv.x-.5));
        float near76=1.-smoothstep(8.,40.,z);
        float speed76=clamp(roadside76+.44*near76,0.,1.);
        trail*=min(1.,mix(3.2,15.,speed76)/pixels);
        amount=smoothstep(.65,3.,pixels)*smoothstep(.0,.24,uK)*mix(.28,.92,speed76);
        // Keep the full trail on continuous surfaces while rejecting
        // contrasting signs, fence wires and white lines at a similar depth.
        float base88=luma58(c);
        vec3 total=c;
        float weight=1.;
        for(int i=-2;i<=2;i++){
          if(i==0)continue;
          vec2 pos=uv+float(i)*.20*trail;
          vec4 tap=textureLod(tDiffuse,pos,0.);
          if(bad58(tap.rgb) || tap.a<=0.)continue;
          float w=1.-smoothstep(.055,.20,abs(tap.a-z)/z);
          float y88=luma58(tap.rgb);
          float change88=abs(y88-base88)/(.035+max(y88,base88));
          w*=1.-.84*smoothstep(.22,.74,change88);
          total+=tap.rgb*w;
          weight+=w;
        }
        amount*=smoothstep(1.,3.,weight);
        return mix(c,total/weight,amount);
      }
      #endif
      void main(){
        vec2 px=1./vec2(textureSize(tDiffuse,0));
        vec2 uv=vUv;
        if(uHz.x>0.){
          float dy=(uv.y-uHz.y)/.024;
          uv.y+=sin(uv.x*107.+uHz.z*9.)*cos(uv.x*40.+uHz.z*3.)*uHz.x*exp(-dy*dy)*step(uv.y,uHz.y+.004);
        }
        vec3 c=texture2D(tDiffuse,uv).rgb;
        if(bad58(c)){
          vec3 sum=vec3(0.);
          float count=0.;
          for(int i=0;i<12;i++){
            float a=float(i)*.5235988;
            vec3 s=texture2D(tDiffuse,uv+vec2(cos(a),sin(a))*px*(i<4?1.:i<8?2.5:5.)).rgb;
            if(!bad58(s)){sum+=clamp(s,0.,48.);count+=1.;}
          }
          c=sum/max(1.,count);
        }
        c=clamp(c,0.,48.);
        vec2 d=vUv-vec2(.5,.52);
        float speed58=uK*smoothstep(.34,.99,length(d*vec2(uAsp,1.)))*smoothstep(.06,.38,vUv.y)*(1.-.73*smoothstep(.53,.87,vUv.y));
        #ifdef SHUTTER74
          speed58=0.;
          c=expose74(c,uv,px,speed58);
        #else
        if(speed58>.025){
          // A short exposure only in the periphery, with a limit in pixels.
          vec2 stride58=d*min(.007*speed58,4.5/max(1.,length(d/px)));
          vec3 trail58=read58(uv-stride58,c)*.45+read58(uv-2.*stride58,c)*.35+read58(uv-3.*stride58,c)*.2;
          c=mix(c,trail58,min(.68,speed58*.82));
        }
        #endif
        if(cas>0. && speed58<.5){
          vec3 l=read58(uv-vec2(px.x,0.),c),r=read58(uv+vec2(px.x,0.),c);
          vec3 t=read58(uv+vec2(0.,px.y),c),b=read58(uv-vec2(0.,px.y),c);
          vec4 y=vec4(luma58(l),luma58(r),luma58(t),luma58(b));
          float yc=luma58(c);
          float hi=max(yc,max(max(y.x,y.y),max(y.z,y.w)));
          float lo=min(yc,min(min(y.x,y.y),min(y.z,y.w)));
          float range=(hi-lo)/(hi+.035);
          float edge=smoothstep(.42,.91,range);
          // Sharpen luminance only, bounded by the local HDR range. Protect
          // white paint and glints, where sharpening would amplify shimmer.
          float gain=cas*(1.-edge)*(1.-smoothstep(.15,.55,speed58));
          float sharp=clamp(yc+gain*(4.*yc-dot(y,vec4(1.))),lo,hi);
          c*=clamp(sharp/max(yc,1e-5),.84,1.17);
          // Keep HDR light sources compact. Tone mapping happens later.
          if(hi<3.)c=mix(c,resolveEdge64(uv,px,c,yc,y,(l+r+t+b)*.25,hi,lo),1.-smoothstep(1.2,3.,hi));
        }
        if(uLens76.y>.001){
          c=glass76(c,vUv,px,12.7);
          if(uLens76.y>.36)c=glass76(c,vUv,px,23.5);
        }
        ${linearGrade('c','sat','con')}
        gl_FragColor=vec4(min(c,vec3(48.)),1.);
      }
    `,
  })
  // ShaderPass clones vectors. Heat here must follow the actual camera.
  pass.uniforms.uHz.value=haze
  return pass
}
