import assert from 'node:assert/strict'
import * as T from 'three'
import { linearMaps,roadLight,roadSampler } from '../src/render/optics.ts'
import { finishArchitecture } from '../src/render/architecture.ts'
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
console.log('Optics, window registration, performance fallback and per-wheel uniforms OK')
