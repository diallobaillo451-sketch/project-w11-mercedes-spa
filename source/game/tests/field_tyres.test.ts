import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { Vehicle } from '../src/physics/vehicle.ts'
import { FlatSurface } from '../src/track/surface.ts'
import { bindFieldTyres, updateFieldTyres } from '../src/render/fieldTyres.ts'
import { cloneTyreMaterials, setTyreCompoundColor } from '../src/render/tyreColor.ts'
import { applyWearState, newWearUniforms } from '../src/render/tyreWearAi.ts'

const car = new Vehicle(new FlatSurface())
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
// Geometry and wheel binding only. The browser lab covers actual image decoding.
loader.register(parser => { parser.assignTexture = async () => null; return { name: 'geometry-only' } })
const teams = ['alfaromeo','alphatauri','ferrari','haas','mclaren','mercedes','racingpoint','redbull','renault','williams']
for (const team of teams) {
  const raw = readFileSync(resolve(process.env.W11_ASSETS ?? 'public', 'cars', team + '_lod1.glb'))
  const { scene } = await loader.parseAsync(Uint8Array.from(raw).buffer, '')
  const root = scene.clone()
  const materials = cloneTyreMaterials([root])
  const tyres = bindFieldTyres(root, materials, 1)
  assert.equal(tyres.length, 4, team)
  assert.equal(new Set(tyres.map(t => t.u)).size, 4)
  assert.ok(tyres[2].u.uHalfW.value > tyres[0].u.uHalfW.value, team)
  setTyreCompoundColor(materials, 'S')
  for (const mat of materials) if (!mat.map) assert.ok(mat.color.r < .05)
  updateFieldTyres(tyres, null, .5, .2, 60, .4, false, .016)
  assert.equal(tyres[0].u.uWear.value, .52)
  assert.equal(tyres[3].u.uWear.value, .48)
  car.wheels.forEach((w,i) => {
    Object.assign(w.tyre, { wear: .2 * i, dirt: .1 * i, blister: .05 * i, flatSpot: i === 1 ? .4 : 0 })
    w.contact = i !== 2
    w.fz = 3000
  })
  updateFieldTyres(tyres, car, 0, 0, 5, .2, false, 5)
  assert.ok(tyres[3].u.uWear.value > .59 && tyres[1].u.uWear.value < .21)
  assert.ok(tyres[3].u.uDirt.value > .29 && tyres[1].u.uFlat.value === .4)
  assert.equal(tyres[2].u.uSquash.value, 0)
  assert.ok(tyres[1].u.uSquash.value > 0)
  updateFieldTyres(tyres, null, 0, 0, 0, 0, true, .016)
  for (const {u} of tyres) for (const x of [u.uWear,u.uDirt,u.uFlat,u.uBlister,u.uSquash]) assert.equal(x.value, 0)
  console.log(team, 'OK')
}
const a = newWearUniforms(1), b = newWearUniforms(1)
const state = car.wheels[3].tyre
for (let i=0;i<30;i++) applyWearState(a,state,1/30)
for (let i=0;i<120;i++) applyWearState(b,state,1/120)
assert.ok(Math.abs(a.uWear.value - b.uWear.value) < 1e-8)
applyWearState(a, car.wheels[0].tyre, 1/120)
assert.equal(a.uWear.value, 0)
