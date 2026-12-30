import { lensFilm } from './lensFilm.ts'
import { FramebufferTexture, LinearFilter, Vector4, NoBlending, ShaderMaterial } from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import type { WebGLRenderer } from 'three'

/** Neighbourhood in display space on the phone and scene space on HDR.
 * Follow the tangent of an edge. A fence wire has opposite gradients and
 * needs a small coverage correction instead of a long blur across the wire.
 * The caller supplies centre, W/E/N/S, and their luminances in that order. */
export const edgeResolve = /* glsl */ `
vec3 resolveEdge64(vec2 uv,vec2 px,vec3 c,float yc,vec4 y,vec3 mean4,float hi,float lo){
  float span=hi-lo;
  float contrast=span/(hi+.06);
  float mask=smoothstep(.22,.65,contrast);
  if(mask<.01)return c;
  vec2 slope=vec2(y.x-y.y,y.z-y.w);
  vec2 mag=abs(slope);
  float peak=max(mag.x,mag.y);
  float diagonal=min(mag.x,mag.y)/max(peak,.0001);
  // Measure the residual on the less variable axis. A straight boundary
  // with constant coverage along its length should remain untouched.
  vec2 bend=abs(vec2(y.x+y.y,y.z+y.w)-2.*yc);
  float corner=min(bend.x,bend.y)/max(span,.0001);
  float alias=smoothstep(.08,.75,max(corner,diagonal));
  float wire=1.-smoothstep(.15,.80,peak/span);
  if(alias>.025 && wire<.98){
    vec2 axis=vec2(slope.y,slope.x)*(px/max(peak,.0001));
    vec3 along=(read58(uv-axis*.78,c)+read58(uv+axis*.78,c))*.5;
    c=mix(c,along,.64*mask*alias*(1.-wire));
  }
  // Limit isolated points and pairs of opposite edges, especially
  // subpixel grandstand rails. Keep the centre of straight stripes.
  float thin=wire*max(.34,alias);
  return mix(c,mean4,.31*mask*thin);
}
`

/** Finish the direct MSAA canvas without a second scene or a floating-point
 * composer. Copy on GPU only. HUD, mirrors and reflection probes never go
 * through this pass independently. */
export class DirectResolve {
  readonly lens=new Vector4()
  private frame: FramebufferTexture | null = null
  private readonly mat = new ShaderMaterial({
    name:'Direct edge and texture resolve',
    uniforms:{tDiffuse:{value:null},uLens76:{value:this.lens},uSpeed76:{value:0},uSharp:{value:.1}},
    depthTest:false, depthWrite:false, toneMapped:false, blending:NoBlending,
    vertexShader:`varying vec2 vUv;
    void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSharp,uSpeed76;
    varying vec2 vUv;
    float luma64(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
    vec3 read58(vec2 uv,vec3 fallback){return texture2D(tDiffuse,uv).rgb;}
    ${edgeResolve}
    ${lensFilm}
    void main(){
      vec2 px=1./vec2(textureSize(tDiffuse,0));
      vec3 c=texture2D(tDiffuse,vUv).rgb;
      vec3 l=texture2D(tDiffuse,vUv-vec2(px.x,0.)).rgb;
      vec3 r=texture2D(tDiffuse,vUv+vec2(px.x,0.)).rgb;
      vec3 t=texture2D(tDiffuse,vUv+vec2(0.,px.y)).rgb;
      vec3 b=texture2D(tDiffuse,vUv-vec2(0.,px.y)).rgb;
      vec4 y=vec4(luma64(l),luma64(r),luma64(t),luma64(b));
      float yc=luma64(c);
      float hi=max(yc,max(max(y.x,y.y),max(y.z,y.w)));
      float lo=min(yc,min(min(y.x,y.y),min(y.z,y.w)));
      float detail=1.-smoothstep(.15,.48,(hi-lo)/(hi+.06));
      vec3 mean4=(l+r+t+b)*.25;
      c=resolveEdge64(vUv,px,c,yc,y,mean4,hi,lo);
      // Mild microcontrast only in smooth, already sampled textures.
      float sharp=clamp(yc+detail*uSharp*(4.*yc-dot(y,vec4(1.))),lo,hi);
      c*=clamp(sharp/max(yc,.001),.92,1.08);
      // The direct renderer has no depth texture. Reuse this pass and only
      // integrate short trails at the edges of the track. Preserve the nose,
      // centre, distant signs and sky. Suppress taps across strong edges.
      vec2 d=vUv-vec2(.5,.53);
      float flow76=uSpeed76*smoothstep(.245,.49,abs(d.x))*smoothstep(.04,.31,vUv.y)
                   *(1.-smoothstep(.51,.87,vUv.y));
      if(flow76>.045){
        vec2 shift=normalize(d)*px*min(3.4,flow76*4.8);
        vec3 a=read58(vUv-shift,c),b=read58(vUv+shift,c);
        float delta88=max(abs(luma64(a)-yc),abs(luma64(b)-yc));
        float mask=1.-smoothstep(.12,.50,delta88/(.28+hi));
        c=mix(c,(a+b)*.5,mask*min(.57,flow76*.83));
      }
      if(uLens76.y>.001)c=glass76(c,vUv,px,13.3);
      gl_FragColor=vec4(c,1.);
    }`,
  })
  private readonly quad=new FullScreenQuad(this.mat)
  get bytes(){return this.frame ? this.frame.image.width*this.frame.image.height*4 : 0}
  clear(){
    this.frame?.dispose()
    this.mat.uniforms.tDiffuse.value=null
    this.frame=null
  }
  render(renderer:WebGLRenderer,fx:number,sharpness:number,speed=0){
    const {width,height}=renderer.domElement
    if(fx>=3 || width*height>2200000 || !width || !height){ this.clear(); return }
    if(renderer.getRenderTarget())return
    if(!this.frame || width!==this.frame.image.width || height!==this.frame.image.height){
      this.clear()
      this.frame=new FramebufferTexture(width,height)
      this.frame.minFilter=this.frame.magFilter=LinearFilter
      this.mat.uniforms.tDiffuse.value=this.frame
    }
    renderer.copyFramebufferToTexture(this.frame)
    this.mat.uniforms.uSharp.value=sharpness
    this.mat.uniforms.uSpeed76.value=fx<2?speed:0
    this.quad.render(renderer)
  }
  dispose(){this.clear();this.mat.dispose();this.quad.dispose()}
}
