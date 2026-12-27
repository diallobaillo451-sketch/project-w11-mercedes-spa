// Pluie (phase 5) : déluge, aquaplaning selon pneu/vitesse, trajectoire qui sèche, contrôle de course.   node tests/rain_phase5.test.ts
import assert from 'node:assert/strict'
import { drainageSpeed, TrackEnv, WEATHER } from '../src/physics/env.ts'

const L = 5000, line = () => 0
const g = { mu: 1, aqua: 0, water: 0, rubber: 0, marbles: 0 }
{
  const check = new TrackEnv(400, () => 0)
  for (const [kind,mm] of [['slick',.42], ['inter',1.65], ['wet',3.3]] as const) {
    check.water.fill(mm)
    const speed = drainageSpeed(kind, mm, .405, .20)
    assert.ok(speed < drainageSpeed(kind, mm, .305, .20))
    assert.ok(speed > drainageSpeed(kind, mm, .405, .10))
    assert.ok(Math.abs(check.grip(10,0,speed,kind,.405,g).aqua-.20)<1e-5)
  }
  assert.equal(drainageSpeed('slick',0,.405,.2), Infinity)
}
// 1. le déluge existe et mouille plus que la forte pluie
assert.ok(WEATHER.deluge.rain > WEATHER.rain.rain * 2, 'déluge > 2 × forte pluie')
const e = new TrackEnv(L, line); e.setWeather('deluge'); e.update(0.1)
const eR = new TrackEnv(L, line); eR.setWeather('rain'); eR.update(0.1)
assert.ok(e.wetness > eR.wetness * 1.6, `film déluge ${e.wetness.toFixed(2)} mm > forte pluie ${eR.wetness.toFixed(2)} mm`)
// 2. aquaplaning : slick > inter > pluie ; plus vite = pire ; pluie à 300 km/h dans une flaque de déluge décroche
let worst = { s: 0, w: 0 }
for (let s = 0; s < L; s += 8) { const k = e.idx(s, 0); if (e.water[k] > worst.w) worst = { s, w: e.water[k] } }
const aq = (kind: 'slick' | 'inter' | 'wet', v: number) => e.grip(worst.s, 0, v, kind, 0.3, g).aqua
assert.ok(aq('slick', 30) >= aq('inter', 30) && aq('inter', 30) > aq('wet', 30), `slick ≥ inter > pluie à 110 km/h (${aq('slick', 30).toFixed(2)} / ${aq('inter', 30).toFixed(2)} / ${aq('wet', 30).toFixed(2)})`)
assert.ok(aq('wet', 83) > aq('wet', 40), 'plus vite = plus d’aquaplaning')
assert.ok(aq('wet', 83) > 0.1, `pneus pluie à 300 km/h dans la flaque (${worst.w.toFixed(1)} mm) : aquaplaning ${aq('wet', 83).toFixed(2)}`)
const eF = new TrackEnv(L, line); eF.setWeather('rain')
let typ = 0; for (let s = 0; s < L; s += 8) typ += eF.water[eF.idx(s, 0)]; typ /= L / 8
assert.ok(eF.grip(400, 0, 83, 'wet', 0.3, g).aqua < 0.25, 'forte pluie, film moyen : les pneus pluie tiennent')
// 3. la trajectoire qui sèche est vérifiée dans tests/env.test.ts
console.log(`ok : déluge ${e.wetness.toFixed(2)} mm, aquaplaning pluie 300 km/h ${aq('wet', 83).toFixed(2)}, slick 180 km/h ${aq('slick', 50).toFixed(2)} (moyen forte pluie ${typ.toFixed(2)})`)
