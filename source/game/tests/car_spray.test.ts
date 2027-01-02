// Embruns de pluie + feux de pluie (CarSpray) : émission, éclairage rouge, directionnalité du feu, bornes mémoire, absence de NaN.   node tests/car_spray.test.ts
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CarSpray, SPRAY_PLAYER } from '../src/render/carSpray.ts'

type Internals = { lightI: Float32Array; poolI: Float32Array; litK: Float32Array; lit: Float32Array; pos: Float32Array; size: Float32Array; life: Float32Array }
const inner = (s: CarSpray) => s as unknown as Internals
const RAIN = { rainRate: 9, wetness: 1, wind: [-2.2, 0, 1.6] }
const DRY = { rainRate: 0, wetness: 0, wind: [0, 0, 0] }
const cam = new THREE.Vector3(0, 2, 0)
const frame = (s: CarSpray, cars: [number, number, number, number, number, number, number, number][], w = RAIN, dt = 1 / 60, c = cam) => { s.begin(); for (const a of cars) s.push(...a); s.update(dt, c, w) }
// voiture qui roule vers −Z (avant = (0, −1)), à 20 m devant la caméra : la caméra est donc DERRIÈRE la voiture
const ahead = (id: number, z: number, water = 1.5): [number, number, number, number, number, number, number, number] => [id, 0, 0, z, 0, -1, 70, water]

// 1. piste sèche : ni gouttes, ni feu allumé
{ const s = new CarSpray(1500); for (let i = 0; i < 120; i++) frame(s, [ahead(3, -20, 0)], DRY); assert.equal(s.alive(), 0, 'sec : aucune goutte'); assert.equal(s.lightsOn, 0, 'sec : feu de pluie éteint') }

// 2. pluie : une voiture roule à 70 m/s vers −Z, la caméra la suit à 12 m derrière
{ const s = new CarSpray(1500); let z = -20
  for (let i = 0; i < 120; i++) { z -= 70 / 60; frame(s, [[3, 0, 0, z, 0, -1, 70, 1.5]], RAIN, 1 / 60, new THREE.Vector3(0, 2, z + 12)) }
  const n = s.alive(); assert.ok(n > 60, `pluie : des gouttes en vie (${n})`); assert.ok(n <= s.n, 'borné par le pool')
  assert.equal(s.lightsOn, 1, 'pluie : feu allumé')
  assert.ok(inner(s).lightI[3] > 0.9, 'caméra derrière la voiture : le feu est bien visible')
  assert.ok(inner(s).poolI[3] > 0.15, 'reflet sur piste mouillée (atténué en phase 5 : ×0,32)')
  const I = inner(s); let maxLit = 0, behind = 0, tot = 0, high = 0
  for (let i = 0; i < s.n; i++) {
    if (I.life[i] <= 0) continue
    assert.ok(Number.isFinite(I.pos[i * 3] + I.pos[i * 3 + 1] + I.pos[i * 3 + 2] + I.size[i]), 'pas de NaN')
    maxLit = Math.max(maxLit, I.lit[i]); tot++
    if (I.pos[i * 3 + 2] > z) behind++ // la voiture roule vers −Z : « derrière » = z plus grand
    if (I.pos[i * 3 + 1] > 1) high++
  }
  assert.ok(maxLit > 0.3 && maxLit <= 1, `gouttes teintées de rouge près du feu (${maxLit.toFixed(2)})`)
  assert.ok(behind / tot > 0.95, `le panache est derrière la voiture (${(100 * behind / tot).toFixed(0)} %)`)
  assert.ok(high / tot > 0.3, `le panache monte au-dessus de 1 m (${(100 * high / tot).toFixed(0)} %)`) }

