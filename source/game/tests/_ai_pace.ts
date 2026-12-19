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
const D: Record<string, [string, string, number, number]> = { spa: ['public/track/', 'bel', 6790, 200], monza: ['public/track_monza/', 'ita', 0, 0], redbull: ['public/track_redbull/', 'aut', 0, 0], hungaroring: ['public/track_hungaroring/', 'hun', 0, 0], silverstone: ['public/track_silverstone/', 'gbr', 0, 0], barcelona: ['public/track_barcelona/', 'esp', 0, 0] }
const [folder, cid] = D[C]
const dir = folder.replace('public', process.env.W11_PUBLIC_ASSETS ?? 'public')
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), buf = readFileSync(dir + 'surface.bin')
const track = new TrackSurface(meta, new Uint16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)))
const pj = existsSync(dir + 'pitlane.json') ? JSON.parse(readFileSync(dir + 'pitlane.json', 'utf8')) : null
const pit = pj ? new Pitlane(pj, { limitFromS: pj.limitFromS ?? D[C][2], limitToS: pj.limitToS ?? D[C][3] }) : null
const line = buildRacingLine(track, 1600, 1.0)
const agg: Record<string, { n: number; sum: number; best: number; wins: number; pod: number; pos: number; dnf: number }> = {}
let inc = { col: 0, pen: 0, dnf: 0, sp: 0, ot: 0 }, fin = 0, unfinished: number[] = [], scnTot: Record<string, number> = {}, scEv = 0, vscEv = 0, undercuts = 0, outs = 0, redEv = 0, swaps = 0
const vmaxT: Record<string, number> = {}
const t0 = Date.now(), lapGain: number[] = []
for (let seed = 1; seed <= seeds; seed++) {
  const sim = new RaceSim({ track, line, pit, kind: 'race', laps, player: 'ham', seed, sessionLen: 720, playerAi: true, circuit: cid } as never)
  if (seed === 1 && process.env.PROF) console.log('profils mu/T :', [...sim.profs].map(([k, v]) => k + ' mu ' + v.mu.toFixed(2) + ' T ' + v.T.toFixed(1)).join(' | '), 'physK', sim.physK.toFixed(3))
  const msgs: string[] = []; sim.onMsg = m => msgs.push(m.text)
  sim.planRace(); sim.ctrl.startFormation()
  let T = 0, prev = new Map<string, number>(), sw = 0
  while (T < 5400 && sim.ctrl.phase !== 'done') { sim.update(1 / 30); T += 1 / 30
    if (sim.ctrl.phase === 'racing' && Math.round(T * 30) % 3 === 0) for (const r of sim.cars) if (!r.out && r.mode === 'race') { const k = r.team; vmaxT[k] = Math.max(vmaxT[k] ?? 0, r.v * 3.6) }
    if (Math.round(T * 30) % 30 === 0) for (const r of sim.cars) { const p = prev.get(r.id); if (p !== undefined && p !== r.pos && !r.out && sim.ctrl.phase === 'racing' && !sim.ctrl.sc.active && !sim.ctrl.vsc) sw += p > r.pos ? 1 : 0; prev.set(r.id, r.pos) } }
  if (sim.ctrl.phase === 'done') fin++; else unfinished.push(seed)
  swaps += sw; for (const l of sim.scnLog) { const k = l.split(' ')[0] + (l.includes('grave') ? '+' : ''); scnTot[k] = (scnTot[k] ?? 0) + 1 }
  for (const m of msgs) { if (/SOUS ENQUÊTE.*(collision|contact)/.test(m)) inc.col++; if (/pénalité|Pénalité/.test(m)) inc.pen++; if (/SAFETY CAR DÉPLOYÉE/.test(m)) scEv++; if (/VIRTUAL SAFETY CAR DÉPLOYÉE/.test(m)) vscEv++; if (/undercut/.test(m)) undercuts++; if (/DRAPEAU ROUGE|drapeau rouge/.test(m) && /rc/.test(m)) redEv++; if (/abandon|ABANDON/.test(m)) inc.dnf++ }
  const rows = sim.ordered(); let ot = 0
  rows.forEach((r, k) => { const a = agg[r.id] ??= { n: 0, sum: 0, best: 1e9, wins: 0, pod: 0, pos: 0, dnf: 0 }
    a.pos += k + 1; if (k === 0) a.wins++; if (k < 3) a.pod++; if (r.out) a.dnf++
    const lt = r.lapTimes.filter(x => Number.isFinite(x)), b = Math.min(...lt)
    lt.forEach((x, j) => { if (j >= 1 && x < b * 1.04 && j < lt.length - 0) { a.n++; a.sum += x } }); a.best = Math.min(a.best, b) })
}
console.log('terminées', fin + '/' + seeds, unfinished.length ? 'NON TERMINÉES graines ' + unfinished : '', '| par course : safety car', (scEv / seeds).toFixed(2), 'VSC', (vscEv / seeds).toFixed(2), 'undercuts', (undercuts / seeds).toFixed(1), 'dépassements', (swaps / seeds).toFixed(1), '| scénarios', JSON.stringify(scnTot))
console.log('vitesse de pointe max par écurie (km/h, DRS compris) :', Object.entries(vmaxT).map(([k, v]) => k + ' ' + v.toFixed(0)).join(' | '))
const ids = Object.keys(agg).sort((a, b) => agg[a].sum / agg[a].n - agg[b].sum / agg[b].n)
console.log(C, laps, 'tours ×', seeds, 'courses,', ((Date.now() - t0) / 1000).toFixed(0), 's ; incidents/course : collisions', (inc.col / seeds).toFixed(1), 'pénalités', (inc.pen / seeds).toFixed(1))
const tm: Record<string, { s: number; n: number }> = {}
for (const id of ids) { const t = TEAM_OF[id] ?? '?'; const a = agg[id]; (tm[t] ??= { s: 0, n: 0 }); tm[t].s += a.sum / a.n; tm[t].n++ }
const tl = Object.entries(tm).map(([k, v]) => [k, v.s / v.n] as [string, number]).sort((a, b) => a[1] - b[1])
const tb: Record<string, number[]> = {}; for (const id of ids) (tb[TEAM_OF[id] ?? '?'] ??= []).push(agg[id].best)
const tbl = Object.entries(tb).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length] as [string, number]).sort((a, b) => a[1] - b[1])
console.log('MEILLEUR TOUR PAR ÉCURIE (air libre) :', tbl.map(([k, v]) => k + ' +' + (v - tbl[0][1]).toFixed(2)).join(' | '))
console.log('RYTHME PAR ÉCURIE (moyenne des 2 pilotes, écart au meilleur) :', tl.map(([k, v]) => k + ' +' + (v - tl[0][1]).toFixed(2)).join(' | '))
const ref = agg[ids[0]].sum / agg[ids[0]].n
for (const id of ids) { const a = agg[id]; console.log(id.padEnd(4), 'rythme', (a.sum / a.n).toFixed(2), '+' + (a.sum / a.n - ref).toFixed(2), 'meilleur', a.best.toFixed(2), 'pos moy', (a.pos / seeds).toFixed(1), 'vict', a.wins, 'podiums', a.pod, 'abandons', a.dnf) }
