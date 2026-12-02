/** Tests du championnat : mapping circuit, simulation des manches indisponibles, points et progression. npx tsx tests/career.test.ts */
import { award, careerCalendar, careerTrack, newCareer, playerPos, simulateUnavailableRounds } from '../src/core/career.ts'
import { trackForGrandPrix } from '../src/core/circuit.ts'
let fails = 0
const check = (name: string, ok: boolean, info = '') => { console.log((ok ? 'OK   ' : 'ÉCHEC ') + name + (info ? ' — ' + info : '')); if (!ok) fails++ }
const g = globalThis as unknown as { localStorage: Storage }
const mem = new Map<string, string>()
g.localStorage = { getItem: key => mem.get(key) ?? null, setItem: (key, value) => mem.set(key, value), removeItem: key => { mem.delete(key) } } as Storage

check('mapping Spa vers la manche de Belgique', careerTrack('bel', () => true) === 'spa', String(careerTrack('bel', () => true)))
check('mapping circuit hors assets reste indisponible', careerTrack('can', () => true) === null, String(careerTrack('can', () => true)))
check('mapping de la 2e manche Styrie vers Red Bull Ring', careerTrack('sty', () => true) === 'redbull', String(careerTrack('sty', () => true)))

const calendar = careerCalendar()
const state = newCareer('ham', 75, 1234)
const target = trackForGrandPrix(calendar[10].id)
const skipped = simulateUnavailableRounds(state, id => id === target)
check('simulation saute uniquement jusqu’à la prochaine piste activée', skipped === 10 && state.round === 10 && state.results.length === 10, `${skipped} manches, progression ${state.round}/${calendar.length}`)
check('toutes les manches sautées sont marquées simulées', state.results.length === 10 && state.results.every(r => r.simulated), String(state.results.filter(r => r.simulated).length))

const beforeHam = state.points.ham ?? 0
const beforeBot = state.points.bot ?? 0
award(state, calendar[state.round].id, [
  { id: 'ham', pos: 1, dnf: false, fl: true },
  { id: 'bot', pos: 2, dnf: false, fl: false },
  { id: 'max', pos: 11, dnf: false, fl: false },
], { weather: 'dry', simulated: false })
check('points du vainqueur avec meilleur tour et progression de manche', state.points.ham - beforeHam === 26 && state.round === 11, `${state.points.ham - beforeHam} pts, manche ${state.round}`)
check('points du deuxième et aucun point au-delà du top 10', state.points.bot - beforeBot === 18 && (state.points.max ?? 0) === 0, `BOT +${state.points.bot - beforeBot}, MAX ${state.points.max ?? 0}`)
check('position championnat recalculée depuis les points', playerPos(state) >= 1, `P${playerPos(state)}`)

const allSim = newCareer('ham', 75, 5678)
const total = simulateUnavailableRounds(allSim, () => false)
check('championnat sans aucune piste activée se termine par simulation', total === calendar.length && allSim.round === calendar.length && allSim.results.every(r => r.simulated), `${total}/${calendar.length} manches`)
console.log(fails ? `${fails} échec(s)` : 'tous les tests carrière passent')
process.exit(fails ? 1 : 0)
