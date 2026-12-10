// Tests du circuit d'Interlagos sur les fichiers GÉNÉRÉS par source/interlagos (Node ≥ 22.18, TypeScript natif) :
//   IL_TRACK=<dossier track_interlagos> node tests/interlagos.test.ts
// Par défaut : ../../public_interlagos/track_interlagos (artefact de la CI) puis ../public/track_interlagos.
import { existsSync, readFileSync } from 'node:fs'
import { Vehicle } from '../src/physics/vehicle.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
import { Pitlane, type PitlaneData } from '../src/track/pitlane.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { Session } from '../src/core/session.ts'
import { Autopilot } from '../src/physics/autopilot.ts'
import { fmt } from '../src/timing/timing.ts'

const DT = 1 / 240
const results: { name: string; ok: boolean; info: string }[] = []
const check = (name: string, ok: boolean, info: string) => { results.push({ name, ok, info }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} — ${info}`) }
const kmh = (v: number) => v * 3.6

const candidates = [process.env.IL_TRACK, new URL('../../../public_interlagos/track_interlagos/', import.meta.url).pathname, new URL('../public/track_interlagos/', import.meta.url).pathname].filter(Boolean) as string[]
const dir = candidates.map(d => d.endsWith('/') ? d : d + '/').find(d => existsSync(d + 'surface.json'))
if (!dir) { console.log('Interlagos non converti (aucun dossier track_interlagos trouvé) : test ignoré'); process.exit(0) }
console.log('piste :', dir)
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8'))
const buf = readFileSync(dir + 'surface.bin')
const grid = new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2)
const track = new TrackSurface(meta, grid)
const bb = readFileSync(dir + 'barriers.bin')
const barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
track.barriers = barriers
const L = track.length

// 1. intégrité de la surface
{
  const ok = meta.N * meta.ND * 2 === buf.byteLength && meta.cx.length === meta.N && meta.wl.length === meta.N && meta.wallL.length === meta.N
  const close = Math.hypot(meta.cx[0] - meta.cx[meta.N - 1], meta.cz[0] - meta.cz[meta.N - 1])
  const climb = Math.max(...meta.cy) - Math.min(...meta.cy)
  check('surface : tailles cohérentes, boucle fermée', ok && close < 2.5, `N=${meta.N}, fichier ${buf.byteLength} o, écart de fermeture ${close.toFixed(2)} m`)
  check('longueur ≈ 4309 m (officielle)', Math.abs(L - 4309) < 43, `${L.toFixed(1)} m`)
  check('dénivelé ≈ 43 m (officiel)', climb > 38 && climb < 48, `${climb.toFixed(1)} m`)
}
// 2. la ligne d'arrivée est sur l'asphalte, à s = 0
{
  const o = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: 0 }
  track.sample(0, 0, 0, o)
  check('départ : asphalte, s ≈ 0, d ≈ 0', o.type === 1 && (o.s < 1.5 || o.s > L - 1.5) && Math.abs(o.d) < 0.6, `type ${o.type}, s=${o.s.toFixed(2)}, d=${o.d.toFixed(2)}`)
}
// 3. grille de départ du jeu (s = −12 − 8k, d = ±2,2) : chaque voiture posée sur l'asphalte, roues en contact
{
  let bad = 0, worst = ''
  for (let k = 0; k < 20; k++) {
    const car = new Vehicle(track); car.placeAt(((-12 - 8 * k) % L + L) % L, k % 2 === 0 ? -2.2 : 2.2, 0)
    for (let i = 0; i < 120; i++) car.step(DT, { throttle: 0, brake: 0.5, steer: 0 })
    const ok = !car.offTrack && car.wheels.every(w => w.contact) && Math.hypot(...car.vel) < 0.3
    if (!ok) { bad++; worst = worst || `k=${k}` }
  }
  check('grille de départ : 20 emplacements posés et stables', bad === 0, bad ? `${bad} emplacements anormaux (${worst})` : 'tous sur l\'asphalte')
}
// 4. voie des stands
let pit: Pitlane | null = null
{
  const pd = JSON.parse(readFileSync(dir + 'pitlane.json', 'utf8')) as PitlaneData
  const lim = JSON.parse(readFileSync(dir + 'meta.json', 'utf8')).pit
  pit = new Pitlane(pd, { limitFromS: lim.limitFromS, limitToS: lim.limitToS })
  const zone = pit.cum[pit.iOut] - pit.cum[pit.iIn]
  check('voie des stands : chemin et zone 80 km/h', pd.length > 1000 && pit.iEntry < pit.iIn && pit.iIn < pit.iOut && pit.iOut <= pit.iExit && zone > 300 && zone < 450, `chemin ${pd.length} m, zone limitée ${zone.toFixed(0)} m (muret ≈ 372 m ; voie officielle 387 m)`)
  const mid = Math.floor((pit.iIn + pit.iOut) / 2)
  check('voie des stands : points de mi-zone dans la zone, ligne de départ hors zone', pit.inLimitZone(pit.x[mid], pit.z[mid]) && !pit.inLimitZone(0, 0), `d milieu ${pd.d[mid].toFixed(1)} m`)
  // aucune barrière ne coupe le chemin (sinon le joueur serait bloqué en pit)
  let hits = 0, minD = 1e9
  const S = barriers.S
  const cross = (ax: number, az: number, bx: number, bz: number) => ax * bz - az * bx
  for (let i = 0; i < pit.n - 1; i++) {
    const px = pit.x[i], pz = pit.z[i], qx = pit.x[i + 1], qz = pit.z[i + 1]
    for (let k = 0; k < barriers.n; k++) {
      const ax = S[4 * k], az = S[4 * k + 1], bx = S[4 * k + 2], bz = S[4 * k + 3]
      if (Math.min(ax, bx) > Math.max(px, qx) + 4 || Math.max(ax, bx) < Math.min(px, qx) - 4 || Math.min(az, bz) > Math.max(pz, qz) + 4 || Math.max(az, bz) < Math.min(pz, qz) - 4) continue
      const d1 = cross(qx - px, qz - pz, ax - px, az - pz), d2 = cross(qx - px, qz - pz, bx - px, bz - pz)
      const d3 = cross(bx - ax, bz - az, px - ax, pz - az), d4 = cross(bx - ax, bz - az, qx - ax, qz - az)
      if (d1 * d2 < 0 && d3 * d4 < 0) hits++
      const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 + 1e-9)))
      minD = Math.min(minD, Math.hypot(px - (ax + t * (bx - ax)), pz - (az + t * (bz - az))))
    }
  }
  check('voie des stands : aucune barrière en travers du chemin', hits === 0 && minD > 2.0, `${hits} intersections, distance minimale chemin→barrière ${minD.toFixed(2)} m`)
}
// 5. tour en pilote automatique (ligne calculée) : le circuit est-il réellement jouable ?
{
  const t0 = Date.now(); const line = buildRacingLine(track, 1600, 1.0); const tl = Date.now() - t0
  const car = new Vehicle(track); car.setup.steerAssist = 0; car.setup.stability = 0
  const ap = new Autopilot(line, Number(process.env.PACE ?? 1.06))
  const session = new Session(track.length, 'timetrial'); const timing = session.timing
  car.placeAt(L - 40, 0, 55)
  let t = 0, laps = 0, maxV = 0, offs = 0, hits = 0, flipped = false, vReta = 0
  const tStart = Date.now()
  const lapTimes: number[] = []
  while (t < 260 && laps < 3) {
    const c = ap.control(car)
    car.step(DT, c); t += DT
    session.update(car, t, DT)
    if (timing.events.includes('lap')) { laps++; lapTimes.push(timing.lastLap!.time); console.log('   tour', laps, fmt(timing.lastLap!.time), timing.lastLap!.sectors.map(x => x.toFixed(3)).join(' / '), timing.lastLap!.valid ? 'valide' : 'invalide') }
    if (timing.lapStart >= 0 && laps >= 1) {
      const v = kmh(car.forwardSpeed()); maxV = Math.max(maxV, v)
      if (Math.abs(car.s - 1100) < 0.6) vReta = v
      if (car.offTrack) offs++; if (car.impact > 0.2) hits++
    }
    if (car.flipped > 1) { flipped = true; console.log('   retourné à s=', car.s.toFixed(0)); break }
  }
  const wall = (Date.now() - tStart) / 1000
  const best = timing.best?.time ?? Infinity
  check('tour d\'Interlagos (pilote auto, ligne calculée)', !flipped && best > 62 && best < 85, `${fmt(best)} (pole réelle 2019 : 1:07.508) — ligne ${tl} ms, simu ${wall.toFixed(1)} s, sorties ${offs} pas, chocs ${hits}`)
  check('tours enchaînés sans sortie de piste prolongée', laps >= 2 && offs < 240, `${laps} tours, ${offs} pas hors piste (1/240 s)`)
  check('vitesse sur la Reta Oposta (s=1100)', vReta > 290 && vReta < 345, `${vReta.toFixed(1)} km/h ; max ${maxV.toFixed(1)}`)
  void pit
}
const fails = results.filter(r => !r.ok).length
console.log(fails ? `${fails} échec(s)` : 'tous les tests Interlagos passent')
process.exitCode = fails ? 1 : 0
