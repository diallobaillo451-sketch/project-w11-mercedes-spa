// Vérification de contact physique sur les limites propres aux circuits nouvellement ajoutés.
// TRACKDIR=/chemin/track_xxx node tests/circuit_collision.test.ts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Vehicle } from '../src/physics/vehicle.ts'
import { TrackSurface, newSample } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'

const dir = resolve(process.env.TRACKDIR ?? 'public/track') + '/'
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8'))
const raw = readFileSync(dir + 'surface.bin')
const track = new TrackSurface(meta, new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2))
if (existsSync(dir + 'barriers.bin')) {
  const bb = readFileSync(dir + 'barriers.bin')
  track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
}
const DT = 1 / 240

if (track.barriers) {
  const B = track.barriers
  const smp = newSample()
  let best: { s: number; d: number; score: number; x: number; z: number; side: number } | null = null
  for (let k = 0; k < B.n; k++) {
    const j = k * 4, x = (B.S[j] + B.S[j + 2]) * 0.5, z = (B.S[j + 1] + B.S[j + 3]) * 0.5
    track.sample(x, z, -1, smp)
    const side = Math.sign(smp.d)
    if (!side) continue
    const edge = side > 0 ? track.wr[smp.i] : track.wl[smp.i]
    const gap = Math.abs(smp.d) - edge
    if (gap < 0.5 || gap > 5 || Math.abs(smp.d) > 30) continue
    const score = Math.abs(gap - 1.25) + Math.abs(smp.d) * 0.001
    if (!best || score < best.score) best = { s: smp.s, d: smp.d, score, x, z, side }
  }
  assert.ok(best, 'aucun segment de barrière réelle proche du bord de piste pour créer un contact contrôlé')
  const c = track.centre(best!.s), nx = -c.tz * best!.side, nz = c.tx * best!.side
  const centerD = best!.d - best!.side * 1.05
  const car = new Vehicle(track)
  car.placeAt(best!.s, centerD, 0)
  car.vel[0] = nx * 12; car.vel[1] = 0; car.vel[2] = nz * 12
  let hitKind = 0, peakImpact = 0, damage = 0
  for (let i = 0; i < 240; i++) {
    car.step(DT, { throttle: 0, brake: 0, steer: 0 })
    if (car.hitKind) hitKind = car.hitKind
    peakImpact = Math.max(peakImpact, car.impact)
    damage = Math.max(damage, car.damage.total)
  }
  const outwardSpeed = car.vel[0] * nx + car.vel[2] * nz
  assert.ok(hitKind > 0 && peakImpact > 0.2, `aucun impact détecté sur les barrières réelles (kind=${hitKind}, impact=${peakImpact.toFixed(2)})`)
  assert.ok(outwardSpeed < 8, `la voiture traverse ou ne ralentit pas au contact (${outwardSpeed.toFixed(1)} m/s vers l’extérieur)`)
  console.log(`OK collision Nürburgring : ${B.n} segments chargés, segment testé à s=${best!.s.toFixed(0)} m / d=${best!.d.toFixed(1)} m, type=${hitKind}, impact=${peakImpact.toFixed(2)}, dégâts=${damage.toFixed(2)}, vitesse sortante=${outwardSpeed.toFixed(1)} m/s`)
} else {
  let best: { i: number; side: number; wall: number; s: number } | null = null
  for (let i = 0; i < track.N; i++) {
    const s = i * track.ds, [wl, wr] = track.walls(i, s)
    const side = wr >= wl ? 1 : -1, wall = Math.max(wl, wr)
    if (wall >= 6 && wall <= 35) { best = { i, side, wall, s }; break }
  }
  assert.ok(best, 'aucune limite murale utilisable dans surface.json')
  const c = track.centre(best!.s), nx = -c.tz * best!.side, nz = c.tx * best!.side
  const car = new Vehicle(track)
  car.placeAt(best!.s, best!.side * (best!.wall + 0.25), 0)
  car.vel[0] = nx * 12; car.vel[1] = 0; car.vel[2] = nz * 12
  let peakImpact = 0
  for (let i = 0; i < 8; i++) {
    car.step(DT, { throttle: 0, brake: 0, steer: 0 })
    peakImpact = Math.max(peakImpact, car.impact)
  }
  const outwardSpeed = car.vel[0] * nx + car.vel[2] * nz
  assert.ok(peakImpact > 0.2, `aucun impact détecté sur la limite murale (impact=${peakImpact.toFixed(2)})`)
  assert.ok(outwardSpeed < 8, `la voiture ne ralentit pas au contact de la limite murale (${outwardSpeed.toFixed(1)} m/s vers l’extérieur)`)
  console.log(`OK collision Shanghai : mur depuis surface.json à s=${best!.s.toFixed(0)} m / ±${best!.wall.toFixed(1)} m, impact=${peakImpact.toFixed(2)}, vitesse sortante=${outwardSpeed.toFixed(1)} m/s`)
}
