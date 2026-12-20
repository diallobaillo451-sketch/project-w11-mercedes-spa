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
