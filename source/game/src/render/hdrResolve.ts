import { Vector4 } from 'three'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

/** Luminance-based toe and peak-aware shoulder followed by a soft excursion limit
 * around the mapped grey. Bright, saturated paint keeps its hue through the
 * transition instead of clipping the brightest channel independently. */
export const filmic58 = /* glsl */ `
vec3 ACESFilmicToneMapping( vec3 color ) {
  vec3 hdr58 = clamp(color*(toneMappingExposure*1.15),0.,65504.);
  float y58 = dot(hdr58,vec3(.2126,.7152,.0722));
  // Meter the shoulder between luminance and peak. A saturated cyan
  // mirror and a blue sky retain headroom even near display white.
  float toe58 = .47+.53*smoothstep(0.,.20,y58);
  float meter58 = mix(y58,max(hdr58.r,max(hdr58.g,hdr58.b)),.61);
  float x58 = max(0.,meter58-.39)/.61;
  float shoulder58 = 1.-.61/(1.+x58+.15*x58*x58);
  float gain58 = toe58*min(1.,shoulder58/max(meter58,1e-6));
  float mapped58 = y58*gain58;
  vec3 chroma58 = (hdr58-y58)*gain58;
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
      #ifdef HISTORY59
      uniform sampler2D uHistory59,uDepth59;
      uniform mat4 uReproject59;
      uniform vec2 uClip59;
      uniform bool uReuse59;
      #ifdef CAR_MOTION60
        uniform sampler2D uNormals60;
        uniform mat4 uChassis60[CAR_MOTION60];
      #endif
      vec3 stabilize59(vec3 c,vec2 uv,vec2 px,vec3 lower,vec3 upper,float range){
        float depth=texture2D(uDepth59,uv).r;
        vec4 clip60=vec4(uv*2.-1.,depth*2.-1.,1.);
        vec4 old=uReproject59*clip60;
        bool car60=false;
        #ifdef CAR_MOTION60
          int id60=int(-textureLod(uNormals60,uv,0.).a)-1;
          car60=id60>=0 && id60<CAR_MOTION60;
          if(car60)old=uChassis60[id60]*clip60;
        #endif
        if(old.w<=0.)return c;
        vec2 sampleUV=old.xy*(.5/old.w)+.5;
        float motion=length((sampleUV-uv)/px);
        if(motion>(car60?48.:18.)||any(lessThan(sampleUV,px))||any(greaterThan(sampleUV,1.-px)))return c;
        vec4 raw=textureLod(uHistory59,sampleUV,0.);
        float predicted=old.w*uClip59.x*uClip59.y/mix(uClip59.y,uClip59.x,depth);
        float disagreement=abs(raw.a-predicted)/max(predicted,.25);
        if(disagreement>.035||bad58(raw.rgb))return c;
        vec3 prev=clamp(raw.rgb,lower,upper);
        float delta=length(prev-c)/(.09+length(c)+length(prev));
        float trust=(1.-smoothstep(.007,.035,disagreement))*(1.-smoothstep(.14,.46,delta));
        // Limit history when an independently moving foreground object crosses an edge.
        trust*=1.-smoothstep(1.,car60?48.:mix(5.,18.,smoothstep(4.,25.,predicted)),motion);
        if(car60)trust*=1.-smoothstep(.007,.023,disagreement);
        return mix(c,prev,trust*mix(.24,.48,smoothstep(.04,.44,range)));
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
          #ifdef HISTORY59
          if(uReuse59 && speed58<.10){
            c=stabilize59(c,uv,px,min(c,min(min(l,r),min(t,b))),max(c,max(max(l,r),max(t,b))),range);
            yc=luma58(c);
          }
          #endif
          // Sharpen luminance only, bounded by the local HDR range. Protect
          // white paint and glints, where sharpening would amplify shimmer.
          float gain=cas*(1.-edge)*(1.-smoothstep(.10,.50,speed58));
          float sharp=clamp(yc+gain*(4.*yc-dot(y,vec4(1.))),lo,hi);
          c*=clamp(sharp/max(yc,1e-5),.84,1.17);
          vec2 gradient=abs(y.xz-y.yw);
          float diagonal=min(gradient.x,gradient.y)/max(max(gradient.x,gradient.y),.001);
          if(edge*diagonal>.06){
            vec2 along=vec2(y.z-y.w,y.x-y.y);
            along*=.6*px/max(length(along),.001);
            vec3 pair=(read58(uv-along,c)+read58(uv+along,c))*.5;
            c=mix(c,pair,.46*edge*diagonal*(1.-smoothstep(1.4,4.,hi)));
          }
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
