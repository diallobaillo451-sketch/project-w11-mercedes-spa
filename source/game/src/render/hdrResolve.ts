import { edgeResolve } from './edgeResolve.ts'
import { Vector4 } from 'three'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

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
      uK:{value:0},uAsp:{value:1},uHz:{value:haze},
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
        float speed58=uK*smoothstep(.35,1.04,length(d*vec2(uAsp,1.)))*smoothstep(.06,.38,vUv.y);
        if(speed58>.025){
          // A short exposure only in the periphery, with a limit in pixels.
          vec2 stride58=d*min(.007*speed58,4.5/max(1.,length(d/px)));
          vec3 trail58=read58(uv-stride58,c)*.45+read58(uv-2.*stride58,c)*.35+read58(uv-3.*stride58,c)*.2;
          c=mix(c,trail58,min(.68,speed58*.82));
        }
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
          float gain=cas*(1.-edge)*(1.-smoothstep(.10,.50,speed58));
          float sharp=clamp(yc+gain*(4.*yc-dot(y,vec4(1.))),lo,hi);
          c*=clamp(sharp/max(yc,1e-5),.84,1.17);
          // Keep HDR light sources compact. Tone mapping happens later.
          if(hi<3.)c=mix(c,resolveEdge64(uv,px,c,yc,y,(l+r+t+b)*.25,hi,lo),1.-smoothstep(1.2,3.,hi));
        }
        c=max(mix(vec3(luma58(c)),c,sat),0.);
        gl_FragColor=vec4(min(.22*pow(c/.22,vec3(con)),48.),1.);
      }
    `,
  })
  // ShaderPass clones vectors. Heat here must follow the actual camera.
  pass.uniforms.uHz.value=haze
  return pass
}
