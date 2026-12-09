/** Championnat carrière : une manche par circuit jouable du build, points 2020 et météo/aléas tirés. */
import { CIRCUITS as SEASON_CIRCUITS, DRIVERS, TEAMS, carOfTeam, type Circuit as SeasonCircuit } from '../data/drivers.ts'
import { CIRCUITS as TRACKS, isCircuitEnabled, trackForGrandPrix, type CircuitId } from './circuit.ts'
import { CARS2020 } from '../physics/cars2020.ts'
import { POINTS, SKILL, SPA_Q } from '../race/data.ts'
import type { Weather } from './weekend.ts'

export interface CareerRound extends SeasonCircuit { trackId: CircuitId }
export interface RoundResult { circuit: string; pos: number; fl: boolean; dnf: boolean; simulated: boolean; weather: Weather }
export interface CareerState {
  v: 2; driver: string; round: number; seed: number; difficulty: number
  points: Record<string, number>; constructors: Record<string, number>
  results: RoundResult[]
}
const KEY = 'w11.career.v2'

/** Calendrier propre à la carrière : chaque piste incluse dans le jeu apparaît une fois, sans GP simulé ni doublon. */
export function careerCalendar(enabled: (id: CircuitId) => boolean = isCircuitEnabled): CareerRound[] {
  const seen = new Set<CircuitId>()
  const calendar: CareerRound[] = []
  for (const round of SEASON_CIRCUITS) {
    const trackId = trackForGrandPrix(round.id)
    if (!round.career || !trackId || !TRACKS[trackId] || !enabled(trackId) || seen.has(trackId)) continue
    seen.add(trackId)
    calendar.push({ ...round, round: calendar.length + 1, available: true, trackId })
  }
  return calendar
}
/** Piste physique associée à une manche, uniquement si elle est incluse dans le build courant. */
export function careerTrack(gp: string, enabled: (id: CircuitId) => boolean = isCircuitEnabled): CircuitId | null {
  const id = trackForGrandPrix(gp)
  return id && enabled(id) ? id : null
}

export function newCareer(driver: string, difficulty: number, seed = Date.now() & 0xffffff): CareerState {
  const points: Record<string, number> = {}
  const constructors: Record<string, number> = {}
  for (const d of DRIVERS) points[d.id] = 0
  for (const team of Object.keys(TEAMS)) constructors[team] = 0
  return { v: 2, driver, round: 0, seed, difficulty, points, constructors, results: [] }
}
export function saveCareer(c: CareerState) { try { localStorage.setItem(KEY, JSON.stringify(c)) } catch { /* mode privé */ } }
export function loadCareer(): CareerState | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as CareerState | null
    if (!s || s.v !== 2 || !DRIVERS.some(d => d.id === s.driver) || !Number.isInteger(s.round) || s.round < 0) return null
    // Complète les compteurs pour les éventuels pilotes/équipes manquants dans une sauvegarde partielle.
    const points = Object.fromEntries(DRIVERS.map(d => [d.id, Number.isFinite(s.points?.[d.id]) ? s.points[d.id] : 0]))
    const constructors = Object.fromEntries(Object.keys(TEAMS).map(id => [id, Number.isFinite(s.constructors?.[id]) ? s.constructors[id] : 0]))
    return { ...s, points, constructors, results: Array.isArray(s.results) ? s.results : [] }
  } catch { return null }
}
export function clearCareer() { try { localStorage.removeItem(KEY) } catch { /* */ } }

