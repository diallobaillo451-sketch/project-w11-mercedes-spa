// Headless, reduced dynamics for all 20 cars. ML=0 for the no-advice path.
// LAPS=12 CIRCUIT_ID=redbull node tests/race_ml_sweep.ts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CIRCUITS, CIRCUIT_GP_CODE } from '../src/core/circuit.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { Pitlane } from '../src/track/pitlane.ts'
import { RaceSim } from '../src/race/sim.ts'

const laps = Number(process.env.LAPS ?? 3)
const seed = Number(process.env.SEED ?? 7)
const circuits = Object.values(CIRCUITS).filter(c => !process.env.CIRCUIT_ID || c.id === process.env.CIRCUIT_ID)
assert.ok(circuits.length)
const scores: { score: number; reversed: boolean }[] = []
for (const c of circuits) {
  const dir = resolve(process.env.W11_ASSETS ?? 'public', c.trackDir)
  const meta = JSON.parse(readFileSync(resolve(dir, 'surface.json'), 'utf8'))
  const buf = readFileSync(resolve(dir, 'surface.bin'))
  const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2), true, c.id)
  const line = buildRacingLine(track, 1600, c.id === 'barcelona' ? .9 : 1, c.id === 'yas' ? 2 : .95, c.id)
  const pitPath = resolve(dir, 'pitlane.json')
  const pit = c.optionalAssets.pitlane && existsSync(pitPath)
    ? new Pitlane(JSON.parse(readFileSync(pitPath, 'utf8')), c.pit) : null
  const sim = new RaceSim({ track, line, pit, kind: 'race', circuit: CIRCUIT_GP_CODE[c.id],
    gates: c.gates, laps, player: 'ham', seed, playerAi: true })
  sim.difficulty = 110
  sim.intelligence.enabled = process.env.ML !== '0'
  // Independent check of transfer to the simulator. Record both crossings,
  // exclude service cycles and censor observations if either driver retires.
  const crossings = new Map<number, { time: number; stops: number; pit: boolean }>()
  const pairs: { next: number; front: number; back: number; score: number }[] = []
  const record = sim.intelligence.atLine.bind(sim.intelligence)
  const key = (i: number, lap: number) => i * (laps + 1) + lap
  sim.intelligence.atLine = (s, r) => {
    record(s, r)
    if (r.laps < 1 || r.laps > laps) return
    crossings.set(key(r.i, r.laps), { time: r.lapT0, stops: r.stops, pit: r.inPit || r.mode === 'pit' })
    const d = s.intelligence.duels[r.i]
    if (d) pairs.push({ next: r.laps + 1, front: d.front, back: r.i, score: d.score })
  }
  sim.planRace()
  sim.ctrl.go()
  const start = performance.now()
  while (sim.t < 220 * laps + 180 && sim.ctrl.phase !== 'done') sim.update(1 / 30)
  const finished = sim.cars.filter(r => r.finished)
  const stops = sim.cars.reduce((sum, r) => sum + r.stops, 0)
  const stats = sim.intelligence.stats
  for (const { next, front, back, score } of pairs) {
    const a = crossings.get(key(front, next)), b = crossings.get(key(back, next))
    if (!a || !b || a.pit || b.pit || a.time === b.time ||
        a.stops !== crossings.get(key(front, next - 1))?.stops ||
        b.stops !== crossings.get(key(back, next - 1))?.stops) continue
    scores.push({ score, reversed: b.time < a.time })
  }
  console.log(JSON.stringify({ id: c.id, ms: Math.round(performance.now() - start),
    laps, seed, finished: finished.length, retired: sim.cars.filter(r => r.out).length,
    winner: sim.leader().id, seconds: +sim.leader().finishT.toFixed(2), stops, ...stats }))
  assert.ok(finished.some(r => r.laps >= laps), c.id)
  assert.ok(sim.cars.every(r => Number.isFinite(r.dist + r.v)), c.id)
  assert.equal(sim.ctrl.phase, 'done', c.id)
  assert.equal(pairs.length, stats.duels)
  assert.ok(stats.adjusted <= stats.duels && stats.earlier <= stats.windows)
  if (laps <= 10) assert.equal(stats.windows, 0)
  if (!sim.intelligence.enabled) assert.equal(stats.duels + stats.windows, 0)
}
if (scores.length) {
  const positives = scores.filter(x => x.reversed), negatives = scores.filter(x => !x.reversed)
  let wins = 0
  for (const p of positives) for (const n of negatives) wins += p.score > n.score ? 1 : p.score === n.score ? .5 : 0
  const pairs = positives.length * negatives.length
  console.log(JSON.stringify({ observed: scores.length, reversals: positives.length,
    auc: pairs ? +(wins / pairs).toFixed(4) : null }))
}
