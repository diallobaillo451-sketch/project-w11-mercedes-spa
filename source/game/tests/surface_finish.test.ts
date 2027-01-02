import assert from 'node:assert/strict'
import { BufferAttribute, Group, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderLib } from 'three'
import { asphaltKind, applyAsphalt } from '../src/render/asphalt.ts'
import { daylight, finishGround } from '../src/render/circuitFinish.ts'
import { applyMobileGround, mobileGrain } from '../src/render/mobileGround.ts'
import { prepTreeMaterial } from '../src/render/treesOrig.ts'
import { applyBakedAO } from '../src/render/bakedAO.ts'
import { applyWetGeneric, applyWet } from '../src/render/weatherfx.ts'

const tile = mobileGrain(), other = mobileGrain()
assert.deepEqual(tile.image.data, other.image.data)
assert.equal(tile.image.data.byteLength, 256 * 256 * 4)
assert.ok(tile.generateMipmaps)
const asphalt = new MeshStandardMaterial({name:'Sepang691Mtl_22', metalness:.2, roughness:.15})
for (let i=0; i<2; i++) finishGround(asphalt,'sepang')
assert.equal(asphalt.color.r, .47)
assert.equal(asphalt.metalness, 0)
assert.equal(asphalt.roughness, .82)
applyMobileGround(asphalt,'sepang',tile)
applyMobileGround(asphalt,'sepang',tile)
applyWet(asphalt)
const shader = { ...ShaderLib.standard, uniforms: {} }
asphalt.onBeforeCompile(shader as never, null as never)
assert.equal(shader.fragmentShader.match(/uniform sampler2D uGrain47/g)?.length,1)
assert.equal(shader.fragmentShader.match(/texture2D\(uATrk,/g)?.length,1)
assert.ok(shader.fragmentShader.includes('4. * surface52.b'))
const dryIndex = shader.fragmentShader.indexOf('roughnessFactor - micro47')
assert.ok(dryIndex > 0 && shader.fragmentShader.indexOf('roadWaterRoughness(waterMm',dryIndex) > dryIndex)
applyWetGeneric(asphalt)
assert.equal(asphalt.userData.wetg,undefined)
const tree = new MeshStandardMaterial({name:'trees1', alphaTest:.5, vertexColors:true})
prepTreeMaterial(tree,true)
tree.userData.treeOrig = true
for (let tileIndex=0; tileIndex<2; tileIndex++) {
  const geom = new PlaneGeometry()
  geom.setAttribute('color',new BufferAttribute(new Float32Array(geom.attributes.position.count*3).fill(.7),3))
  const root = new Group().add(new Mesh(geom,tree))
  applyBakedAO(root)
  const assembled = {...ShaderLib.standard,uniforms:{}}
  tree.onBeforeCompile(assembled as never,null as never)
  assert.ok(assembled.fragmentShader.includes('uCut'))
  assert.ok(assembled.vertexShader.includes('vTree = aTree.xy'))
  assert.equal(assembled.vertexShader.match(/attribute float aoBake/g)?.length,1)
  geom.dispose()
}
tree.dispose()
assert.equal(asphalt.userData.mobileGround,'track')
for (const n of [85,86]) {
  const decal = new MeshStandardMaterial({name:'Sepang691Mtl_'+n,transparent:true})
  finishGround(decal,'sepang')
  const opacity = decal.opacity
  finishGround(decal,'sepang')
  assert.equal(decal.opacity,opacity)
  assert.ok(opacity > 0 && opacity < 1 && !decal.depthWrite)
  assert.equal(applyAsphalt(decal,'sepang'),null)
  applyMobileGround(decal,'sepang',tile)
  assert.equal(decal.userData.mobileGround, undefined)
  decal.dispose()
}
assert.equal(asphaltKind('asph.003','nurburgring'),'track')
assert.equal(asphaltKind('lines.003','nurburgring'),'paint')
assert.equal(asphaltKind('curb_misc_new.001','nurburgring'),'kerb')
assert.equal(asphaltKind('walls_new.001','nurburgring'),null)
assert.notDeepEqual(daylight('sepang'),daylight('nurburgring'))
for (const m of [asphalt,tile,other]) m.dispose()
console.log('OK · grain mobile, mouillé, couches de Sepang, marquages et lumière')
