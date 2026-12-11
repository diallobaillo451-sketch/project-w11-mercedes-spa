/** Tests du championnat : saison sur les pistes jouables, totaux pilotes/constructeurs et champions. npx tsx tests/career.test.ts */
import { award, careerCalendar, careerTrack, leaders, newCareer, playerPos, loadCareer, resolveCareerConditions } from '../src/core/career.ts'
import { CIRCUITS as TRACKS, type CircuitId, trackForGrandPrix } from '../src/core/circuit.ts'
import { DRIVERS, TEAMS } from '../src/data/drivers.ts'
let fails = 0
const check = (name: string, ok: boolean, info = '') => { console.log((ok ? 'OK   ' : 'ÉCHEC ') + name + (info ? ' — ' + info : '')); if (!ok) fails++ }
const g = globalThis as unknown as { localStorage: Storage }
const mem = new Map<string, string>()
g.localStorage = { getItem: key => mem.get(key) ?? null, setItem: (key, value) => mem.set(key, value), removeItem: key => { mem.delete(key) } } as Storage

check('mapping Spa vers la manche de Belgique', careerTrack('bel', () => true) === 'spa', String(careerTrack('bel', () => true)))
check('mapping circuit hors assets reste indisponible', careerTrack('tur', () => true) === null, String(careerTrack('tur', () => true)))   // Yas (abu) est maintenant jouable : Istanbul sert d'exemple
check('Montréal (can) et Magny-Cours (mgc) sont jouables en carrière', careerTrack('can', () => true) === 'montreal' && careerTrack('mgc', () => true) === 'magnycours', `${careerTrack('can', () => true)} / ${careerTrack('mgc', () => true)}`)
check('mapping de la 2e manche Styrie vers Red Bull Ring', careerTrack('sty', () => true) === 'redbull', String(careerTrack('sty', () => true)))
check('le mode dynamique suit le tirage climatique et garde les événements météo', resolveCareerConditions('dynamic', 'wet', ['averse', 'safety car']).weather === 'wet' && resolveCareerConditions('dynamic', 'wet', ['averse', 'safety car']).events.includes('averse'))
check('un preset fixe impose la météo du week-end et neutralise les averses aléatoires', resolveCareerConditions('rain', 'dry', ['averse', 'safety car']).weather === 'rain' && resolveCareerConditions('rain', 'dry', ['averse', 'safety car']).events.join(',') === 'safety car')
check('chaque preset carrière est transmis tel quel', (['dry', 'damp', 'wet', 'rain'] as const).every(w => resolveCareerConditions(w, 'dry', []).weather === w))

const expected = ['spa', 'monza', 'barcelona', 'sepang', 'silverstone', 'marina', 'redbull', 'bahrain', 'hungaroring', 'interlagos', 'imola', 'albertpark', 'nurburgring', 'shanghai', 'yas'] as CircuitId[]
const enabled = new Set(expected)
const calendar = careerCalendar(id => enabled.has(id))
const scheduledTracks = calendar.map(c => c.trackId)
check('la saison compte les 15 circuits activés du jeu', calendar.length === expected.length && expected.every(id => scheduledTracks.includes(id)), scheduledTracks.join(', '))
check('chaque circuit activé apparaît une seule fois et aucune piste inactive ne s’ajoute', new Set(scheduledTracks).size === expected.length && scheduledTracks.every(id => enabled.has(id)))
check('chaque manche du calendrier conduit à la bonne piste physique', calendar.every(c => trackForGrandPrix(c.id) === c.trackId && !!TRACKS[c.trackId]))
check('les alias Styrian GP et 70e anniversaire ne créent pas de doublons', calendar.filter(c => c.trackId === 'redbull').length === 1 && calendar.filter(c => c.trackId === 'silverstone').length === 1)

const state = newCareer('ham', 75, 1234)
check('les 20 pilotes commencent tous à zéro', Object.keys(state.points).length === DRIVERS.length && Object.values(state.points).every(pts => pts === 0))
check('les 10 constructeurs commencent tous à zéro', Object.keys(state.constructors).length === Object.keys(TEAMS).length && Object.values(state.constructors).every(pts => pts === 0))
award(state, calendar[0].id, [
  { id: 'ham', pos: 1, dnf: false, fl: true },
  { id: 'bot', pos: 2, dnf: false, fl: false },
  { id: 'ver', pos: 3, dnf: false, fl: false },
  { id: 'lat', pos: 11, dnf: false, fl: false },
], { weather: 'dry', simulated: false })
check('le vainqueur reçoit 26 points avec le meilleur tour', state.points.ham === 26, String(state.points.ham))
check('les points d’un pilote IA sont cumulés', state.points.bot === 18 && state.points.ver === 15, `BOT ${state.points.bot}, VER ${state.points.ver}`)
check('chaque équipe reçoit les points de ses pilotes classés', state.constructors.mercedes === 44 && state.constructors.redbull === 15, `Mercedes ${state.constructors.mercedes}, Red Bull ${state.constructors.redbull}`)
check('aucun point au-delà du top 10', state.points.lat === 0)
check('la position championnat est recalculée depuis les points', playerPos(state) >= 1, `P${playerPos(state)}`)
check('la sauvegarde recharge le même état avec tous les constructeurs', loadCareer()?.constructors.williams === 0 && loadCareer()?.points.ham === 26)

const fullSeason = newCareer('ham', 75, 5678)
calendar.forEach((round, roundIndex) => {
  const rows = DRIVERS.map((driver, i) => ({ id: driver.id, pos: (i + roundIndex * 7) % DRIVERS.length + 1, dnf: false, fl: i === roundIndex % DRIVERS.length }))
  award(fullSeason, round.id, rows, { weather: 'dry', simulated: false })
})
const driverChampions = leaders(fullSeason.points), constructorChampions = leaders(fullSeason.constructors)
const totalDriverPoints = Object.values(fullSeason.points).reduce((sum, pts) => sum + pts, 0)
const totalConstructorPoints = Object.values(fullSeason.constructors).reduce((sum, pts) => sum + pts, 0)
check('toute la saison se dispute sur les pistes du calendrier', fullSeason.round === calendar.length && fullSeason.results.length === calendar.length && fullSeason.results.every(r => !r.simulated), `${fullSeason.round}/${calendar.length}`)
check('la fin de saison détermine un champion pilote et un constructeur', driverChampions.length > 0 && constructorChampions.length > 0, `${driverChampions[0]?.[0]} / ${constructorChampions[0]?.[0]}`)
check('le total constructeur égale les points attribués aux pilotes', totalDriverPoints === totalConstructorPoints, `${totalDriverPoints} pts`)
console.log(fails ? `${fails} échec(s)` : 'tous les tests carrière passent')
process.exit(fails ? 1 : 0)
