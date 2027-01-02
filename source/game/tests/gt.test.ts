// Tests de la classe GT (Ferrari 296 GT3) : node tests/gt.test.ts
// Les bornes sont larges : elles détectent une dérive de la physique, pas une valeur exacte. Seule référence publiée utilisée : les chronos de Superpole des 24 h de Spa (ferrari.com).
import { readFileSync } from 'node:fs'
import { Vehicle } from '../src/physics/vehicle.ts'
import { FlatSurface, TrackSurface } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
import { Autopilot } from '../src/physics/autopilot.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { Session } from '../src/core/session.ts'
import { applyCarPhysics, isGT } from '../src/physics/cars2020.ts'
import { GEAR_RATIOS } from '../src/physics/powertrain.ts'
import { W11 } from '../src/physics/params.ts'
import { GT3_PHYS, GT3_TYRE } from '../src/physics/gt3.ts'

let fails = 0
const check = (name: string, ok: boolean, detail: string) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} — ${detail}`); if (!ok) fails++ }
const DT = 1 / 240, kmh = (v: number) => v * 3.6
const within = (v: number, lo: number, hi: number) => v >= lo && v <= hi
const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`

// ---- F1 avant : référence pour vérifier que passer par la GT ne change rien à la W11
function f1Accel() { applyCarPhysics('w11'); const c = new Vehicle(new FlatSurface()); c.placeAt(0); let t = 0, t100 = 0; for (let i = 0; i < 240 * 6; i++) { c.step(DT, { throttle: 1, brake: 0, steer: 0 }); t += DT; if (!t100 && kmh(c.forwardSpeed()) >= 100) t100 = t } return t100 }
const f1Before = f1Accel(), gearsF1 = GEAR_RATIOS.length, mu0F1 = W11.tyre.mu0

applyCarPhysics('gt296')
{
  const c = new Vehicle(new FlatSurface())
  c.placeAt(0)
  c.gear = 3
  const m = c.mechanics
  const step = (pedal: number, cut = 1) => m.crank(c, DT, pedal, 0, 50, 5500, 5500, cut)
  for (let i=0; i<23; i++) step(1)
  const early = step(1)
  for (let i=0; i<216; i++) step(1)
  const full = step(1)
  check('montée en pression à régime fixe', m.boost > .95 && early > 0 && full > early * 1.1,
    `couple à 100 ms / 1 s = ${early.toFixed(0)} / ${full.toFixed(0)} Nm`)
  check('coupure de boîte sans décharge', step(1,0) === 0 && m.bypass === 0 && m.boost > .9, 'pédale maintenue')
  step(0)
  const release = m.bypass
  for (let i=0; i<30; i++) step(0)
  check('lever de pied', release > .6 && m.bypass < .3 && m.boost < .05 && m.turboSpeed > .5,
    'la pression retombe avant le ralentissement des turbines')
  c.placeAt(0)
  c.setup.autoGear = false
  c.gear = 0
  for (let i=0; i<120; i++) c.step(DT, { throttle: .7, brake: 0, steer: 0 })
  check('point mort', c.rpmVis > W11.rpmIdle + 500 && Math.abs(c.forwardSpeed()) < .01 && m.clutch === 0,
    `${Math.round(c.rpmVis)} tr/min, roues immobiles`)
}
check('classe GT active', isGT('gt296') && W11.isGT && W11.engine !== null, `isGT=${W11.isGT}, moteur à courbe de couple`)
const REQUIRED = ['massMin', 'wheelbase', 'engine', 'rpmMax', 'rpmIdle', 'gearRefRpm', 'gearTopKmh', 'upshiftRpm', 'downshiftRpm', 'downshiftBrake', 'downshiftLimit', 'manualDownLimit', 'clutchRpm0', 'clutchRpmK', 'brakeTorqueF', 'brakeTorqueR', 'brakeFadeT', 'ClA', 'CdA', 'underbody', 'contour', 'isGT']
const missing = REQUIRED.filter(k => !(k in GT3_PHYS)), missingT = ['mu0', 'muX', 'fz0', 'window', 'heatGain'].filter(k => !(k in GT3_TYRE))
check('paramètres GT complets (aucune clé perdue, ex. avalée par un commentaire)', !missing.length && !missingT.length, missing.length || missingT.length ? `manquants : ${[...missing, ...missingT].join(', ')}` : `${Object.keys(GT3_PHYS).length} paramètres voiture, ${Object.keys(GT3_TYRE).length} pneus`)
check('boîte 6 rapports', GEAR_RATIOS.length === 6, `${GEAR_RATIOS.length} rapports, 1er ${GEAR_RATIOS[0].toFixed(2)} → 6e ${GEAR_RATIOS[5].toFixed(2)}`)
const mk = () => { const c = new Vehicle(new FlatSurface()); c.reconfigure(); return c }

