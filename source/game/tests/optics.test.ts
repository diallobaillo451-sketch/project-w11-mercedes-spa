import assert from 'node:assert/strict'
import * as T from 'three'
import { linearMaps,roadLight,roadSampler,roadTextureRole } from '../src/render/optics.ts'
import { blobTex,playerShadow } from '../src/render/contactShadow.ts'
import { hdrResolve,linearGrade } from '../src/render/hdrResolve.ts'
import { finishArchitecture } from '../src/render/architecture.ts'
import { wireCoverage } from '../src/render/trackFixes.ts'
import { facadeBase,windowFrames } from '../src/render/facades.ts'
import { bindRimExposure } from '../src/render/wheelExposure.ts'
import { resolveLook } from '../src/render/circuitFinish.ts'
import { CIRCUITS } from '../src/core/circuit.ts'

const albedo=new T.Texture(),normal=new T.Texture()
albedo.colorSpace=normal.colorSpace=T.SRGBColorSpace
const data=new T.Texture()
data.colorSpace=T.SRGBColorSpace
const road=new T.MeshPhysicalMaterial({map:albedo,normalMap:normal,roughnessMap:data,metalnessMap:data})
linearMaps(road)
assert.equal(albedo.colorSpace,T.SRGBColorSpace)
assert.equal(normal.colorSpace,T.NoColorSpace)
assert.equal(data.colorSpace,T.NoColorSpace)
roadSampler(albedo,16)
assert.equal(albedo.anisotropy,16)
assert.equal(albedo.minFilter,T.LinearMipmapLinearFilter)
assert.equal(albedo.generateMipmaps,true)
const compressed=new T.CompressedTexture()
roadSampler(compressed,8)
assert.equal(compressed.minFilter,T.LinearFilter)
assert.equal(compressed.generateMipmaps,false)
assert.equal(compressed.anisotropy,8)
const unknown=new T.MeshBasicMaterial({name:'Sepang691Mtl_88'})
unknown.userData.w11_class='kerb'
assert.ok(roadTextureRole(unknown))
assert.ok(roadTextureRole(new T.MeshBasicMaterial({name:'paint_RumbleStrip.001'})))
assert.ok(!roadTextureRole(new T.MeshBasicMaterial({name:'grandstand_001'})))
roadSampler(albedo,32)
assert.equal(albedo.anisotropy,16)
const ver=albedo.version
roadSampler(albedo,16)
assert.equal(albedo.version,ver)
road.bumpMap=road.map
road.clearcoatNormalMap=new T.Texture()
road.clearcoatNormalMap.colorSpace=T.SRGBColorSpace
linearMaps(road)
assert.equal(road.map?.colorSpace,T.SRGBColorSpace)
assert.equal(road.clearcoatNormalMap.colorSpace,T.NoColorSpace)
compressed.userData.cpuFreed=true
const version=compressed.version
roadSampler(compressed,16)
assert.equal(compressed.version,version)
assert.equal(compressed.anisotropy,8)
function compile(m:T.Material){
  const shader={...T.ShaderLib.physical,uniforms:{}}
  m.onBeforeCompile(shader as never,null as never)
  return shader
}
const meshWire=new T.MeshStandardMaterial({map:albedo,alphaTest:.5})
wireCoverage(meshWire,true)
assert.equal(meshWire.alphaToCoverage,false)
meshWire.userData.w11_class='fence'
wireCoverage(meshWire,false)
assert.equal(meshWire.alphaToCoverage,false)
wireCoverage(meshWire,true)
wireCoverage(meshWire,true)
assert.equal(meshWire.alphaToCoverage,true)
assert.equal(compile(meshWire).fragmentShader.match(/float coverage89=/g)?.length,1)
assert.equal(meshWire.alphaTest,.5)
for(const name of ['M4','M44']){
  const shell=new T.MeshPhysicalMaterial({map:albedo})
  shell.userData={w11_src:'rmbla.004 '+name,w11_class:'building'}
  finishArchitecture(shell,'interlagos')
  assert.equal(shell.userData.finish52,name==='M4'?'suite':'cladding')
  const code=compile(shell).fragmentShader
  assert.equal(code.includes('glazing89'),name==='M4')
  assert.equal(code.includes('sheet89'),name==='M44')
}
roadLight(road,.605,false)
roadLight(road,.605,false)
assert.equal(compile(road).fragmentShader.split('radiance *= 2.000').length,2)
assert.equal(resolveLook(CIRCUITS.spa,new URLSearchParams()).tm,'aces')
assert.equal(resolveLook(CIRCUITS.spa,new URLSearchParams('tm=gt7')).tm,'gt7')
assert.equal(resolveLook(CIRCUITS.marina,new URLSearchParams()).sun,CIRCUITS.marina.night?.moon)