export class Rng {
  s: number
  constructor(seed: number) { this.s = seed >>> 0 || 1 }
  next() { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** météo du week-end, tirée du climat du circuit */
export function rollWeather(c: SeasonCircuit, rng: Rng): Weather {
  const u = rng.next()
  if (u < c.rain * 0.45) return 'rain'
  if (u < c.rain) return c.rain > 0.25 ? 'wet' : 'damp'
  if (u < c.rain + 0.12) return 'damp'
  return 'dry'
}
export type CareerWeather = 'dynamic' | Weather
/** Météo retenue pour le week-end : tirage climatique ou preset choisi par le joueur. */
export function resolveCareerWeather(choice: CareerWeather, automatic: Weather): Weather {
  return choice === 'dynamic' ? automatic : choice
}
/** Les averses aléatoires restent actives en dynamique, mais ne contournent pas un preset fixe. */
export function resolveCareerConditions(choice: CareerWeather, automatic: Weather, events: string[]) {
  return { weather: resolveCareerWeather(choice, automatic), events: choice === 'dynamic' ? events : events.filter(event => event !== 'averse') }
}
/** aléas annoncés au départ (SC, averse, panne, drapeau rouge) — la course les joue vraiment quand la piste est là */
export function rollEvents(c: SeasonCircuit, rng: Rng): string[] {
  const ev: string[] = []
  if (rng.next() < 0.18 + c.rain * 0.25) ev.push('safety car')
  if (rng.next() < 0.1) ev.push('virtual safety car')
  if (rng.next() < c.rain * 0.55) ev.push('averse')
  if (rng.next() < 0.07) ev.push('drapeau rouge')
  if (rng.next() < 0.12) ev.push('panne mécanique')
  return ev
}

/** Classement simulé uniquement pour les tests ou extensions futures ; la saison courante ne simule aucune piste. */
export function simulateRound(st: CareerState, _circuit: SeasonCircuit): { id: string; pos: number; dnf: boolean; fl: boolean }[] {
  const rng = new Rng((st.seed + st.round * 997) >>> 0)
  const rows = DRIVERS.map(d => {
    const car = CARS2020[carOfTeam(d.team)] ?? CARS2020.w11
    const skill = SKILL[d.id]?.cons ?? 0.85
    let pace = (SPA_Q[d.id] ?? 104) * (car.spaQ / 101.252)
    if (d.id === st.driver) pace *= 1.06 - 0.1 * (st.difficulty / 100)
    pace *= 1 + (rng.next() - 0.5) * 0.012 * (1.4 - skill)
    const dnf = rng.next() < (d.id === st.driver ? 0.03 : 0.045)
    return { id: d.id, pace, dnf }
  }).sort((a, b) => (a.dnf ? 1 : 0) - (b.dnf ? 1 : 0) || a.pace - b.pace)
  const fl = rows.find(r => !r.dnf)?.id ?? rows[0].id
  return rows.map((r, i) => ({ id: r.id, pos: i + 1, dnf: r.dnf, fl: r.id === fl }))
}

/** 25-18-15-12-10-8-6-4-2-1 + 1 pt du meilleur tour dans le top 10. */
export function award(st: CareerState, circuit: string, rows: { id: string; pos: number; dnf: boolean; fl: boolean }[], opts: { weather: Weather; simulated: boolean; half?: boolean }) {
  const scale = opts.half ? 0.5 : 1
  for (const r of rows) {
    if (r.dnf || r.pos > 10) continue
    const pts = (POINTS[r.pos - 1] ?? 0) * scale + (r.fl && r.pos <= 10 ? 1 : 0)
    st.points[r.id] = (st.points[r.id] ?? 0) + pts
    const team = DRIVERS.find(d => d.id === r.id)?.team ?? ''
    if (team) st.constructors[team] = (st.constructors[team] ?? 0) + pts
  }
  const me = rows.find(r => r.id === st.driver)
  st.results.push({ circuit, pos: me?.pos ?? 20, fl: !!me?.fl, dnf: !!me?.dnf, simulated: opts.simulated, weather: opts.weather })
  st.round++
  saveCareer(st)
}
export function table(points: Record<string, number>) {
  return Object.entries(points).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}
/** Tous les co-leaders en cas d'égalité au total de points. */
export function leaders(points: Record<string, number>): [string, number][] {
  const order = table(points)
  if (!order.length) return []
  return order.filter(([, pts]) => pts === order[0][1])
}
export function playerPos(st: CareerState) { return table(st.points).findIndex(([id]) => id === st.driver) + 1 }
