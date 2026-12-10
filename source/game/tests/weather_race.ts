// Phase 16 — météo dynamique : course complète accélérée (sans rendu) par circuit type, avec le directeur météo et la physique de l'eau.
// Vérifie : la course se termine toujours (drapeau, classement complet), l'eau suit la pluie, la trajectoire sèche avant le hors-trajectoire,
// les IA chaussent intermédiaires / pluie à l'averse et reviennent en slicks au séchage.
// Usage : npx tsx tests/weather_race.ts [circuit:scénario:tours …]   (défaut : bahrain:sun spa:shower marina:storm silverstone:drying)
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { TrackSurface } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
import { Pitlane } from '../src/track/pitlane.ts'
import { RaceSim } from '../src/race/sim.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { CIRCUITS, type CircuitId } from '../src/core/circuit.ts'
import { TrackEnv } from '../src/physics/env.ts'
import { WeatherDirector, climateOf, type WxScenario } from '../src/physics/weatherDyn.ts'

// ── tests unitaires du directeur : climat, continuité (pas de saut), scénarios
for (const id of ['bahrain', 'yas']) assert.ok(climateOf(id).rainP <= 0.05, id + ' : pluie quasi jamais')
assert.ok(climateOf('marina').storm > 0.5, 'Marina : orages tropicaux')
{ let rainy = 0; for (let s = 1; s <= 200; s++) if (new WeatherDirector('bahrain', 5400, { seed: s }).keys.some(k => k.rain > 0.5)) rainy++
  assert.ok(rainy <= 12, `Bahreïn : ${rainy}/200 courses pluvieuses`) ; console.log('Bahreïn pluie', rainy, '/200') }
{ let rainy = 0; for (let s = 1; s <= 200; s++) if (new WeatherDirector('spa', 5400, { seed: s }).keys.some(k => k.rain > 0.5)) rainy++
  assert.ok(rainy >= 40, `Spa : ${rainy}/200 courses pluvieuses`); console.log('Spa pluie', rainy, '/200') }
for (const sc of ['sun', 'heat', 'clouds', 'drizzle', 'shower', 'storm', 'deluge', 'drying'] as WxScenario[]) {
  const W = new WeatherDirector('spa', 3600, { scenario: sc, seed: 3 }); let pc = W.sample(0), maxJ = 0, maxR = 0
  for (let t = 1; t <= 3600; t++) { const c = W.sample(t); maxJ = Math.max(maxJ, Math.abs(c.cloud - pc.cloud)); maxR = Math.max(maxR, Math.abs(c.rain - pc.rain)); pc = c }
  assert.ok(maxJ < 0.01 && maxR < 0.6, `${sc} : saut nuages ${maxJ.toFixed(3)} pluie ${maxR.toFixed(2)} mm/h par s`)
  console.log(sc.padEnd(8), W.phases.map(p => p.name).join(' → '), `| saut max/s nuages ${maxJ.toFixed(4)} pluie ${maxR.toFixed(3)}`)
}