const root=new T.Group()
const glass=new T.MeshStandardMaterial({name:'Hotel.glasses.001'})
const mesh=new T.Mesh(new T.PlaneGeometry(3,3.8),glass)
root.add(mesh)
root.position.set(0,320,-100)
mesh.rotation.y=.36
mesh.position.set(3,2,1)
root.updateMatrixWorld()
finishArchitecture(glass,'silverstone')
facadeBase(mesh)
assert.equal(glass.roughness,.05)
assert.match(compile(glass).fragmentShader,/hitT74/)
const height=mesh.geometry.attributes.aBase74
assert.deepEqual([height.getX(0),height.getX(2)],[Math.round(3.8*256),0])
const tower=new T.Mesh(new T.PlaneGeometry(10,32,1,2))
facadeBase(tower)
assert.equal(tower.geometry.attributes.aBase74.getX(2)/256,16)
windowFrames(root,'spa',true)
assert.equal(root.children.length,1)
windowFrames(root,'silverstone',true)
const frames=root.getObjectByName('window_reveals') as T.InstancedMesh
assert.equal(frames.count,1)
const registered=mesh.geometry.attributes.aBase74
assert.equal(registered.itemSize,4)
assert.deepEqual([registered.getX(0),registered.getY(0),registered.getZ(0),registered.getW(0)],[1,255,768,973])
assert.equal(registered.getY(2),1)
const singapore=new T.MeshStandardMaterial({name:'11001Mtl_7',alphaTest:.5})
finishArchitecture(singapore,'marina')
assert.equal(singapore.userData.finish52,'suite')
assert.equal(singapore.alphaTest,.5)
assert.match(compile(singapore).fragmentShader,/band75=fract\(vMapUv.y\)/)
const matrix=new T.Matrix4()
frames.getMatrixAt(0,matrix)
assert.ok(new T.Vector3().setFromMatrixPosition(matrix).distanceTo(mesh.position)<.001)
assert.equal(frames.castShadow,true)
mesh.rotation.x=.8
root.remove(frames)
root.updateMatrixWorld()
windowFrames(root,'silverstone',true)
assert.equal(root.children.length,1)
const rim=new T.MeshStandardMaterial({name:'team_wheel_hub'})
const wheel=new T.Mesh(new T.BoxGeometry(),rim)
const speed={value:17},owned:T.MeshStandardMaterial[]=[]
bindRimExposure(wheel,speed,owned)
assert.equal(owned.length,1)
assert.notEqual(wheel.material,rim)
assert.equal((compile(wheel.material).uniforms as {uSpin?:unknown}).uSpin,speed)
assert.doesNotMatch(compile(rim).fragmentShader,/uExposure74/)
const filtered=compile(wheel.material)
assert.ok(filtered.fragmentShader.includes('curve86=radial86'))
assert.match(filtered.fragmentShader,/normal=normalize\(mix\(normal,mean87,.94\*spoke87\)\)/)
assert.match(filtered.vertexShader,/vRadius87=normalMatrix\*vec3/)
assert.equal(filtered.fragmentShader.match(/textureGrad\(map,/g)?.length,4)
const contact=playerShadow(blobTex())
const shader={...T.ShaderLib.basic,uniforms:{} as Record<string,{value:T.Vector4}>}
contact.material.onBeforeCompile(shader as never,null as never)
assert.ok(shader.vertexShader.includes('dot(weights86,contactTravel)'))
assert.ok(shader.fragmentShader.includes('opacity*ao86'))
const ride=[.06,.04,.05,.05].map(c=>({c}))
const loads=[false,true,true,true].map(contact=>({contact,fz:4900}))
contact.followGround(ride,loads,40,50,0,1)
assert.ok(shader.uniforms.contactTravel.value.clone().sub(new T.Vector4(.02,0,0,0)).length()<1e-6)
const load=shader.uniforms.contactLoad.value
assert.ok(load.x<.0001 && load.y===1 && load.z===1 && load.w===1)
assert.equal(contact.material.opacity,.96)
for(const w of loads) w.contact=false
contact.followGround(ride,loads,40,50,.12,.016)
assert.ok(contact.material.opacity>0 && contact.material.opacity<.96)
contact.followGround(ride,loads,40,50,.12,1)
assert.ok(contact.material.opacity<1e-5)
contact.resetGround()
assert.equal(contact.position.y,.025)
assert.equal(shader.uniforms.contactTravel.value.length(),0)
assert.equal(load.length(),2)
const resolve=hdrResolve(1,1,.25,new T.Vector4())
assert.ok(resolve.material.fragmentShader.includes(linearGrade('c','sat','con')))
resolve.dispose()
console.log('Optics, window registration, performance fallback and per-wheel uniforms OK')