// 3. le feu est directionnel : invisible de face, bien visible de derrière
{ const s = new CarSpray(800)
  frame(s, [ahead(SPRAY_PLAYER, -6),ahead(1, -8)])
  assert.equal(inner(s).lightI[SPRAY_PLAYER],0)
  assert.equal(inner(s).lightI[1],0)
  frame(s, [ahead(1, -10)])
  assert.ok(inner(s).lightI[1]>0 && inner(s).lightI[1]<1)
  frame(s, [ahead(1, -20)], RAIN, 1 / 60, new THREE.Vector3(0, 1.5, -60)) // caméra DEVANT la voiture
  assert.ok(inner(s).lightI[1] < 0.05, `vue de face : le feu de pluie est caché (${inner(s).lightI[1].toFixed(2)})`)
  frame(s, [ahead(1, -20)], RAIN, 1 / 60, new THREE.Vector3(0, 1.5, 0)) // derrière
  assert.ok(inner(s).lightI[1] > 0.9, 'vue de derrière : visible')
  frame(s, [ahead(1, -20)], RAIN, 1 / 60, new THREE.Vector3(0, 1.5, 100)) // loin derrière
  assert.ok(inner(s).lightI[1] > 0.9, 'à 120 m : toujours visible (point rouge au loin)')
  frame(s, [ahead(1, -20)], RAIN, 1 / 60, new THREE.Vector3(0, 1.5, 600)) // très loin
  assert.equal(inner(s).lightI[1], 0, 'à 620 m : éteint') }

// 4. distance : pas d'émission au-delà de 140 m, mais le feu reste visible
{ const s = new CarSpray(1500); for (let i = 0; i < 60; i++) frame(s, [ahead(5, -200)])
  assert.equal(s.alive(), 0, 'voiture à 200 m : pas de brume'); assert.ok(inner(s).lightI[5] > 0.5, 'mais son feu de pluie se voit') }

// 5. 20 voitures + joueur à plein régime pendant 20 s : mémoire bornée, tout fini, temps par image raisonnable
{ const s = new CarSpray(3600); const cars: Parameters<typeof frame>[1] = []
  for (let i = 0; i < 20; i++) cars.push(ahead(i, -8 - i * 6)); cars.push(ahead(SPRAY_PLAYER, -4))
  const t0 = performance.now(); for (let i = 0; i < 1200; i++) frame(s, cars); const ms = (performance.now() - t0) / 1200
  const I = inner(s); let bad = 0; for (let i = 0; i < s.n; i++) if (I.life[i] > 0 && !(Number.isFinite(I.pos[i * 3]) && Number.isFinite(I.size[i]) && I.lit[i] >= 0 && I.lit[i] <= 1)) bad++
  assert.equal(bad, 0, 'valeurs finies, éclairage dans [0, 1]'); assert.ok(s.alive() <= s.n)
  console.log(`charge : ${s.alive()}/${s.n} gouttes en vie, ${ms.toFixed(3)} ms par image (CPU, 21 voitures)`)
  assert.ok(ms < 4, `coût CPU raisonnable (${ms.toFixed(2)} ms)`) }

// 6. clear() : plus rien ; entrées invalides ignorées
{ const s = new CarSpray(800); for (let i = 0; i < 60; i++) frame(s, [ahead(2, -20)]); assert.ok(s.alive() > 0); s.clear(); assert.equal(s.alive(), 0)
  s.begin(); s.push(2, NaN, 0, 0, 0, -1, 70, 1); s.push(99, 0, 0, 0, 0, -1, 70, 1); s.push(-1, 0, 0, 0, 0, -1, 70, 1); s.update(1 / 60, cam, RAIN); assert.equal(s.alive(), 0, 'NaN et identifiants invalides ignorés') }

// 7. nuit / temps couvert : la brume s'assombrit
{ const s = new CarSpray(800); s.begin(); s.update(1 / 60, cam, RAIN, 0.3); const c = s.mistColor().clone(); s.update(1 / 60, cam, RAIN, 1); assert.ok(c.r < s.mistColor().r * 0.5, 'brume plus sombre la nuit') }
console.log('ok : embruns de pluie et feux de pluie')
