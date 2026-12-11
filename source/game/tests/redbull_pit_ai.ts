// IA Red Bull Ring : 10 voitures entrent aux stands, s'arrêtent à LEUR case, 80 km/h tenus dans la limitation, retour en piste après la sortie.
// Usage : node tests/redbull_pit_ai.ts   (données : public/track_redbull)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TrackSurface } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
import { Pitlane } from '../src/track/pitlane.ts'
import { RaceSim, PIT_LIMIT } from '../src/race/sim.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { CIRCUITS } from '../src/core/circuit.ts'
const dir = 'public/track_redbull/', file = process.argv[2] ?? 'pitlane.json'
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), raw = readFileSync(dir + 'surface.bin')
const track = new TrackSurface(meta, new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)))
const bb = readFileSync(dir + 'barriers.bin'); track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
const pit = new Pitlane(JSON.parse(readFileSync(dir + file, 'utf8')), CIRCUITS.redbull.pit)
const line = buildRacingLine(track, 0, 1.0, 2.0)
const sim = new RaceSim({ track, line, pit, kind: 'race', player: 'ham', seed: 7, laps: 5, circuit: 'redbull' })
const ai = sim.cars.filter(r => !r.player).slice(0, 10)
for (const r of sim.cars) if (!ai.includes(r)) { r.out = 'test'; r.mode = 'garage' }
const res = ai.map(r => ({ code: r.code, minY: 1e9, vmaxLim: 0, back: false, endS: -1, stopP: -1, boxP: Math.round((sim as any).boxOf ? (sim as any).boxOf(r.team) : -1) }))
{ const C = (sim as any).ctrl; C.skipFormation?.(); C.go?.() }
let k = 0, entered = 0
for (; k < 60 * 400; k++) {
  if (k % (60 * 6) === 0 && entered < ai.length) { const r = ai[entered++]; if (r.mode !== 'pit') { sim.enterPit(r); r.v = Math.min(r.v, 24) } }   // entrée forcée : vitesse d'une vraie entrée (freinage avant la ligne)
  sim.step(1 / 60)
  ai.forEach((r, i) => { const o = res[i]
    if (r.mode === 'pit') { o.minY = Math.min(o.minY, r.wy); if (r.v < 0.3 && r.pitP > 50 && (o.stopP < 0 || Math.abs(r.pitP - o.boxP) < Math.abs(o.stopP - o.boxP))) o.stopP = Math.round(r.pitP); if (r.pitP >= pit.cum[pit.iIn] + 5 && r.pitP <= pit.cum[pit.iOut]) o.vmaxLim = Math.max(o.vmaxLim, r.v) }
    else if (o.minY < 1e8 && !o.back && r.mode !== 'garage') { o.back = true; o.endS = Math.round(r.s) } })
  if (res.every(o => o.back)) break
}
console.log(ai.map(r => r.mode + ':' + Math.round(r.s) + ':' + Math.round(r.pitP)).join(' '), (sim as any).ctrl?.phase, (sim as any).phase)
console.log(JSON.stringify({ file, seconds: +(k / 60).toFixed(0), limit: PIT_LIMIT, cars: res.map(o => ({ ...o, minY: +o.minY.toFixed(2), vmaxLim: +o.vmaxLim.toFixed(1) })) }))
for (const o of res) { assert.ok(o.back, `${o.code} doit ressortir des stands`); assert.ok(o.vmaxLim <= PIT_LIMIT + 0.4, `${o.code} : 80 km/h`); assert.ok(o.stopP >= 0 && (o.boxP < 0 || Math.abs(o.stopP - o.boxP) < 6), `${o.code} : arrêt à sa case`); assert.ok(o.endS > 300 && o.endS < 700, `${o.code} : retour en piste après la sortie`) }
console.log('IA RBR : arrêts aux stands OK')
