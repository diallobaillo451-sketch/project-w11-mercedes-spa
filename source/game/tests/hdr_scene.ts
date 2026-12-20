import { attachHistory } from '../src/render/temporal.ts'
import type { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import * as T from 'three'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { LUTPass } from 'three/addons/postprocessing/LUTPass.js'
import { DirectWeatherGrade, OutputGrade, directGrade, patchChunk, WeatherGrade } from '../src/render/grade.ts'
import { filmic58, hdrResolve } from '../src/render/hdrResolve.ts'

export function testOutput(renderer:T.WebGLRenderer){
  const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.1,10)
  cam.position.z=2
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial())
  scene.add(mesh)
  const gl=renderer.getContext()
  function pixel(){
    const bytes=new Uint8Array(4)
    gl.readPixels(16,16,1,1,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
    return Array.from(bytes.subarray(0,3))
  }
  const input=new T.WebGLRenderTarget(32,32,{type:T.HalfFloatType})
  const filtered=input.clone()
  const resolve=hdrResolve(1,1,.1,new T.Vector4())
  const output=new OutputPass()
  output.renderToScreen=true
  function both(value:number[]){
    mesh.material.color.setRGB(value[0],value[1],value[2])
    renderer.setRenderTarget(null)
    renderer.render(scene,cam)
    const direct=pixel()
    renderer.setRenderTarget(input)
    renderer.render(scene,cam)
    resolve.render(renderer,filtered,input,0,false)
    output.render(renderer,input,filtered,0,false)
    return [direct,pixel()]
  }
  renderer.toneMapping=T.NoToneMapping
  const identity=both([.18,.18,.18])
  const lutData=new Uint8Array(32)
  for(let i=0;i<8;i++)lutData.set([(i&1)*255,((i>>1)&1)*255,((i>>2)&1)*255,255],4*i)
  const lut=new T.Data3DTexture(lutData,2,2,2)
  lut.minFilter=lut.magFilter=T.LinearFilter
  lut.needsUpdate=true
  const check=new LUTPass({lut,intensity:1})
  check.renderToScreen=true
  check.render(renderer,filtered,input,0,false)
  const lutPixel=pixel()
  const oldTone=T.ShaderChunk.tonemapping_pars_fragment,oldOut=T.ShaderChunk.colorspace_fragment
  T.ShaderChunk.tonemapping_pars_fragment=patchChunk(oldTone,'vec3 ACESFilmicToneMapping( vec3 color ) {',filmic58,msg=>{throw Error(msg)})
  T.ShaderChunk.colorspace_fragment=oldOut+directGrade(false)
  const sceneGrade=new DirectWeatherGrade(false),postGrade=new OutputGrade(output.material,false)
  sceneGrade.bind(scene)
  output.material.needsUpdate=true
  renderer.toneMapping=T.ACESFilmicToneMapping
  const results=[]
  for(const rain of [0,6]){
    const mood=WeatherGrade.mood({rainRate:rain,cloud:rain?1:.2},false)
    sceneGrade.update(mood)
    postGrade.update(mood)
    const ramp=[0,.003,.01,.03,.08,.18,.32,.6,1,2,4,8,24].map(y=>both([y,y,y]))
    const primary=[[1,0,0],[0,1,0],[0,0,1],[.05,1,1.4],[2.5,.1,0]].map(both)
    results.push({ramp,primary})
  }
  T.ShaderChunk.tonemapping_pars_fragment=oldTone
  T.ShaderChunk.colorspace_fragment=oldOut
  renderer.toneMapping=T.NoToneMapping
  for(const t of [input,filtered,resolve,output,mesh.material,mesh.geometry,check,lut])t.dispose()
  return {identity,lutPixel,results}
}

/** Change the centre pixel inside a fixed neighbourhood. A stale depth,
 * camera cut, resize, or an adaptive quality drop must reject history. */
