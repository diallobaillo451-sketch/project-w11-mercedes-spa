// Mesure de l'IA : N courses simulées (graines), rythme propre par pilote (tours hors arrêt / 1er tour / > 106 % du meilleur), victoires, podiums,
// incidents (collisions, sorties, pénalités) par course. usage : npx tsx tests/_ai_pace.ts [tours] [graines] [circuit=spa]
import { readFileSync, existsSync } from 'node:fs'
import { TrackSurface } from '../src/track/surface.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { Pitlane } from '../src/track/pitlane.ts'
import { RaceSim } from '../src/race/sim.ts'
import { DRIVERS, carOfTeam } from '../src/data/drivers.ts'
const TEAM_OF: Record<string, string> = {}; for (const d of (DRIVERS as any[])) TEAM_OF[d.id ?? d.code?.toLowerCase()] = d.team
const laps = Number(process.argv[2] ?? 12), seeds = Number(process.argv[3] ?? 8), C = process.argv[4] ?? 'spa'
const D: Record<string, [string, string, number, number]> = { spa: ['public/track/', 'bel', 6790, 200], monza: ['/workspace/w11-site/track_monza/', 'ita', 0, 0], redbull: ['/workspace/w11-site/track_redbull/', 'aut', 0, 0], hungaroring: ['/workspace/w11-site/track_hungaroring/', 'hun', 0, 0], silverstone: ['/workspace/w11-site/track_silverstone/', 'gbr', 0, 0], barcelona: ['/workspace/w11-site/track_barcelona/', 'esp', 0, 0] }
const [dir, cid] = D[C]
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), buf = readFileSync(dir + 'surface.bin')
const track = new TrackSurface(meta, new Uint16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)))
const pj = existsSync(dir + 'pitlane.json') ? JSON.parse(readFileSync(dir + 'pitlane.json', 'utf8')) : null
const pit = pj ? new Pitlane(pj, { limitFromS: pj.limitFromS ?? D[C][2], limitToS: pj.limitToS ?? D[C][3] }) : null
const line = buildRacingLine(track, 1600, 1.0)

const OFFM = Number(process.env.OFFM ?? 1.0); const hist = new Map<string, number>(); let maxEx = 0, exAt = ''; let dbgN = 0; let lost = 0; let held = 0, heldEv = 0, offF = 0, offCars = new Set<string>(), hardB = 0, lappedF = 0, passT: number[] = []
for (let seed = 1; seed <= seeds; seed++) {
  const sim = new RaceSim({ track, line, pit, kind: 'race', laps, player: 'ham', seed, sessionLen: 720, playerAi: true, circuit: cid } as never)
  sim.planRace(); sim.ctrl.startFormation()
  let T = 0; const pv = new Map<number, number>(), stuck = new Map<string, number>()
  while (T < 5400 && sim.ctrl.phase !== 'done') { sim.update(1 / 30); T += 1 / 30
    if (sim.ctrl.phase !== 'racing' || sim.ctrl.sc.active || sim.ctrl.vsc) continue
    const L = sim.L
    for (const r of sim.cars) {
      if (r.out || r.mode !== 'race') continue
      const i = r.idx, wl = track.wlR[i], wr = track.wrR[i]
      if (!(process.env.NOERR && r.err) && (r.d < -wl - OFFM || r.d > wr + OFFM)) { offF++; offCars.add(r.id); if (process.env.DBGO && r.s > 4200 && r.s < 4300 && dbgN++ < 40) console.log('O', T.toFixed(1), r.id, 's', r.s | 0, 'd', r.d.toFixed(1), 'wl', wl.toFixed(1), 'wr', wr.toFixed(1), 'e', line.e[i].toFixed(1), 'off', r.off?.toFixed(1), 'att', r.attackT.toFixed(1), 'v', r.v.toFixed(0), 'lat', r.lat.toFixed(1)); const b = Math.floor(r.s / 100) * 100 + (r.d < 0 ? 'L' : 'R'); hist.set(b, (hist.get(b) ?? 0) + 1); const ex = r.d < 0 ? -wl - r.d : r.d - wr; if (ex > maxEx) { maxEx = ex; exAt = r.id + '@' + (r.s | 0) + ' t' + T.toFixed(0) + ' ' + r.mode } }
      const p = pv.get(r.i); if (p !== undefined && (r.v - p) * 30 < -18 && r.dist < sim.leader().dist - L * 0.5) hardB++; pv.set(r.i, r.v)
    }
    for (const f of sim.cars) {
      if (f.out || f.mode !== 'race') continue
      for (const s of sim.cars) {
        if (s === f || s.out || s.mode !== 'race') continue
        const g = sim.road(f.s, s.s)
        if (g > 0 && g < 45 && f.dist - s.dist > L * 0.5) {
          lappedF++
          const k = f.id + '>' + s.id
          if (g < 60 && f.v < 0.9 * f.prof.v[f.idx]) lost++
          if (f.v < s.v + 6) { if (process.env.DBG && (stuck.get(k) ?? 0) > 20 && (Math.round(T * 30) % 60 === 0) && dbgN++ < 50) console.log(T.toFixed(1), f.id, 'v', f.v.toFixed(0), 'd', f.d.toFixed(1), 'off', f.off?.toFixed(1), 'att', f.attackT.toFixed(1), '| lapped', s.id, 'v', s.v.toFixed(0), 'd', s.d.toFixed(1), 'off', s.off?.toFixed(1), 'yT', s.yieldT.toFixed(1), 'yf', ((s as any)._yf ?? 1).toFixed(2), 'ys', (s as any)._ys, 'gap', g.toFixed(0), 'prof', s.prof.v[s.idx].toFixed(0), 'mode', s.mode, 'sk', s.pos); held++; stuck.set(k, (stuck.get(k) ?? 0) + 1 / 30) }
        }
      }
    }
  }
  for (const [, t] of stuck) if (t > 1) { heldEv++; passT.push(t) }
}
passT.sort((a, b) => a - b)
console.log(C, laps, 'tours ×', seeds, ': rattrapages de retardataires (images) ', lappedF, '| temps perdu (<90 % du rythme, <60 m derrière) s/course', (lost / 30 / seeds).toFixed(1), '| bloqué derrière (<6 m/s de plus) s/course', (held / 30 / seeds).toFixed(1), '| épisodes >1 s /course', (heldEv / seeds).toFixed(1), 'max', (passT[passT.length - 1] ?? 0).toFixed(1), 's | hors piste (images/course)', (offF / seeds).toFixed(0), 'voitures', [...offCars].join(','), '| freinages >18 m/s² du retardataire /course', (hardB / seeds).toFixed(1))

console.log('hors piste par zone :', [...hist].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => k + ':' + v).join(' '), '| dépassement max', maxEx.toFixed(2), 'm', exAt)