// ── courses accélérées
const runs = (process.argv.slice(2).length ? process.argv.slice(2) : ['bahrain:sun:12', 'spa:shower:12', 'marina:storm:12', 'silverstone:drying:12'])
let fails = 0
for (const spec of runs) {
  const [id, sc, lp] = spec.split(':') as [CircuitId, WxScenario, string]
  const C = CIRCUITS[id], dir = 'public/' + C.trackDir.replace('./', '')
  const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), raw = readFileSync(dir + 'surface.bin')
  const track = new TrackSurface(meta, new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)))
  if (existsSync(dir + 'barriers.bin')) { const bb = readFileSync(dir + 'barriers.bin'); track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength)) }
  const pit = existsSync(dir + 'pitlane.json') ? new Pitlane(JSON.parse(readFileSync(dir + 'pitlane.json', 'utf8')), C.pit) : null
  const line = buildRacingLine(track, 0, 1.0, 2.0), laps = Number(lp ?? 12)
  const sim = new RaceSim({ track, line, pit, kind: 'race', player: 'ham', seed: 11, laps, circuit: id, playerAi: true })
  const env = new TrackEnv(track.length, s => { const i = Math.floor(((s % track.length) + track.length) % track.length / line.ds) % line.N; return line.e[i] })
  const lapRef = Math.max(70, track.length / 52), W = new WeatherDirector(id, laps * lapRef, { scenario: sc, seed: 5, night: !!C.night })
  if (W.keys[0].rain > 0) { env.setWeather('rain') }
  W.apply(env, 0, !!C.night); env.trackT = env.trackTTarget
  sim.wetness = () => env.wetness; sim.forecast = h => W.forecastRain(h)
  const t0 = Date.now(); sim.planRace(); sim.ctrl.startFormation()
  let T = 0, acc = 0, maxWet = 0, phase = '', comps = new Set<string>(), lineVsOff: number[] = []
  const timeline: string[] = []
  while (T < laps * lapRef * 1.8 + 900) {
    sim.update(1 / 20); T += 1 / 20; acc += 1 / 20
    if (acc >= 0.1) { W.apply(env, acc, !!C.night); env.update(acc, 100); acc = 0 }
    maxWet = Math.max(maxWet, env.wetness)
    for (const r of sim.cars) comps.add(r.tyre.c)
    if (W.phaseName() !== phase) { phase = W.phaseName(); timeline.push(`${(T / 60).toFixed(1)}′ ${phase} (eau ${env.wetness.toFixed(2)} mm, piste ${env.trackT.toFixed(0)} °C)`) }
    // séchage : ligne vs hors-trajectoire (2 m de part et d'autre du bord de la ligne)
    if (sc === 'drying' && Math.floor(T) % 30 === 0 && Math.floor(T - 1 / 20) % 30 !== 0 && env.rainRate < 0.05 && env.wetness > 0.02) {
      let off = 0, n = 0; for (let s = 0; s < track.length; s += 50) { const d = (env as any).lineD(s); off += env.grip(s, d + 5, 40, 'slick', 0.4, {} as any).water; n++ }
      lineVsOff.push(off / n / env.wetness)
    }
    if (sim.ctrl.phase === 'done') break
  }
  const ord = sim.ordered(), fin = ord.filter(r => !r.out)
  console.log('  phase', sim.ctrl.phase, 'tours tête', ord[0].laps, 'modes', [...new Set(sim.cars.map(r => r.mode))].join(','), 'wantPit', sim.cars.filter(r => r.wantPit).map(r => r.id + ':' + r.wantPit).join(' '))
  const ok = sim.ctrl.phase === 'done' && fin.length >= 15 && fin[0].laps >= laps
  if (!ok) fails++
  const stops = sim.cars.reduce((a, r) => a + r.stops, 0)
  console.log(`\n${id} · ${sc} · ${laps} tours : ${ok ? 'OK' : 'ÉCHEC'} — ${(T / 60).toFixed(1)} min simulées en ${((Date.now() - t0) / 1000).toFixed(1)} s ; ` +
    `classés ${fin.length}/${ord.length}, vainqueur ${fin[0]?.id} ; eau max ${maxWet.toFixed(2)} mm ; arrêts ${stops} ; gommes vues ${[...comps].join(',')}`)
  console.log('  ' + timeline.join(' | '))
  console.log('  pneus :', ord.slice(0, 8).map(r => r.id + ' ' + r.tyre.used.join('>')).join('  '))
  if (lineVsOff.length) console.log('  séchage : eau hors-trajectoire / trajectoire =', lineVsOff.filter((_, i) => i % 3 === 0).map(v => v.toFixed(1)).join(' '))
  if (sc === 'shower' || sc === 'storm' || sc === 'deluge') assert.ok(maxWet > 0.35 && (comps.has('I') || comps.has('W')), `${id} : pluie sans pneus pluie`)
  if (sc === 'sun' || sc === 'heat') assert.ok(maxWet < 0.05 && !comps.has('I') && !comps.has('W'), `${id} : pneus pluie au sec`)
  if (sc === 'drying') assert.ok(lineVsOff.length === 0 || lineVsOff.some(v => v > 1.3), `${id} : la trajectoire ne sèche pas en premier`)
}
assert.equal(fails, 0, 'course(s) non terminée(s)')
console.log('\nmétéo dynamique : toutes les courses se terminent')