export function testTemporal(renderer:T.WebGLRenderer){
  const camera=new T.PerspectiveCamera(45,1,.1,100)
  const resolve=hdrResolve(1,1,.10,new T.Vector4())
  const input=new T.WebGLRenderTarget(32,32)
  const output=input.clone()
  const z = new T.DataTexture(new Uint8Array([128,0,0,255]),1,1)
  z.needsUpdate=true
  const ao={depthTexture:z,enabled:true}
  const history=attachHistory(resolve,camera,ao as unknown as GTAOPass)
  const previous=renderer.getClearColor(new T.Color())
  const samples=[]
  function run(center:number) {
    camera.updateMatrixWorld()
    renderer.setRenderTarget(input)
    renderer.setClearColor(new T.Color(.36,.36,.36))
    renderer.clear()
    // Centre is on an edge, not a local minimum pinned by the CAS clamp.
    renderer.setScissor(16,15,1,3)
    renderer.setScissorTest(true)
    renderer.setClearColor(new T.Color(.12,.12,.12))
    renderer.clear()
    renderer.setScissor(16,16,1,1)
    renderer.setClearColor(new T.Color(center,center,center))
    renderer.clear()
    renderer.setScissorTest(false)
    resolve.render(renderer,output,input,1/60,false)
    const rgba=new Uint8Array(4)
    renderer.readRenderTargetPixels(output,16,16,1,1,rgba)
    samples.push([resolve.uniforms.uReuse59.value,history.bytes,rgba[0]])
  }
  run(.29)
  run(.23)
  z.image.data[0]=222
  z.needsUpdate=true
  run(.23)
  camera.position.x=60
  run(.23)
  input.setSize(33,33);output.setSize(33,33)
  run(.23)
  ao.enabled=false
  run(.23)
  ao.enabled=true
  run(.23)
  run(.23)
  renderer.setRenderTarget(null)
  renderer.setClearColor(previous)
  for(const item of [resolve,input,output,z])item.dispose()
  return samples
}

/** One screen-space feature moves three pixels with a car while the camera
 * stays still. A camera-only reprojection samples the dark background. */
export function testCarMotion(renderer:T.WebGLRenderer){
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(45,1,.1,100)
  const car=new T.Group(), panel=new T.Mesh(new T.PlaneGeometry(1.2,1.2))
  car.position.z=-2
  car.add(panel)
  scene.add(car)
  const g=new T.WebGLRenderTarget(32,32,{
    type:T.HalfFloatType,depthTexture:new T.DepthTexture(32,32),
    minFilter:T.NearestFilter,magFilter:T.NearestFilter,
  })
  const ao={normalMaterial:new T.MeshNormalMaterial(),normalTexture:g.texture,depthTexture:g.depthTexture,enabled:true}
  const pass=hdrResolve(1,1,.1,new T.Vector4())
  const history=attachHistory(pass,camera,ao as unknown as GTAOPass,car)
  const input=new T.WebGLRenderTarget(32,32),output=input.clone()
  scene.overrideMaterial=ao.normalMaterial
  const clear=renderer.getClearColor(new T.Color())
  const bytes=new Uint8Array(4)
  function run(x:number) {
    car.position.x=(x-16)*4*Math.tan(Math.PI/8)/32
    renderer.setRenderTarget(g)
    renderer.render(scene,camera)
    renderer.setRenderTarget(input)
    renderer.setClearColor(new T.Color(.12,.12,.12))
    renderer.clear()
    renderer.setScissorTest(true)
    renderer.setScissor(x,15,1,3)
    renderer.setClearColor(new T.Color(.36,.36,.36))
    renderer.clear()
    renderer.setScissor(x,16,1,1)
    const v=x===13?.295:.23
    renderer.setClearColor(new T.Color(v,v,v))
    renderer.clear()
    renderer.setScissorTest(false)
    pass.render(renderer,output,input,1/60,false)
    renderer.readRenderTargetPixels(output,x,16,1,1,bytes)
    return [history.vehicles,bytes[0]]
  }
  const first=run(13),moved=run(16)
  history.clear()
  const fresh=run(16)
  renderer.setRenderTarget(null)
  renderer.setClearColor(clear)
  for(const item of [panel.geometry,panel.material,ao.normalMaterial,pass,g,input,output])item.dispose()
  return {first,moved,fresh}
}
