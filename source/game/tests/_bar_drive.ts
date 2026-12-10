// Essai de conduite : pour chaque segment neutralisé, une voiture roule à 40 m/s sur la ligne qui le coupe (même d), 1 s avant ;
// on compte les chocs avant / après nettoyage, puis un balayage complet de la surface roulable (doit être 0) ; vrai mur témoin gardé.
import { readFileSync, existsSync } from 'node:fs'
import { Vehicle } from '../src/physics/vehicle.ts'
import { TrackSurface, newSample } from '../src/track/surface.ts'
import { Barriers, drivableBlockers, cleanTrackBarriers } from '../src/track/barriers.ts'
const site = '/workspace/w11-site/'
for (const c of (process.env.C || 'track,track_yas,track_monza,track_silverstone,track_shanghai,track_albert_park_2018,track_interlagos,track_barcelona').split(',')) {
  const dir = site + c + '/', meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), raw = readFileSync(dir + 'surface.bin')
  const bb = readFileSync(dir + 'barriers.bin'), mk = () => new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
  const pit = existsSync(dir + 'pitlane.json') ? JSON.parse(readFileSync(dir + 'pitlane.json', 'utf8')) : null
  const mkS = (clean: boolean) => { const S = new TrackSurface(meta, new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))); S.barriers = mk()
    if (clean) { const B = S.barriers, blk = drivableBlockers(B, S, pit); for (const k of blk) { B.S[k * 4] = B.S[k * 4 + 2] = 1e7; B.S[k * 4 + 1] = B.S[k * 4 + 3] = 1e7 } if (c === 'track_barcelona') cleanTrackBarriers(B, S) }
    return S }
  const S0 = mkS(false), S1 = mkS(true), blk = drivableBlockers(S0.barriers!, S0, pit), smp = newSample()
  let hit0 = 0, hit1 = 0, tests = 0
  const seen = new Set<number>()
  for (const k of blk) { const B = S0.barriers!, x = (B.S[k * 4] + B.S[k * 4 + 2]) / 2, z = (B.S[k * 4 + 1] + B.S[k * 4 + 3]) / 2; S0.sample(x, z, -1, smp)
    const key = Math.round(smp.s / 5); if (seen.has(key)) continue; seen.add(key); tests++
    // ligne de conduite : même côté, voiture entière sur la surface roulable (caisse ≤ 1 m du bord roulable) au point du segment
    const sg = Math.sign(smp.d) || 1, ok = (s: number, d: number) => { const p = S0.centre(s); const sm = newSample(); S0.sample(p.x - p.tz * d, p.z + p.tx * d, -1, sm); return sm.type >= 1 && sm.type <= 3 }
    let dd = Math.abs(smp.d); while (dd > 0 && !(ok(smp.s, sg * (dd + 1)) && ok(smp.s - 12, sg * (dd + 1)) && ok(smp.s - 12, sg * dd))) dd -= 0.25
    if (dd <= 0) dd = 0
    for (const [S, w] of [[S0, 0], [S1, 1]] as const) { const car = new Vehicle(S); car.placeAt(smp.s - 12, sg * dd, 40); let h = 0
      for (let i = 0; i < 140; i++) { car.step(1 / 240, { throttle: 0.3, brake: 0, steer: 0 }); if (car.hitKind && !h) { h = 1; if (w === 1 && process.env.V) { const sm = newSample(); S.sample(car.pos[0], car.pos[2], -1, sm); const B = S.barriers!; let best = 1e9, bk = -1; for (let q = 0; q < B.n; q++) { const x = (B.S[q*4]+B.S[q*4+2])/2, z = (B.S[q*4+1]+B.S[q*4+3])/2, e = Math.hypot(x - car.pos[0], z - car.pos[2]); if (e < best) { best = e; bk = q } } const s2 = newSample(); S.sample((B.S[bk*4]+B.S[bk*4+2])/2, (B.S[bk*4+1]+B.S[bk*4+3])/2, -1, s2); console.log('  choc après: cible s', smp.s.toFixed(0), 'd', smp.d.toFixed(1), 'départ d', (sg*dd).toFixed(1), '| voiture s', sm.s.toFixed(1), 'd', sm.d.toFixed(1), 'type', sm.type, 'step', i, '| seg s', s2.s.toFixed(1), 'd', s2.d.toFixed(1), 'kind', B.K[bk], 'type', s2.type) } } }
      if (w === 0) hit0 += h; else hit1 += h } }
  const rest = drivableBlockers(S1.barriers!, S1, pit).size
  console.log(`${c} : ${blk.size} segments neutralisés, ${tests} essais de conduite — chocs avant ${hit0}, après ${hit1} ; balayage après : ${rest} restant`)
}
