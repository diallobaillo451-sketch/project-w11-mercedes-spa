// IA Yas : arrêts aux stands avec la sortie par le tunnel (pitlane.json par défaut ou fichier donné). Pour 6 voitures : entrée, arrêt au box,
// passage au fond du tunnel (hauteur posée ≤ −3 m sous le virage 1), 80 km/h tenus jusqu'à la fin de la limitation, retour en piste à la sortie.
// Usage : node tests/yas_pit_tunnel_ai.ts [fichier]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TrackSurface } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
import { Tunnel } from '../src/track/tunnel.ts'
import { Pitlane } from '../src/track/pitlane.ts'
import { RaceSim, PIT_LIMIT } from '../src/race/sim.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { CIRCUITS } from '../src/core/circuit.ts'
const dir = 'public/track_yas/', file = process.argv[2] ?? 'pitlane.json'
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), raw = readFileSync(dir + 'surface.bin')
const track = new TrackSurface(meta, new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)))
const bb = readFileSync(dir + 'barriers.bin'); track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
track.tunnel = new Tunnel(JSON.parse(readFileSync(dir + 'tunnel.json', 'utf8')))
const pit = new Pitlane(JSON.parse(readFileSync(dir + file, 'utf8')), CIRCUITS.yas.pit)
const line = buildRacingLine(track, 0, 1.0, 2.0)
const sim = new RaceSim({ track, line, pit, kind: 'race', player: 'ham', seed: 7, laps: 5, circuit: 'yas' })
const ai = sim.cars.filter(r => !r.player).slice(0, 6)
for (const r of sim.cars) if (!ai.includes(r)) { r.out = 'test'; r.mode = 'garage' }
const res = ai.map(r => ({ code: r.code, minY: 1e9, vmaxLim: 0, back: false, endS: -1 }))
{ const C = (sim as any).ctrl; C.skipFormation?.(); C.go?.() }
let k = 0, entered = 0
for (; k < 60 * 400; k++) {
  if (k % (60 * 6) === 0 && entered < ai.length) { const r = ai[entered++]; if (r.mode !== 'pit') { sim.enterPit(r); r.v = Math.min(r.v, 24) } }   // entrée forcée : vitesse d'une vraie entrée (freinage avant la ligne)
  sim.step(1 / 60)
  ai.forEach((r, i) => { const o = res[i]
    if (r.mode === 'pit') { o.minY = Math.min(o.minY, r.wy); if (r.pitP >= pit.cum[pit.iIn] + 5 && r.pitP <= pit.cum[pit.iOut]) o.vmaxLim = Math.max(o.vmaxLim, r.v) }
    else if (o.minY < 1e8 && !o.back && r.mode !== 'garage') { o.back = true; o.endS = Math.round(r.s) } })
  if (res.every(o => o.back)) break
}
console.log(ai.map(r => r.mode + ':' + Math.round(r.s) + ':' + Math.round(r.pitP)).join(' '), (sim as any).ctrl?.phase, (sim as any).phase)
console.log(JSON.stringify({ file, seconds: +(k / 60).toFixed(0), limit: PIT_LIMIT, cars: res.map(o => ({ ...o, minY: +o.minY.toFixed(2), vmaxLim: +o.vmaxLim.toFixed(1) })) }))
for (const o of res) { assert.ok(o.back, `${o.code} doit ressortir des stands`); assert.ok(o.minY < -3, `${o.code} doit passer au fond du tunnel`); assert.ok(o.vmaxLim <= PIT_LIMIT + 0.4, `${o.code} : 80 km/h`); assert.ok(o.endS > 600 && o.endS < 760, `${o.code} : retour en piste après le virage 2`) }
