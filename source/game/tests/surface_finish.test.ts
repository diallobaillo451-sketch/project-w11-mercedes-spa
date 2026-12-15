import assert from 'node:assert/strict'
import { MeshStandardMaterial, ShaderLib } from 'three'
import { asphaltKind, applyAsphalt } from '../src/render/asphalt.ts'
import { daylight, finishGround } from '../src/render/circuitFinish.ts'
import { applyMobileGround, mobileGrain } from '../src/render/mobileGround.ts'
import { applyWet } from '../src/render/weatherfx.ts'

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
assert.ok(shader.fragmentShader.includes('wetM'))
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
