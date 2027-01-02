import { airTransfer } from '../src/render/air.ts'
import { DirectResolve } from '../src/render/edgeResolve.ts'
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
  const oldFog=T.ShaderChunk.fog_fragment,oldMap=T.ShaderChunk.tonemapping_fragment
  const air=airTransfer(oldMap,oldFog)
  T.ShaderChunk.fog_fragment=air.fog
  T.ShaderChunk.tonemapping_fragment=air.tone
  const results=[]
  for(const rain of [0,6]){
    const mood=WeatherGrade.mood({rainRate:rain,cloud:rain?1:.2},false)
    sceneGrade.update(mood)
    postGrade.update(mood)
    const ramp=[0,.003,.01,.03,.08,.18,.32,.6,1,2,4,8,24].map(y=>both([y,y,y]))
    const primary=[[1,0,0],[0,1,0],[0,0,1],[.05,1,1.4],[2.5,.1,0]].map(both)
    results.push({ramp,primary})
  }
  // Same air path for direct and HDR output. Above one exercises
  // conversion of the sky radiance provided in the renderer output space.
  const airFog=new T.FogExp2(new T.Color(.7,.82,1.3),.00052)
  scene.fog=airFog
  cam.far=2000
  cam.updateProjectionMatrix()
  const fog=[2,80,240,1000].map(distance=>{
    cam.position.z=distance
    return both([.022,.028,.031])
  })
  // Compare identical ray lengths (300/400/500 m triangle). A dark
  // standard surface isolates the radiance scattered along each ray.
  const hill=new T.Mesh(new T.PlaneGeometry(2000,2000),new T.MeshStandardMaterial({color:0}))
  scene.remove(mesh);scene.add(hill)
  const eye=new T.PerspectiveCamera(90,1,1,2000)
  const skyRay=(offsetX:number,offsetY:number,depth:number,density:number)=>{
    // Sample (16.5, 16.5) from bottom left. View offsets use top left.
    eye.setViewOffset(32,32,offsetX-.5,offsetY+.5,32,32)
    hill.position.z=-depth
    airFog.density=density
    renderer.setRenderTarget(input)
    renderer.render(scene,eye)
    const sample=new Uint16Array(4)
    renderer.readRenderTargetPixels(input,16,16,1,1,sample)
    return T.DataUtils.fromHalfFloat(sample[1])
  }
  const aerial=[skyRay(0,0,500,.00052),skyRay(12,0,400,.00052),
    skyRay(0,-12,400,.00052),skyRay(0,0,400,.003),skyRay(0,-12,400,.003)]
  renderer.setRenderTarget(null)
  hill.geometry.dispose();hill.material.dispose()
  T.ShaderChunk.fog_fragment=oldFog
  T.ShaderChunk.tonemapping_fragment=oldMap
  T.ShaderChunk.tonemapping_pars_fragment=oldTone
  T.ShaderChunk.colorspace_fragment=oldOut
  renderer.toneMapping=T.NoToneMapping
  for(const t of [input,filtered,resolve,output,mesh.material,mesh.geometry,check,lut])t.dispose()
  return {identity,lutPixel,results,fog,aerial}
}