// ---- repos : charge statique et stabilité
{ const c = mk(); c.placeAt(0); for (let i = 0; i < 240 * 3; i++) c.step(DT, { throttle: 0, brake: 0.3, steer: 0 })
  const fz = c.wheels.map(w => w.fz), front = (fz[0] + fz[1]) / fz.reduce((a, b) => a + b, 0), rest = Math.hypot(...c.vel)
  check('repos stable', rest < 0.01, `vitesse résiduelle ${rest.toFixed(4)} m/s`)
  check('répartition statique ≈ 44/56 (moteur central)', within(front, 0.43, 0.46), `${(front * 100).toFixed(1)} % sur l'AV`) }

// ---- accélération en ligne droite
{ const c = mk(); c.placeAt(0); let t = 0, t100 = 0, t200 = 0, shifts = 0, lastG = c.gear
  for (let i = 0; i < 240 * 40; i++) { c.step(DT, { throttle: 1, brake: 0, steer: 0 }); t += DT; const v = kmh(c.forwardSpeed()); if (!t100 && v >= 100) t100 = t; if (!t200 && v >= 200) t200 = t; if (c.gear !== lastG) { shifts++; lastG = c.gear } }
  const vmax = kmh(c.forwardSpeed())
  check('0-100 km/h', within(t100, 2.6, 3.5), `${t100.toFixed(2)} s (ordre de grandeur GT3 : ≈ 3 s)`)
  check('0-200 km/h', within(t200, 8.0, 10.5), `${t200.toFixed(2)} s (ordre de grandeur GT3 : ≈ 9 s)`)
  check('vitesse de pointe à plat', within(vmax, 280, 305), `${vmax.toFixed(0)} km/h en ${c.gear}e (GT3 : ≈ 285–300 km/h)`)
  check('boîte : 5 passages, rapport max', shifts === 5 && c.gear === 6, `${shifts} passages, finit en ${c.gear}e à ${c.rpm.toFixed(0)} tr/min`)
  check('régime ≤ limiteur', c.rpm <= W11.rpmMax + 50, `${c.rpm.toFixed(0)} / ${W11.rpmMax} tr/min`) }

// ---- freinage
for (const [v0, lo, hi] of [[100, 20, 31], [200, 70, 100]] as const) {
  const c = mk(); c.placeAt(0, 0, v0 / 3.6); let d = 0, t = 0, locked = 0
  while (kmh(c.forwardSpeed()) > 5 && t < 15) { c.step(DT, { throttle: 0, brake: 1, steer: 0 }); d += c.speed * DT; t += DT; if (c.wheels.some(w => w.kappa < -0.4)) locked++ }
  check(`freinage ${v0}→5 km/h`, within(d, lo, hi) && locked < 60, `${d.toFixed(1)} m en ${t.toFixed(2)} s (décél. moy. ${(v0 / 3.6 / t / 9.81).toFixed(2)} g), ABS : ${locked} pas > 0,4 de glissement`)
}

