import { HalfFloatType, Matrix4, Quaternion, Vector2, Vector3, WebGLRenderTarget } from 'three'
import { CarMotion } from './carMotion.ts'
import type { Object3D, PerspectiveCamera } from 'three'
import type { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

// Linear radiance and eye depth. The accumulation pass replaces the old
// history copy. CAS, heat, motion blur, bloom and grading stay outside the loop.
const accumulate=/* glsl */ `
varying vec2 vUv;
uniform sampler2D tDiffuse, uHistory, uDepth;
uniform vec2 uClip, uOffset;
uniform mat4 uReproject;
uniform bool uReuse59;
uniform float uFeedback;
#ifdef CAR_MOTION60
  uniform sampler2D uNormals60;
  uniform mat4 uChassis60[CAR_MOTION60];
#endif
bool invalid(vec3 c){return any(isnan(c))||any(isinf(c));}
vec3 readTap(vec2 uv,vec3 fallback){
  vec3 c=textureLod(tDiffuse,uv,0.).rgb;
  return invalid(c)?fallback:clamp(c,0.,48.);
}
// YCoCg bounds in a compressed luminance domain. A bright glint cannot
// widen the entire neighbourhood enough to admit a dark ghost behind it.
vec3 encode64(vec3 rgb){
  float y=dot(rgb,vec3(.25,.5,.25));
  return vec3(y,(rgb.r-rgb.b)*.5,rgb.g-y)/(.55+y);
}
vec3 decode64(vec3 v){
  return max(vec3(0.),vec3(v.x+v.y-v.z,v.x+v.z,v.x-v.y-v.z)*(.55/max(1.-v.x,.01)));
}
vec3 resolve64(vec3 c,float depth,float eye,vec2 px){
  vec4 clip=vec4(vUv*2.-1.,depth*2.-1.,1.);
  vec4 old=uReproject*clip;
  bool car=false;
  #ifdef CAR_MOTION60
    int id=int(-textureLod(uNormals60,vUv+uOffset*px,0.).a)-1;
    car=id>=0 && id<CAR_MOTION60;
    if(car)old=uChassis60[id]*clip;
  #endif
  if(old.w<=0.)return c;
  vec2 uv=old.xy*(.5/old.w)+.5;
  float motion=length((uv-vUv)/px);
  // Allow the same angular displacement at 720p and 1440p. A close
  // guardrail can cross a dozen pixels with perfectly valid reprojection.
  float scale89=clamp(1./(px.y*900.),1.,1.65);
  float limit=(car?64.:mix(22.,44.,smoothstep(3.,35.,eye)))*scale89;
  if(motion>=limit||any(lessThan(uv,px*.5))||any(greaterThan(uv,1.-px*.5)))return c;
  vec4 raw=textureLod(uHistory,uv,0.);
  float predicted=old.w*eye;
  float diff=abs(raw.a-predicted)/max(predicted,.25);
  float tol=car?.021:.033;
  if(raw.a<=0.||diff>=tol||invalid(raw.rgb))return c;

  vec3 mid=encode64(c);
  // Measure detail on the same subpixel grid as the current sample.
  vec2 centre=vUv+uOffset*px;
  vec3 w=encode64(readTap(centre-vec2(px.x,0.),c));
  vec3 e=encode64(readTap(centre+vec2(px.x,0.),c));
  vec3 n=encode64(readTap(centre+vec2(0.,px.y),c));
  vec3 s=encode64(readTap(centre-vec2(0.,px.y),c));
  vec3 lo=min(mid,min(min(w,e),min(n,s)));
  vec3 hi=max(mid,max(max(w,e),max(n,s)));
  vec3 avg=(mid+w+e+n+s)*.2;
  vec3 var5=(mid*mid+w*w+e*e+n*n+s*s)*.2-avg*avg;
  vec3 sigma=sqrt(max(var5,vec3(0.)));
  vec3 spread=sigma*1.35+vec3(.001);
  lo=max(lo,min(mid,avg-spread));
  hi=min(hi,max(mid,avg+spread));
  vec3 prev=encode64(raw.rgb);
  vec3 clipped=clamp(prev,lo,hi);
  // Reject out-of-family colours (a reveal or a signal switching on).
  // Do not feed disoccluded paint, moving tyre decals or old lights back.
  float reactive=length(prev-clipped)+.43*length(clipped-mid);
  float match89=(1.-smoothstep(.032,.19,reactive))*(1.-smoothstep(.004,tol,diff));
  float confidence=match89*(1.-smoothstep(1.,limit,motion));
  float weight=uFeedback*confidence;
  vec3 resolved=mix(mid,clipped,weight);
  // Reprojection and the jitter resolve each apply a bilinear footprint.
  // Its variance per axis is f*(1-f). Compensate only for that footprint,
  // using current-frame curvature to avoid sharpening a ghost in history.
  vec2 f=fract(uv/px-.5),j=abs(uOffset);
  vec2 variance=mix(j*(1.-j),f*(1.-f),weight);
  vec2 curvature=2.*mid.xx-vec2(w.x+e.x,n.x+s.x);
  // Motion attenuates history, not the current bilinear footprint. Keep
  // that compensation on weak, coherent lines even during a fast pan.
  float detail=mix(.607,.67,smoothstep(1.,6.,motion))*dot(variance,curvature);
  float strength=match89*(1.-smoothstep(.085,.245,hi.x-lo.x));
  float cap=min(.014,.075*min(mid.x,1.-mid.x));
  resolved.x+=clamp(detail*strength,-cap,cap);
  return decode64(resolved);
}
void main(){
  vec2 px=1./vec2(textureSize(tDiffuse,0));
  vec2 uv=vUv+uOffset*px;
  float z=texture2D(uDepth,uv).r;
  float eye=uClip.x*uClip.y/mix(uClip.y,uClip.x,z);
  vec3 c=texture2D(tDiffuse,uv).rgb;
  if(invalid(c)){
    c=.25*(readTap(uv+vec2(px.x,0.),vec3(0.))+readTap(uv-vec2(px.x,0.),vec3(0.))
          +readTap(uv+vec2(0.,px.y),vec3(0.))+readTap(uv-vec2(0.,px.y),vec3(0.)));
    eye=-1.;
  }else if(uReuse59)c=resolve64(clamp(c,0.,48.),z,eye,px);
  gl_FragColor=vec4(clamp(c,0.,48.),min(eye,65000.));
}
`

// Balanced rotated grid, in physical pixels. No change to instrument UI,
// shadow maps, mirrors, probes, frustum tests or camera physics.
const offsets=[[-.225,-.075],[.225,.075],[-.075,.225],[.075,-.225]]
export function attachHistory(pass: ShaderPass, camera: PerspectiveCamera, ao: GTAOPass, player?:Object3D) {
  const cars=player && ao.normalMaterial ? new CarMotion(player) : null
  const filter=new ShaderPass({
    uniforms:{tDiffuse:{value:null},uHistory:{value:null},uDepth:{value:null},uClip:{value:new Vector2()},
      uReproject:{value:new Matrix4()},uReuse59:{value:false},uOffset:{value:new Vector2()},uFeedback:{value:.7}},
    vertexShader:`varying vec2 vUv;
      void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:accumulate,
  })
  const U=filter.uniforms
  // The HDR resolve reads the same transforms and the history alpha
  // (linear depth), without blurring the history itself.
  pass.material.defines.SHUTTER74=1
  Object.assign(pass.uniforms,{uReuse59:U.uReuse59,uReproject:U.uReproject,uClip:U.uClip,uOffset:U.uOffset})
  if(cars) {
    ao.normalMaterial.dispose()
    Object.assign(ao,{normalMaterial:cars.normals})
    filter.material.defines.CAR_MOTION60=cars.transforms.length
    Object.assign(U,{uNormals60:{value:ao.normalTexture},uChassis60:{value:cars.transforms}})
    pass.material.defines.CAR_MOTION60=cars.transforms.length
    Object.assign(pass.uniforms,{uNormals60:U.uNormals60,uChassis60:U.uChassis60})
  }
  const makeTarget=()=>new WebGLRenderTarget(1,1,{type:HalfFloatType,depthBuffer:false})
  let history=makeTarget(),next=makeTarget()
  const previous=new Matrix4(),current=new Matrix4(),inverseVP=new Matrix4()
  const projection=new Matrix4(),invProjection=new Matrix4()
  const position=new Vector3(),rotation=new Quaternion()
  const render=pass.render.bind(pass),dispose=pass.dispose.bind(pass)
  let valid=false,fov=0,phase=0,jittered=false,paired=false
  const compatible=(w:number,h:number,dt:number)=>valid && w===history.width && h===history.height &&
    dt>=0 && dt<.12 && Math.abs(fov-camera.fov)<3 && position.distanceToSquared(camera.position)<64 &&
    Math.abs(rotation.dot(camera.quaternion))>.99
  function restore(){
    if(!jittered)return
    camera.projectionMatrix.copy(projection)
    camera.projectionMatrixInverse.copy(invProjection)
    jittered=false
    U.uOffset.value.set(0,0)
  }
  function begin(w:number,h:number,dt:number){
    restore()
    if(!ao.enabled || !ao.depthTexture || !compatible(w,h,dt))return
    projection.copy(camera.projectionMatrix)
    invProjection.copy(camera.projectionMatrixInverse)
    const [x,y]=offsets[phase++%offsets.length]
    U.uOffset.value.set(x,y)
    camera.projectionMatrix.elements[8]-=2*x/w
    camera.projectionMatrix.elements[9]-=2*y/h
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    jittered=true
  }
  function clear(){
    restore()
    if(valid){history.dispose();next.dispose()}
    cars?.reset()
    valid=paired=U.uReuse59.value=false
    U.uHistory.value=null
    phase=0
  }
  pass.render=(renderer,write,read,dt,mask)=>{
    if(!ao.enabled || !ao.depthTexture || pass.renderToScreen || mask){
      clear()
      render(renderer,write,read,dt,mask)
      return
    }
    const w=read.width,h=read.height
    U.uReuse59.value=compatible(w,h,dt)
    if(w!==history.width || h!==history.height){
      history.setSize(w,h)
      paired=false
    }else if(valid)paired=true
    next.setSize(w,h)
    U.uHistory.value=U.uReuse59.value?history.texture:null
    U.uDepth.value=ao.depthTexture
    U.uClip.value.set(camera.near,camera.far)
    // Keep an approximately constant time horizon at 30, 60 and 120 Hz.
    U.uFeedback.value=Math.min(.82,Math.exp(-Math.max(1/120,dt)/.048))
    current.multiplyMatrices(jittered?projection:camera.projectionMatrix,camera.matrixWorldInverse)
    inverseVP.multiplyMatrices(camera.matrixWorld,jittered?invProjection:camera.projectionMatrixInverse)
    U.uReproject.value.multiplyMatrices(previous,inverseVP)
    cars?.resolve(previous,inverseVP)
    filter.render(renderer,next,read,dt,false)
    render(renderer,write,next,dt,mask)
    const last=history;history=next;next=last
    previous.copy(current)
    position.copy(camera.position)
    rotation.copy(camera.quaternion)
    fov=camera.fov
    valid=true
  }
  pass.dispose=()=>{clear();filter.dispose();dispose()}
  return {get vehicles(){return cars?.vehicles??0},get bytes(){return valid?history.width*history.height*(paired?16:8):0},begin,restore,clear}
}