// Periodic sign moving at a known number of pixels per frame.
// Compare the settled output to its known signal in linear space.
export function testMovingDetail(renderer:T.WebGLRenderer,speed=1.5,period=5){
  const N=40,cam=new T.PerspectiveCamera(60,1,.1,100)
  const depth=252/255,z=cam.near*cam.far/(cam.far*(1-depth)+cam.near*depth)
  const proj=cam.projectionMatrix.elements[0]
  const input=new T.WebGLRenderTarget(N,N),output=input.clone()
  const strip=new Uint8Array(N*4)
  const pattern=new T.DataTexture(strip,N,1)
  const plane=new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial({map:pattern}))
  const orth=new T.OrthographicCamera(-1,1,1,-1,.1,5)
  orth.position.z=1
  const map=new T.DataTexture(new Uint8Array([252,0,0,255]),1,1)
  map.needsUpdate=true
  const pass=hdrResolve(1,1,0,new T.Vector4())
  const history=attachHistory(pass,cam,{depthTexture:map,enabled:true} as unknown as GTAOPass)
  const row=new Uint8Array(20*4),signal=(x:number)=>.35+.068*Math.cos(2*Math.PI*x/period)
  let energy=0,ideal=0,error=0,samples=0
  for(let i=0;i<16;i++){
    const pan=i*speed
    cam.position.x=pan*2*z/(N*proj)
    cam.updateMatrixWorld()
    history.begin(N,N,1/60)
    const offset=-cam.projectionMatrix.elements[8]*N/2
    for(let x=0;x<N;x++){
      strip.fill(Math.round(signal(x+pan-offset)*255),4*x,4*x+3)
      strip[4*x+3]=255
    }
    pattern.needsUpdate=true
    renderer.setRenderTarget(input)
    renderer.render(plane,orth)
    pass.render(renderer,output,input,1/60,false)
    history.restore()
    if(i<8)continue
    renderer.readRenderTargetPixels(output,10,20,20,1,row)
    for(let x=0;x<20;x++){
      const target=signal(x+10+pan),sample=row[4*x]/255
      energy+=(sample-.35)*(target-.35)
      ideal+=(target-.35)**2
      error+=(sample-target)**2
      samples++
    }
  }
  renderer.setRenderTarget(null)
  for(const item of [map,pass,pattern,input,output,plane.geometry,plane.material])item.dispose()
  return {contrast:energy/ideal,rmse:Math.sqrt(error/samples)}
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
  const matrix=camera.projectionMatrix.clone(),inverse=camera.projectionMatrixInverse.clone()
  const pattern:number[][]=[]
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
  for(let n=0;n<4;n++){
    history.begin(33,33,1/60)
    pattern.push(camera.projectionMatrix.elements.slice(8,10))
    history.restore()
    if(!matrix.equals(camera.projectionMatrix) || !inverse.equals(camera.projectionMatrixInverse))
      throw Error('Jitter leaked outside the race pass')
  }
  if(pattern.some(([x,y])=>!x||!y)||pattern.flat().some(v=>Math.abs(v)>.02) ||
     pattern.reduce((a,p)=>a+p[0],0)!==0 || pattern.reduce((a,p)=>a+p[1],0)!==0)throw Error('Unbalanced sample pattern')
  history.begin(33,33,.5)
  if(!matrix.equals(camera.projectionMatrix))throw Error('Stale camera jitter')
  for(const item of [resolve,input,output,z])item.dispose()
  if(history.bytes)throw Error('History not released')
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


/** Read the real framebuffer. The ramp has both a one-pixel diagonal
 * staircase and an axis-aligned step. A flat patch must not pick up a tint. */
export function testDirect(renderer:T.WebGLRenderer){
  const edge=new DirectResolve()
  const gl=renderer.getContext()
  const sample=()=>{
    const pixels=new Uint8Array(32*32*4)
    gl.readPixels(0,0,32,32,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
    return pixels
  }
  const old=renderer.getClearColor(new T.Color())
  renderer.setRenderTarget(null)
  renderer.setClearColor(0x252525)
  renderer.clear()
  renderer.setScissorTest(true)
  renderer.setClearColor(0xededed)
  for(let y=0;y<32;y++){
    const x=y<16?y+2:18
    renderer.setScissor(x,y,32-x,1)
    renderer.clear()
  }
  renderer.setScissorTest(false)
  const before=sample()
  edge.render(renderer,0,.1)
  const after=sample()
  let changed=0,flat=0,line=0
  for(let i=0;i<32*32;i++){
    const d=Math.abs(before[4*i]-after[4*i])
    if(d>1)changed++
    if(i%32>21)flat=Math.max(flat,d)
    if(i>=20*32)line=Math.max(line,d)
  }
  const bytes=[edge.bytes]
  edge.render(renderer,3,.1)
  bytes.push(edge.bytes)
  renderer.setSize(33,32)
  renderer.clear()
  edge.render(renderer,0,.1)
  bytes.push(edge.bytes)
  edge.dispose()
  bytes.push(edge.bytes)
  renderer.setSize(32,32)
  renderer.setClearColor(old)
  return {changed,flat,line,bytes}
}
