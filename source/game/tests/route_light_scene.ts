import * as T from 'three'
import { GridReflections } from '../src/render/gridReflections.ts'
import { GantryLight } from '../src/render/gantryLight.ts'
import { bindPitSignal,pitHeads } from '../src/render/pitSignals.ts'
import { testOutput,testTemporal,testCarMotion,testDirect,testMovingDetail } from './hdr_scene.ts'
import { RouteLighting,routeLayout } from '../src/render/routeLighting.ts'
import { applyMobileGround,mobileGrain } from '../src/render/mobileGround.ts'
import { applyAsphalt,asphaltU } from '../src/render/asphalt.ts'
import { preparePavement } from '../src/render/pavement.ts'
import { filterBloom } from '../src/render/bloomFilter.ts'
import { finishArchitecture } from '../src/render/architecture.ts'
import { applyWet,applyWetGeneric } from '../src/render/weatherfx.ts'
import { glossPaint,setPaintTier } from '../src/render/livery.ts'
import type { TrackSurface } from '../src/track/surface.ts'

const renderer=new T.WebGLRenderer()
renderer.setSize(32,32)
const target=new T.WebGLRenderTarget(32,32)
const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1,.1,10)
camera.position.set(0,2,.1)
camera.lookAt(0,0,0)
const g=new T.PlaneGeometry(3,3)
g.rotateX(-Math.PI/2)
g.setAttribute('aSD', new T.Float32BufferAttribute([0,0,1,0,0,1,0,0,1,0,0,1],3))
const light=new T.DirectionalLight(0xffffff,1.7)
light.position.y=3
scene.add(light)
const sky=new T.Scene()
sky.background=new T.Color(.24,.24,.24)
const pm=new T.PMREMGenerator(renderer)
const env=pm.fromScene(sky,0,.1,100,{size:32})
scene.environment=env.texture
renderer.setRenderTarget(target)
const {width,height}=routeLayout(48)
const pixels=new Uint8Array(width*height*4)
for(let i=0;i<width*height;i++){
  pixels[4*i]=i%width<98?225:10
  pixels[4*i+3]=255
}
const atlas=new T.DataTexture(pixels,width,height)
const vis=new T.DataTexture(new Uint8Array([128,0,120,255]),1,1)
const state=new T.DataTexture(new Uint8Array(4),1,1)
for(const t of [atlas,vis,state])t.needsUpdate=true
const field=new RouteLighting({length:48} as TrackSurface,false,atlas,vis,new T.DataTexture(new Uint8Array([128,128,0,255]),1,1),'spa')
field.uniforms.uFinish57.value.needsUpdate=true
const grain=mobileGrain()
asphaltU.uATrk.value=state
asphaltU.uAMic.value=grain
asphaltU.uABrk.value=state
asphaltU.uATP.value.w=1
const read=()=>{
  const pix=new Uint8Array(4)
  renderer.render(scene,camera)
  renderer.readRenderTargetPixels(target,16,16,1,1,pix)
  return pix
}
import { gridShadow } from '../src/render/contactShadow.ts'
// A covered road should keep the footprint without the three sun slices.
const foot=new T.DataTexture(new Uint8Array([255,255,255,48]),1,1)
foot.needsUpdate=true
const contact=gridShadow(new T.Vector3(0,1,0),light,false,foot,field)
const shadow=new T.Mesh(g,contact)
scene.background=new T.Color(1,1,1)
scene.add(shadow)
const covered=read()[0]
field.uniforms.uRoute57.value.w=0
const open=read()[0]
light.intensity=0
const night=read()[0]
light.intensity=1.7
field.uniforms.uRoute57.value.w=1
scene.remove(shadow)
scene.background=null
foot.dispose();contact.dispose()
Object.assign(window,{shadowResult:{covered,open,night}})
const materials=[]
const structures=[]
const seam=[]
for(const tier of ['low','medium','high','ultra']) for(const name of ['asph_new','kerb_new','merc1','ferrari_paint','mclaren_paint','williams_paint','carbon','tyre','hub','visor']){
  setPaintTier(tier)
  const m=new T.MeshPhysicalMaterial({name,map:grain})
  const obj=new T.Mesh(g,m)
  scene.add(obj)
  const road = name==='asph_new' || name==='kerb_new'
  if(!road) glossPaint(m)
  else {
    if(tier==='low')applyMobileGround(m,'spa',grain)
    else applyAsphalt(m,'spa')
    applyWet(m)
  }
  if(road && (tier==='high'||tier==='ultra'))m.diffuseRoughness=.46
  const mirror=new GridReflections()
  mirror.limit=tier==='low'?2:5
  if(name==='asph_new' && (tier==='low'||tier==='medium'))mirror.patchReceiver(m,tier==='low'?'compact':'road')
  mirror.patch(m)
  field.patch(m,road)
  field.setStudio(false)
  const on=read()[1]
  if(name==='merc1' && tier==='low'){
    for(const s of [-.01,24,48.01]){
      field.uniforms.uCarSD57.value.set(s,0)
      seam.push(read()[0])
    }
  }
  field.setStudio(true)
  materials.push([tier,name,on,read()[1]])
  scene.remove(obj)
  m.dispose()
}
for(const name of ['walls','grails','glass','box-door','grandstand','tentrail_48','rmbla.004 M4','rmbla.004 M44']){
  const m=new T.MeshStandardMaterial({name,map:grain})
  const pits=name.startsWith('rmbla.')
  if(pits)m.userData={w11_src:name,w11_class:'building'}
  finishArchitecture(m,pits?'interlagos':name==='tentrail_48'?'yas':'spa')
  applyWetGeneric(m)
  field.patchStructure(m)
  field.setStudio(false)
  const obj=new T.Mesh(g,m)
  scene.add(obj)
  structures.push([name,m.userData.route57,...read()])
  scene.remove(obj)
  m.dispose()
}
// Read the actual material inputs, without a display curve or sun highlight.
// For both packed scan paths, high and low points should separate on dry
// pavement and under shallow water, then converge when fully flooded.
const mineral=[]
for(const low of [true,false]){
  const texel=new Uint8Array([128,128,128,128])
  const road=new T.DataTexture(texel,1,1)
  const maps={road,gravel:null,dispose:()=>road.dispose()}
  const m=new T.MeshPhysicalMaterial({name:'asph_new.001',map:grain})
  preparePavement(m,'spa')
  if(low)applyMobileGround(m,'spa',grain,maps)
  else applyAsphalt(m,'spa',maps)
  field.patch(m,true)
  field.setStudio(false)
  const old=m.onBeforeCompile
  m.onBeforeCompile=(sh,r)=>{
    old.call(m,sh,r)
    sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>',
      `gl_FragColor=vec4(roughnessFactor,${low?'pool':'aPud'},bed90.x+.5,1.);`)
  }
  const obj=new T.Mesh(g,m)
  const eye=new T.OrthographicCamera(-.02,.02,.02,-.02,.1,3)
  eye.position.set(0,1,.001)
  eye.lookAt(0,0,0)
  scene.add(obj)
  const samples=[]
  for(const mm of [0,1.5,3]){
    state.image.data[2]=Math.round(255*mm/4)
    state.needsUpdate=true
    for(const level of [48,208]){
      texel[2]=256-level;texel[3]=level;road.needsUpdate=true
      renderer.render(scene,eye)
      const rgba=new Uint8Array(4)
      renderer.readRenderTargetPixels(target,16,16,1,1,rgba)
      samples.push([...rgba])
    }
  }
  mineral.push(samples)
  state.image.data[2]=0;state.needsUpdate=true
  scene.remove(obj);m.dispose();maps.dispose()
}
// Isolate the received HDR light on a horizontal road, without tone mapping.
// The same distant panel must disappear on a dry road, behind its plane
// and when the optional high-cost reflection path is suspended.
const panelSamples=[]
for(const low of [true,false]){
  const lamp=new GantryLight()
  const face=new T.DataTexture(new Uint8Array([0,255,0,255]),1,1)
  face.needsUpdate=true
  const m=new T.MeshPhysicalMaterial({name:'asph_new.001',map:grain})
  if(low)applyMobileGround(m,'spa',grain)
  else applyAsphalt(m,'spa')
  field.patch(m,true)
  field.setStudio(false)
  lamp.patch(m,face,low,false,true)
  const old=m.onBeforeCompile
  m.onBeforeCompile=(sh,r)=>{
    old.call(m,sh,r)
    sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>',
      'gl_FragColor=vec4(radiance,1.);')
  }
  const obj=new T.Mesh(g,m)
  const eye=new T.PerspectiveCamera(42,1,.1,15)
  eye.position.set(0,1.4,3.8)
  eye.lookAt(0,0,0)
  scene.add(obj)
  lamp.uniforms.uCenter98.value.set(0,1.85,-5,1)
  lamp.uniforms.uSpan98.value.set(1,0,9,3)
  lamp.uniforms.uPrint98.value.set(2,.9,.1)
  const sample=(wet:boolean,level:number)=>{
    field.uniforms.uQuality57.value=level
    state.image.data[2]=wet?240:0
    state.needsUpdate=true
    renderer.render(scene,eye)
    const pix=new Uint8Array(4)
    renderer.readRenderTargetPixels(target,16,16,1,1,pix)
    return pix[1]
  }
  const green=sample(true,0),fallback=sample(true,3),dry=sample(false,0)
  lamp.uniforms.uSpan98.value.x=-1
  const back=sample(true,0)
  lamp.uniforms.uCenter98.value.w=0
  const right=lamp.uniforms.uRight98.value
  right.origin.set(0,1.85,-5,1)
  right.axis.set(1,0,9,0)
  right.ink.set(2,.9,.1,1.5)
  field.uniforms.uAnchor57.value.z=-1
  const wall=sample(true,0),lightMode=sample(true,2)
  field.uniforms.uAnchor57.value.z=1
  panelSamples.push({green,fallback,dry,back,wall,lightMode,otherSide:sample(true,0)})
  field.uniforms.uAnchor57.value.z=0
  state.image.data[2]=0;state.needsUpdate=true
  scene.remove(obj);m.dispose();face.dispose()
}
Object.assign(window,{panelSamples})
// Reflection of a rival on a smooth vertical panel. Changing its colour
// must change the lobe, and an adaptive quality cut must clear the effect.
const reflected=[],receivers=[]
{
  const sheet=new T.PlaneGeometry(3,3)
  sheet.rotateY(Math.PI/2)
  const paint=new T.MeshPhysicalMaterial({name:'ferrari_PAINT',roughness:.22,color:0x101010,clearcoat:1,clearcoatRoughness:.14})
  const panel=new T.Mesh(sheet,paint)
  const field=new T.Group(),other=new T.Group(),mirror=new GridReflections()
  field.name='field'
  other.userData.team60='mclaren'
  other.position.x=2.7
  field.add(other)
  scene.add(panel,field)
  camera.position.set(1.5,.5,0)
  camera.lookAt(0,.5,0)
  mirror.patch(paint)
  const rgb=new Uint8Array([255,0,0,255])
  const t=new T.DataTexture(rgb,1,1)
  t.needsUpdate=true
  mirror.uniforms.uGrid63.value=t
  mirror.uniforms.uAtlasReady63.value=true
  mirror.update(scene,panel,'ferrari',camera,0)
  reflected.push([...read()])
  rgb.set([0,0,255,255]);t.needsUpdate=true
  reflected.push([...read()])
  mirror.update(scene,panel,'ferrari',camera,2)
  reflected.push([...read()])
  scene.remove(panel,field)
  mirror.dispose();sheet.dispose();paint.dispose()
}
// Trace a red/blue vehicle in a pane and in a water film. Fixed specular
// inputs isolate vehicle radiance from the look and from the actual weather.
for(const surface of ['window','compact','road'] as const){
  const mirror=new GridReflections()
  const plane=new T.PlaneGeometry(5,5)
  const glass=surface==='window'
  plane.rotateX(glass?0:-Math.PI/2)
  const m=new T.MeshPhysicalMaterial({roughness:.07,color:0x101010})
  const wet={value:2}
  m.onBeforeCompile=sh=>{
    sh.uniforms.testFilm=wet
    sh.fragmentShader='uniform float testFilm;\n'+sh.fragmentShader.replace('#include <common>',`#include <common>
      #define waterMm testFilm
      #define aWmm testFilm
      #define aPud 0.
      #define uPlW 0.`)
  }
  mirror.patchReceiver(m,surface)
  const receiver=new T.Mesh(plane,m),car=new T.Group()
  scene.add(receiver)
  camera.position.set(0,glass?.5:1.0,4)
  camera.lookAt(0,glass?.5:0,0)
  car.position.z=glass?3.7:-4.3
  const rgb=new Uint8Array([255,0,0,255])
  const tex=new T.DataTexture(rgb,1,1)
  tex.needsUpdate=true
  mirror.uniforms.uGrid63.value=tex
  mirror.uniforms.uAtlasReady63.value=true
  mirror.update(scene,car,'ferrari',camera,0)
  const red=[...read()]
  rgb.set([0,0,255,255]);tex.needsUpdate=true
  const blue=[...read()]
  camera.setViewOffset(32,32,-.5,.5,32,32)
  const dark=read()[0]
  car.userData.rain75=1
  mirror.update(scene,car,'ferrari',camera,0)
  const lit=read()[0]
  camera.clearViewOffset()
  car.userData.rain75=0
  mirror.update(scene,car,'ferrari',camera,0)
  wet.value=0
  const dry=[...read()]
  mirror.update(scene,car,'ferrari',camera,2)
  const off=[...read()]
  receivers.push({surface,red,blue,dry,off,dark,lit})
  scene.remove(receiver)
  plane.dispose();m.dispose();mirror.dispose()
}
// At quarter resolution a 2x2 glint in a 4x4 box must bloom less
// than a broad light of equal radiance. Check both HDR extraction shaders.
const bloom=[]
const values=new Float32Array(4*4*4)
const src=new T.DataTexture(values,4,4,T.RGBAFormat,T.FloatType)
const single=new T.WebGLRenderTarget(1,1)
renderer.setRenderTarget(single)
for(const night of [true,false]){
  const m=new T.ShaderMaterial({
    uniforms:{tDiffuse:{value:src},luminosityThreshold:{value:1.5}},
    vertexShader:'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(uv*2.-1.,0.,1.);}',
    side:T.DoubleSide,
  })
  filterBloom(m,night,null)
  const obj=new T.Mesh(g,m)
  scene.add(obj)
  for(const [background,peak] of [[1,1],[1,48],[48,48]]){
    values.fill(background)
    for(const i of [0,1,4,5])values.fill(peak,i*4,i*4+4)
    src.needsUpdate=true
    const px=new Uint8Array(4)
    renderer.render(scene,camera)
    renderer.readRenderTargetPixels(single,0,0,1,1,px)
    bloom.push(px[0])
  }
  scene.remove(obj)
  m.dispose()
}
single.dispose()
src.dispose()
// Sample both original lens centres and the unaffected housing. Toggle
// the uniform between frames, without rebuilding the material or mesh.
const fixtures:Record<string,number[][]>={}
for(const id of ['marina','yas']){
  const [tile,,heads]=pitHeads[id]
  const [x,z,green,red]=heads[0],release={value:0}
  const bulb=new T.MeshStandardMaterial({name:'Merged_materials'})
  bindPitSignal(bulb,id,tile,release)
  const test=new T.Scene(),eye=new T.OrthographicCamera(-.1,.1,.1,-.1,.1,2)
  const plane=new T.Mesh(new T.PlaneGeometry(1,2),bulb)
  plane.position.set(x,(green+red)/2,z)
  test.add(plane)
  renderer.setRenderTarget(target)
  const pixels:number[][]=[]
  for(const open of [0,1])for(const y of [green,red,plane.position.y]){
    release.value=open
    eye.position.set(x,y,z+1)
    const rgb=new Uint8Array(4)
    renderer.render(test,eye)
    renderer.readRenderTargetPixels(target,16,16,1,1,rgb)
    pixels.push([...rgb])
  }
  fixtures[id]=pixels
  plane.geometry.dispose()
  bulb.dispose()
}
Object.assign(window,{probeResult:{mineral,fixtures,receivers,reflected,direct:testDirect(renderer),colors:testOutput(renderer),temporal:testTemporal(renderer),motion:testCarMotion(renderer),detail:testMovingDetail(renderer),fast:testMovingDetail(renderer,6.6,3.8),materials,structures,seam,bloom,error:renderer.getContext().getError()}})
for(const item of [g,field,grain,state,target,env,pm,renderer])item.dispose()
