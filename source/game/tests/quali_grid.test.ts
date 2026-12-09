import { Weekend, defaultPlan, type SessionResult } from '../src/core/weekend.ts'
import { rankByLapTime, startingGrid } from '../src/core/quali.ts'
import { SPA_Q } from '../src/race/data.ts'

const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'OK   ' : 'ÉCHEC '}${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures++
}
let failures = 0

const sample = rankByLapTime([
  { id: 'slow', best: 102.4 },
  { id: 'no-time', best: null },
  { id: 'fast', best: 99.8 },
  { id: 'invalid', best: Number.NaN },
])
check('les meilleurs tours valides précèdent les pilotes sans temps', sample.map(x => x.id).join(',') === 'fast,slow,no-time,invalid', sample.map(x => x.id).join(', '))

const ids = Object.keys(SPA_Q).sort()
const q1Rank = ids.map((id, i) => ({ id, best: 100 + i }))
const q2Rank = q1Rank.slice(0, 15).map((x, i) => ({ id: x.id, best: 90 + i }))
const q3Rank = q2Rank.slice(0, 10).map((x, i) => ({ id: x.id, best: 80 + i }))
const makeResult = (id: 'Q1' | 'Q2' | 'Q3', cls: NonNullable<SessionResult['cls']>): SessionResult => ({
  id, best: null, sectors: null, bestSectors: [Infinity, Infinity, Infinity], laps: 0, valid: 0, vmax: 0,
  lapTimes: [], penalties: 0, pos: 0, cls,
})
const wk = new Weekend({ plan: defaultPlan(ids[0] ?? 'ham'), idx: 6, results: [
  makeResult('Q1', q1Rank.slice().reverse()),
  makeResult('Q2', q2Rank.slice().reverse()),
  makeResult('Q3', q3Rank.slice().reverse()),
], started: 0, fuel: 30 })
const expected = [
  ...q3Rank.slice(0, 10),
  ...q2Rank.slice(10, 15),
  ...q1Rank.slice(15, 20),
].map(x => x.id)
const grid = startingGrid(wk, ids[0] ?? 'ham')
check('grille : Q3 devant, puis Q2 P11–P15 et Q1 P16–P20', grid.join(',') === expected.join(','), `attendu ${expected.slice(0, 3).join('/')}…${expected.slice(-3).join('/')} ; obtenu ${grid.slice(0, 3).join('/')}…${grid.slice(-3).join('/')}`)

const pole = expected[0]
const q3 = wk.st.results.find(r => r.id === 'Q3')!
q3.gridPen = { [pole]: 2 }
const penalized = startingGrid(wk, ids[0] ?? 'ham')
check('les pénalités sont appliquées après le classement au chrono', penalized[2] === pole && penalized[0] !== pole, `pole déplacée en P${penalized.indexOf(pole) + 1}`)

if (failures) process.exit(1)