// ---- skidpad à vitesse tenue : g latéral et équilibre (sous-virage à la limite = voiture stable)
for (const [V, lo, hi] of [[20, 1.5, 2.1], [60, 2.1, 2.8]] as const) {
  const c = mk(); c.setup.steerAssist = 0; c.setup.stability = 0; c.placeAt(0, 0, V)
  let best = 0, aF = 0, aR = 0
  for (let i = 0; i < 240 * 14; i++) {
    const t = i * DT, v = c.forwardSpeed(), err = V - v
    c.step(DT, { throttle: Math.max(0, Math.min(1, 0.3 + err * 0.3)), brake: err < -1 ? Math.min(1, -err * 0.1) : 0, steer: Math.min(1, t / 14) * 0.45 * (V > 35 ? 0.6 : 1) })
    const ay = Math.abs(c.wb[1]) * v / 9.81
    if (t > 1 && ay > best && Math.abs(err) < 2) { best = ay; aF = (Math.abs(c.wheels[0].alpha) + Math.abs(c.wheels[1].alpha)) / 2; aR = (Math.abs(c.wheels[2].alpha) + Math.abs(c.wheels[3].alpha)) / 2 }
  }
  check(`g latéral max à ${(V * 3.6).toFixed(0)} km/h`, within(best, lo, hi), `${best.toFixed(2)} g (slicks GT3 + appui ≈ 1 100 kgf à 250 km/h : ≈ 2 g à 70 km/h, ≈ 2,6 g à 215 km/h)`)
  check(`équilibre à ${(V * 3.6).toFixed(0)} km/h : sous-virage léger à la limite`, aF > aR && aF < 3 * aR, `dérive AV ${(aF * 57.3).toFixed(1)}° / AR ${(aR * 57.3).toFixed(1)}°`)
}

// ---- tour de Spa en pilote automatique (ligne calculée pour la GT) : stable, sans choc, chrono plausible
{
  const meta = JSON.parse(readFileSync(new URL('../public/track/surface.json', import.meta.url), 'utf8'))
  const buf = readFileSync(new URL('../public/track/surface.bin', import.meta.url))
  const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
  const bb = readFileSync(new URL('../public/track/barriers.bin', import.meta.url)); track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
  const line = buildRacingLine(track, 1600, 1.0)
  const car = new Vehicle(track); car.reconfigure(); car.setup.steerAssist = 0; car.setup.stability = 0; car.fitTyres('C4', 80, 80)
  const ap = new Autopilot(line, 1.06), session = new Session(track.length, 'timetrial'), timing = session.timing
  car.placeAt(6750, 0, 60)
  let t = 0, laps = 0, hits = 0, last = 0, vmax = 0, water = 0; const times: number[] = [], valid: boolean[] = []
  while (t < 60 * 2 * 4 && laps < 3) {
    car.step(DT, ap.control(car)); t += DT; session.update(car, t, DT)
    if (car.impact > 0.15 && last <= 0.15) hits++
    last = car.impact; vmax = Math.max(vmax, kmh(car.forwardSpeed())); water = Math.max(water, car.waterT)
    if (timing.events.includes('lap')) { laps++; const l = timing.laps[timing.laps.length - 1]; times.push(l.time); valid.push(l.valid) }
  }
  const best = Math.min(...times.filter((_, i) => valid[i]))
  check('tour de Spa (pilote auto) : 3 tours terminés', laps === 3 && hits === 0, `${times.map(fmt).join(' · ')} — chocs ${hits}`)
  check('tour de Spa : chrono plausible', within(best, 133, 145) && valid.filter(Boolean).length >= 2, `meilleur ${fmt(best)} (Ferrari 296 GT3, Superpole 24 h de Spa : 2:13.97 en 2024, 2:15.79 en 2025 ; la W11 est calée de même sur la pole 2020)`)
  check('Spa : fin de Kemmel et pneus', within(vmax, 255, 290) && car.wheels.every(w => within(w.tyre.temp, 65, 110)), `pointe ${vmax.toFixed(0)} km/h, pneus ${car.wheels.map(w => w.tyre.temp.toFixed(0)).join('/')} °C (fenêtre slick 76–106), eau max ${water.toFixed(0)} °C`)
  check('Spa : freins dans leur plage', car.wheels.every(w => w.brakeT < 780), `disques ${car.wheels.map(w => w.brakeT.toFixed(0)).join('/')} °C (fading au-delà de ${W11.brakeFadeT})`)
}

// ---- retour à la F1 : tout est remis à l'état d'origine
const f1After = f1Accel()
check('retour F1 : boîte et pneus restaurés', GEAR_RATIOS.length === gearsF1 && W11.tyre.mu0 === mu0F1 && W11.engine === null && !W11.isGT, `${GEAR_RATIOS.length} rapports, mu0 ${W11.tyre.mu0}, isGT=${W11.isGT}`)
check('retour F1 : 0-100 km/h identique', f1After === f1Before, `${f1Before.toFixed(3)} s avant, ${f1After.toFixed(3)} s après`)

console.log(fails ? `\n${fails} test(s) en échec` : '\ntous les tests GT passent')
process.exit(fails ? 1 : 0)
