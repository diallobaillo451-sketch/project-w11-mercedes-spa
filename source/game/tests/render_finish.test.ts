import { blobTex, CONTACT_LENGTH, CONTACT_WIDTH } from '../src/render/contactShadow.ts'
import assert from 'node:assert/strict'
import { DirectionalLight, MeshStandardMaterial, MeshPhysicalMaterial, Mesh, PlaneGeometry, ShaderLib, Vector3, Texture } from 'three'
import { clipTall } from '../src/render/trackFixes.ts'
import type { Surface } from '../src/track/surface.ts'
import { asphaltKind, packGroove } from '../src/render/asphalt.ts'
import { detailKind } from '../src/render/detail.ts'
import { TRACK_GRID } from '../src/physics/env.ts'
import { finishStructure, landscape } from '../src/render/finish.ts'
import { followSun } from '../src/render/shadowGrid.ts'
import { readableLivery, setCarWetness } from '../src/render/livery.ts'
import { CIRCUITS } from '../src/core/circuit.ts'

const rubber = new Float32Array(2 * TRACK_GRID.NB)
const bytes = new Uint8Array([95, 0, 0, 0, 0, 0, 0, 0])
packGroove(bytes, rubber)
assert.equal(bytes[2], 0)
rubber[15] = 0.8
rubber[TRACK_GRID.NB + 10] = 0.8
packGroove(bytes, rubber)
assert.equal(bytes[0], 95)
assert.equal(bytes[2], 204)
assert.equal(bytes[1] + bytes[5], 255)
assert.ok(Math.abs((bytes[1] / 255 - 0.5) * 20 - 1.875) < 0.04)
assert.equal(asphaltKind('KerbMat.001', 'montreal'), 'kerb')
assert.equal(asphaltKind('asph.003', 'monza'), 'track')
assert.equal(detailKind('GrassMat', 'montreal'), 'grass')
assert.equal(detailKind('GrassbetonMat', 'montreal'), null)
assert.equal(detailKind('gravel_ext.001', 'nurburgring'), 'gravel')
for (const id of Object.keys(CIRCUITS)) assert.notDeepEqual(landscape(id), landscape())

const wall = new MeshStandardMaterial({ name: 'concrete-barrie-raw.001', roughnessMap: new Texture() })
finishStructure(wall)
assert.equal(wall.userData.finish, undefined)
wall.roughnessMap = null
finishStructure(wall)
assert.equal(wall.userData.finish, 'concrete')
const carbon = new MeshPhysicalMaterial({ name: 'MERCEDES_CARBON1' })
readableLivery(carbon)
const dry = carbon.roughness
setCarWetness(0.01)
setCarWetness(0)
assert.equal(carbon.roughness, dry)
setCarWetness(1)
assert.ok(carbon.roughness < dry)
carbon.dispose()
setCarWetness(0)
assert.ok(carbon.roughness < dry)

const sun = new DirectionalLight()
sun.shadow.mapSize.set(2048, 2048)
const d = new Vector3(0.3, 0.4, 0.7).normalize()
const right = new Vector3().crossVectors(sun.shadow.camera.up, d).normalize()
const up = new Vector3().crossVectors(d, right)
const pitch = (sun.shadow.camera.right - sun.shadow.camera.left) / 2048
for (const y of [-12, 0, 35, 102]) {
  const pos = new Vector3(-341, y, 1012)
  followSun(sun, d, pos)
  for (const axis of [right, up]) {
    const cell = sun.target.position.dot(axis) / pitch
    assert.ok(Math.abs(cell - Math.round(cell)) < 1e-8)
  }
  assert.ok(pos.distanceTo(sun.target.position) <= pitch * Math.SQRT1_2)
}

const contact = blobTex()
const alpha = (x: number, z: number) => {
  const { data, width, height } = contact.image
  const i = Math.floor((x / CONTACT_WIDTH + 0.5) * width)
  const j = Math.floor((0.5 - z / CONTACT_LENGTH) * height)
  return data[4 * (j * width + i) + 3]
}
for (const x of [-0.78, 0.78])
  for (const z of [-1.821, 1.821]) {
    assert.ok(alpha(x, z) > 220)
    assert.ok(alpha(x, z) > alpha(x, z * 0.75))
  }
assert.equal(alpha(0.99, 2.79), 0)
contact.dispose()
console.log('OK: groove, surface roles, finishes, rain lifecycle, shadow grid, tyre contacts')

const paints = ['MERCEDES_PAINT', 'ferrari_PAINT', 'mclaren_PAINT', 'williams_PAINT'].map(name => {
  const mat = new MeshPhysicalMaterial({ name, map: new Texture() })
  readableLivery(mat)
  return mat
})
assert.equal(new Set(paints.map(m => m.clearcoatRoughness)).size, 4)
const coats = paints.map(m => [m.clearcoat, m.clearcoatRoughness, m.roughness])
setCarWetness(1)
paints.forEach((m, i) => {
  assert.equal(m.ior,1.5)
  assert.equal(coats[i][0],1)
  assert.ok(coats[i][1]>=.03 && coats[i][1]<=.06)
  assert.ok(m.clearcoat===1 && m.clearcoatRoughness<coats[i][1])
})
setCarWetness(0)
assert.deepEqual(paints.map(m => [m.clearcoat, m.clearcoatRoughness, m.roughness]), coats)
paints.forEach(m => { m.map?.dispose(); m.dispose() })

// Interlagos shares the wall texture with the obsolete tall screen.
// Solid concrete must not turn the screen or the fence opaque again.
for(const mid of [68,82]){
  const m=new MeshStandardMaterial({alphaTest:.5,map:new Texture()})
  m.userData.w11_src='rmbla.004 M'+mid
  const mesh=new Mesh(new PlaneGeometry(4,8),m)
  const flat={sample(x,z,hint,to){to.h=0;to.i=0;return to}} as Surface
  assert.equal(clipTall(mesh,'spa',flat),false)
  assert.equal(clipTall(mesh,'interlagos',flat),mid===68)
  assert.equal(m.alphaTest,.5)
  const program={...ShaderLib.standard}
  m.onBeforeCompile(program as never,null as never)
  assert.equal(program.fragmentShader.includes('vW11h > 2.00'),mid===68)
  assert.equal(program.fragmentShader.includes('crust98'),mid===68)
  assert.equal(program.fragmentShader.includes('if(vW11h<.32)'),mid===68)
  assert.ok(program.fragmentShader.includes('#include <alphatest_fragment>'))
  m.map!.dispose();m.dispose();mesh.geometry.dispose()
}
