import { GRID_END, GRID_MERGE, LAUNCH_SECONDS, launchLine, passingLane, trafficLimit } from './pursuit.ts'
import { filmGrip, dryBlocks } from '../physics/tread.ts'
import { drainageSpeed } from '../physics/env.ts'
import { gridSlot } from './grid.ts'
/** Lot 8 C — plateau IA 2020 (19 adversaires + le joueur) : simulation « espace piste » (abscisse s, écart latéral d,
 *  vitesse v) à 60 Hz. Chaque adversaire suit un profil de vitesse calculé avec la physique 2020 de SON équipe
 *  (cars2020.ts : moteur, appui, traînée ; DRS ouvert dans les zones) puis calé sur les vrais temps de Spa 2020, et
 *  applique : rythme pilote, pneus (gomme, usure, température), carburant, dégâts, aspiration / air sale, DRS (< 1 s à
 *  la détection, dès le 3e tour), attaque / défense, drapeaux bleus, trafic en essais / qualif, stratégie et arrêts aux
 *  stands par la vraie voie des stands, erreurs RARES et liées à la situation (pluie, pneus froids, pression, trafic),
 *  contacts (avec dégâts) entre IA et avec la voiture du joueur (physique complète, Vehicle.carHit).
 *  Les règles, drapeaux, safety car, VSC, drapeau rouge, commissaires et pénalités sont dans control.ts.
 *  Choix assumé (E) : les IA ne font pas tourner le modèle de pneus/suspension complet du joueur (19 × 240 Hz serait
 *  trop lourd pour l'iPhone) ; leur dynamique est longitudinale + latérale dans le repère de la piste. */
import type { TrackSurface } from '../track/surface.ts'
import { type RacingLine, speedProfile, profileLapTime } from '../track/racingLine.ts'
import { referenceLine, brakingTargets, brakeReserve } from './reference.ts'
import { CARS2020, applyCarPhysics, currentCar } from '../physics/cars2020.ts'
import { W11 } from '../physics/params.ts'
import { icePower, ramp } from '../physics/powertrain.ts'
import { Slipstream, WakeTrail, WAKE_RANGE } from '../physics/slipstream.ts'
import { DRIVERS, carOfTeam } from '../data/drivers.ts'
import { pitBoxP, type Pitlane } from '../track/pitlane.ts'
import type { Vehicle } from '../physics/vehicle.ts'
import { drsZones, type SessionKind } from '../core/session.ts'
import { SPA_Q, DRIVING, POLE_2020, SKILL, PIT_CREW, RELIAB, GARAGE_ORDER, PHYSICS_TO_RACE, TYRE, type Comp, type Skill } from './data.ts'
import { RaceControl } from './control.ts'
import { boxHit, solveImpulse, type Hit } from './contact.ts'
import { HybridBank, COMP, type DriveCmd } from './hybrid.ts'
import { tempFactor, effTemp } from '../physics/tyre.ts'
import { AI_SPREAD, AI_BOOST_T, AI_TEAM_SPREAD, physKFor } from './tuning.ts'
import { aiDifficultyTuning } from './ai-difficulty.ts'
import { RaceIntelligence } from './intelligence.ts'
import { readCorners } from './corners.ts'
import { type Scenarios, type ScnPlan, planScenarios, scenariosFromEnv } from './scenarios.ts'

/** adhérence relative au sec d'un composé sur piste mouillée (film d'eau moyen w, mm) : reprise de Env.grip */
export function wetGrip(c: Comp, w: number) {
  return filmGrip(c === 'I' ? 'inter' : c === 'W' ? 'wet' : 'slick', w)
}
const XP_SIM = ((globalThis as any).process?.env ?? {}) as Record<string, string | undefined>   // réglages d'essai (Node)
interface CBody { r: Racer; v: Vehicle | null; x: number; z: number; fx: number; fz: number; vx: number; vz: number; m: number }
interface Contact { a: CBody; b: CBody; h: Hit; dv: number }

export class Rng {
  s: number
  constructor(seed: number) { this.s = seed >>> 0 || 1 }
  next() { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  gauss() { const u = Math.max(1e-9, this.next()), v = this.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) }
  pick<T>(a: T[]) { return a[Math.floor(this.next() * a.length)] }
}
export type AiMode = 'garage' | 'grid' | 'formation' | 'race' | 'out' | 'push' | 'cool' | 'in' | 'pit' | 'spun' | 'dnf' | 'redq' | 'sc'
export interface TeamProf { v: Float64Array; vD: Float64Array; /** plafond physique (voitures hybrides) : profil μ = 1 × PHYS_K, sans / avec DRS */ vP: Float64Array; vPD: Float64Array; T: number; mu: number; aMax: number; /** masse et aéro de l'équipe (profils mouillés) */ car?: { m: number; ClA: number; CdA: number } }
export interface Racer {
  i: number; id: string; code: string; num: number; team: string; car: string; player: boolean; sk: Skill
  dist: number; s: number; d: number; v: number; lat: number; idx: number; lastS: number
  laps: number; lapT0: number; secT0: number; sector: number; sectors: number[]; last: number; best: number; lapValid: boolean
  lapTimes: number[]; bestBy: Record<string, number>
  tyre: { c: Comp; age: number; temp: number; flat: number; punct: number; used: Comp[] }; fuel: number
  dmg: { fw: number; rw: number; floor: number }
  mode: AiMode; prevMode: AiMode; out: string | null
  /** gestion des pneus (lift & coast) : ≈ +0,35 s au tour, usure × 0,78 */
  manage: boolean
  boxD?: number; column?: number; mergeAt?: number
  kq: number; prof: TeamProf
  off: number | null; side: number; attackT: number; defMoved: boolean; yieldT: number; weave: number
  defended?: boolean
  err: { kind: string; t: number } | null; stopT: number
  drs: boolean; drsArmed: number
  pitP: number; pitT: number; pitWhy: string; wantPit: string | null; plan: { lap: number; c: Comp }[]; boxP: number; stops: number
  pen: number; dtPend: number; sgPend: number; penServed: number; warnings: number; bw: boolean; gridPen: number
  gap: number; int: number; pos: number; finished: boolean; finishT: number; blueT: number; slot: number
  runs: number[]; runIdx: number; pushLeft: number
  /** moteur (audio) : régime réel et accélérateur, écrits par la physique complète ou estimés par aiEngineState() */
  rpm?: number; thr?: number; gear?: number
  wx: number; wy: number; wz: number; hx: number; hz: number; nx: number; ny: number; nz: number; steer: number; spin: number
  /** angle réel des roues avant en radians (+ = droite), défini par la physique hybride */
  steerRad?: number
  /** orientation du corps rigide (physique hybride) ; null = pose piste + couche visuelle */
  q: number[] | null
  pitPhase: string; sepT: number; pitLat: number
  inPit: boolean
}
export interface Msg { t: number; text: string; kind: 'rc' | 'info' | 'pen' | 'flag' | 'team' }
const CL = 5.6 // longueur d'une F1 2020 (m)
/** Même charge de départ pour le joueur et les IA, réserve de formation incluse. */
export const raceFuel = (laps: number, length: number) => Math.min(110, 2.45 * (laps + 1) * length / 7004 + 2)
const CW = 1.9 // largeur + marge (m)
export const PIT_LIMIT = 80 / 3.6
const PHYS_BASE = 1
const aiTime = (t: number, pole: number, _circuit = '') => (pole + (t - pole) * AI_SPREAD) / AI_BOOST_T

export class RaceSim {
  readonly intelligence = new RaceIntelligence()
  readonly corners:ReturnType<typeof readCorners>
  private readonly brakeTargets:number[]
  track: TrackSurface; line: RacingLine; L: number; N: number; ds: number
  kind: SessionKind; circuit: string; laps: number; rng: Rng
  cars: Racer[] = []; player: Racer; t = 0; started = false
  pit: Pitlane | null; pitCum: Float32Array | null = null; pitLen = 0; pitEntryS = 0
  zones: [number, number][]; drsDet: number[]
  crit: Float32Array; critSum = 0
  ctrl: RaceControl
  profs = new Map<string, TeamProf>()
  private wetCaps = new Map<TeamProf, Map<number, Float64Array>>()
  /** Profil de piste mouillée avec la puissance disponible de chaque équipe. */
  wetCap(pf: TeamProf, mu: number, drs: boolean) {
    // Le profil d'équipe identifie déjà le moteur et l'aéro. Clé entière
    // par palier et DRS, sans formatage de chaînes pour chaque IA à 60 Hz.
    const level = Math.max(15, Math.floor(mu / .02)), key = level * 2 + Number(drs)
    let cache = this.wetCaps.get(pf)
    if (!cache) this.wetCaps.set(pf, cache = new Map())
    let v = cache.get(key)
    if (!v) {
      const c = pf.car ?? { m: W11.massMin + 12, ClA: W11.ClA, CdA: W11.CdA }
      v = speedProfile(this.track, this.line, { ...c, power: () => pf.aMax * c.m }, level * .02, drs ? this.drsMask() : undefined)
      for (let k = 0; k < this.N; k++) v[k] *= this.physK
      // The playable strip at the exit of Mercedes Arena T2 narrows to
      // five metres. Allow for wet front-tyre slip before opening the wheel.
      // Taper in distance and grip so a drying track releases the reserve.
      if(this.line.venue==='nurburgring' && this.line.road) {
        const margin=.19*(1-ramp(level*.02,.60,.97))
        for(let i=Math.floor(1050/this.ds);i*this.ds<1250;i++){
          const s=i*this.ds
          v[i]*=1-margin*ramp(s,1050,1120)*(1-ramp(s,1175,1250))
        }
      }
      // Deux pilotes par équipe, avec leurs gommes et paliers récents.
      if (cache.size >= 8) cache.delete(cache.keys().next().value!)
      cache.set(key, v)
    }
    return v
  }
  private drsM: Uint8Array | null = null
  private drsMask() { if (!this.drsM) { const m = this.drsM = new Uint8Array(this.N); for (const [a, b] of this.zones) for (let i = 0; i < this.N; i++) { const s = i * this.ds; if (s >= a && s <= b) m[i] = 1 } } return this.drsM }
  leaderT: Float64Array; binW = 25
  msgs: Msg[] = []; onMsg: ((m: Msg) => void) | null = null
  vehicle: Vehicle | null = null
  /** 40–110. 85 = rythme de référence (Spa 2020). Plus bas : IA plus lentes, plus d'erreurs, stratégie moins agressive. */
  difficulty = 110
  /** les 3–4 IA autour du joueur passent sur Vehicle (activé par le jeu, pas par les tests) */
  hybridOn = false
  near = new Set<number>()
  /** safety car en physique complète (créée au premier déploiement) */
  scPhys: import('./safetyCarPhys.ts').SafetyCarPhys | null = null
  cmd = new Map<number, DriveCmd>()
  private hybridBank: HybridBank | null = null
  private trails: WakeTrail[] = []
  private flows: Slipstream[] = []
  private emitters: Racer[] = []
  private flap = new Float32Array(20)
  /** corps rigide d'une IA en physique complète (rendu : débattement réel des roues), null en 1D */
  vehicleOf(r: Racer): Vehicle | null { return this.hybridBank?.vehicleOf(r) ?? null }
  driverTelemetry(r:Racer){ return this.drives(r) ? this.hybridBank?.telemetry(r) ?? null : null }
  wetness = () => 0
  /** météo dynamique (phase 16) : pluie moyenne attendue (mm/h) sur les h prochaines secondes ; 0 = pas de prévision (météo fixe) */
  forecast = (_h: number) => 0
  /** pari météo d'un pilote : un bon pilote sous la pluie ose garder les slicks / repasser en slicks plus tôt (−1 prudent … +1 audacieux) */
  private wxGamble(r: Racer) { return (r.sk.wet - 0.85) * 4 + (((r.id.charCodeAt(0) * 7 + r.id.length * 13) % 11) / 10 - 0.5) * 0.6 }
  sessionLen = 0; chequered = false; wearScale = 1
  /** scénarios de course rares (voir scenarios.ts) */
  scn: Scenarios; scnPlan: ScnPlan | null = null; private scnRng: Rng | null = null; scnLog: string[] = []
  playerOnHot = false; hotK = 0; private tk = 1; gates: [number, number] = [2050, 5000]; physK = PHYS_BASE
  constructor(o: { track: TrackSurface; line: RacingLine; pit: Pitlane | null; kind: SessionKind; circuit?: string; laps?: number; player: string; seed?: number; sessionLen?: number; grid?: string[]; playerAi?: boolean; exclude?: string[]; gates?: [number, number]; physBase?: number; scenarios?: Scenarios }) {
    this.scn = o.scenarios ?? scenariosFromEnv()
    this.track = o.track; this.line = referenceLine(o.track,o.line); this.L = o.track.length; this.N = o.line.N; this.ds = o.track.ds
    this.corners=readCorners(this.line)
    this.kind = o.kind; this.circuit = o.circuit ?? 'bel'; this.laps = o.laps ?? 10; this.rng = new Rng(o.seed ?? (Date.now() & 0xffffff))
    this.pit = o.pit; this.sessionLen = o.sessionLen ?? 0
    this.gates = o.gates ?? [2050 * this.L / 7004, 5000 * this.L / 7004]
    this.physK = physKFor(o.physBase ?? PHYS_BASE)
    this.wearScale = this.kind === 'race' && !this.shortRace ? Math.max(1, Math.min(4.4, 44 / Math.max(1, this.laps))) : 1
    this.zones = drsZones(this.L); this.drsDet = this.zones.filter(z => z[0] > 1).map(z => (z[0] - 120 + this.L) % this.L)
    this.leaderT = new Float64Array(Math.ceil((this.laps + 3) * this.L / this.binW) + 8).fill(NaN)
    this.buildProfiles()
    this.brakeTargets=brakingTargets(this.line,this.corners.turns,this.profs.get('mercedes')!.v)
    this.crit = this.buildCrit()
    if (this.pit) this.rebindPit()
    const order = o.grid ?? this.defaultOrder(o.player)
    const ids = [o.player, ...DRIVERS.map(d => d.id).filter(id => id !== o.player)]
    for (const id of ids) this.cars.push(this.makeRacer(id, id === o.player))
    this.player = this.cars[0]
    for (const _ of this.cars) {
      this.flows.push(new Slipstream())
      this.trails.push(new WakeTrail())
    }
    if (o.playerAi) this.player.player = false
    this.ctrl = new RaceControl(this)
    // grille (course) / garages (essais, qualif)
    order.forEach((id, k) => { const r = this.cars.find(c => c.id === id); if (r) r.slot = k })
    if (this.kind === 'race') for (const r of this.cars) this.placeOnGrid(r)
    else for (const r of this.cars) { if (!r.player) { r.mode = 'garage'; this.planRuns(r) } }
    // qualif : pilotes éliminés à la séance précédente (restent au garage, classés après)
    for (const id of o.exclude ?? []) { const r = this.cars.find(c => c.id === id && !c.player); if (r) { r.out = 'Éliminé'; r.mode = 'garage'; r.runs = [] } }
  }
  /** ordre par défaut : temps réels de Spa 2020 (pilote du joueur à sa place réelle) */
  defaultOrder(_p: string) { return Object.keys(SPA_Q).sort((a, b) => SPA_Q[a] - SPA_Q[b]) }
  private makeRacer(id: string, player: boolean): Racer {
    const d = DRIVERS.find(x => x.id === id)!, team = d.team, prof = this.profs.get(team)!
    // Driver spread within a team only. The chassis gap is already in prof.
    const reference = CARS2020[carOfTeam(team)] ?? CARS2020.w11
    const kq = Math.min(1, reference.spaQ / (SPA_Q[id] ?? reference.spaQ))
    const fuel = this.kind === 'race' ? raceFuel(this.laps, this.L) : 30
    return { i: this.cars.length, id, code: id.toUpperCase(), num: d.num, team, car: carOfTeam(team), player, sk: SKILL[id] ?? SKILL.lat,
      dist: 0, s: 0, d: 0, v: 0, lat: 0, idx: 0, lastS: 0, laps: 0, lapT0: NaN, secT0: NaN, sector: 0, sectors: [], last: NaN, best: NaN, lapValid: true, lapTimes: [], bestBy: {},
      tyre: { c: this.kind === 'race' ? 'M' : 'S', age: 0, temp: 0.8, flat: 0, punct: 0, used: [] }, fuel,
      dmg: { fw: 0, rw: 0, floor: 0 }, mode: 'race', prevMode: 'race', out: null, manage: false, kq, prof,
      off: null, side: 0, attackT: 0, defMoved: false, yieldT: 0, weave: this.rng.next() * 6, err: null, stopT: 0, drs: false, drsArmed: -1,
      pitP: 0, pitT: 0, pitWhy: '', wantPit: null, plan: [], boxP: 0, stops: 0,
      pen: 0, dtPend: 0, sgPend: 0, penServed: 0, warnings: 0, bw: false, gridPen: 0,
      gap: 0, int: 0, pos: 0, finished: false, finishT: 0, blueT: 0, slot: 0, runs: [], runIdx: 0, pushLeft: 0,
      wx: 0, wy: 0, wz: 0, hx: 0, hz: -1, nx: 0, ny: 1, nz: 0, steer: 0, spin: 0, q: null, pitPhase: '', sepT: 0, pitLat: 0, inPit: false }
  }
  /** temps de qualif visé (s) : réel Spa 2020 rapporté à la pole 2020 du circuit */
  targetQ(id: string) { const pole = POLE_2020[this.circuit] ?? 101.252; return aiTime(pole * (SPA_Q[id] ?? 104) / SPA_Q.ham, pole, this.circuit) }
  /** Profils par équipe, moteur et aérodynamique du modèle 2020.
   *  DRS : traînée × 0,84 dans les zones. */
  static profCache = new Map<string, Map<string, TeamProf>>()
  private buildProfiles() {
    const ck = [this.circuit,this.N,this.physK,this.track.length,this.line.road && this.line.venue].join(':')
    const hit = RaceSim.profCache.get(ck); if (hit) { this.profs = hit; return }
    this.buildProfilesRaw(); RaceSim.profCache.set(ck, this.profs)
  }
  private buildProfilesRaw() {
    const keep = currentCar(), drs = new Uint8Array(this.N)
    for (const [a, b] of this.zones) for (let i = 0; i < this.N; i++) { const s = i * this.ds; if (s >= a && s <= b) drs[i] = 1 }
    try { for (const team of GARAGE_ORDER) {
      const id = carOfTeam(team)
      applyCarPhysics(id, AI_TEAM_SPREAD)
      // Same aerodynamic and engine parameters as Vehicle. No inverse fitting
      // of grip to lap times and no mutation of another circuit's calibration.
      const m = W11.massMin + 12
      const power = (v:number) => (icePower(Math.min(12000,9000+v*40),1,'quali') + W11.mgukPower*.9) * W11.driveEff
      const P = {m, ClA:W11.ClA, CdA:W11.CdA, power}
      const mu = this.physK * this.physK
      const vN = speedProfile(this.track,this.line,P,mu)
      const vD = speedProfile(this.track,this.line,P,mu,drs)
      const vP = vN, vPD = vD, aMax = power(75) / m
      this.profs.set(team, { v: vN, vD, vP, vPD, T: profileLapTime(vD, this.ds), mu, aMax, car: { m: P.m, ClA: P.ClA, CdA: P.CdA } })
    }
    } finally { applyCarPhysics(keep) }
  }
  /** points « critiques » (freinages, gros appuis) où se produisent les erreurs : poids ∝ décélération à venir */
  private buildCrit() {
    const v = this.profs.get('mercedes')!.v, N = this.N, c = new Float32Array(N), look = Math.round(60 / this.ds)
    for (let i = 0; i < N; i++) { const dv = v[i] - v[(i + look) % N]; c[i] = Math.max(0, dv - 4) / 30 + (v[i] < 40 ? 0.02 : 0) }
    let s = 0; for (let i = 0; i < N; i++) s += c[i]; this.critSum = s
    return c
  }
  idxOf(s: number) { const n = this.N; return ((Math.floor(s / this.ds) % n) + n) % n }
  wrapS(s: number) { return ((s % this.L) + this.L) % this.L }
  /** écart route (m) de a vers b, dans ]-L/2, L/2] */
  road(a: number, b: number) { let g = b - a; g -= Math.round(g / this.L) * this.L; return g }
  // ───────────── grille, garages, plans de séance
  get shortRace() { return this.kind === 'race' && this.laps <= 10 }
  gridPos(k: number) {
    const {s,d} = gridSlot(this.circuit, k)
    return {s:this.wrapS(s), d}
  }
  placeOnGrid(r: Racer) {
    this.trails[r.i].clear()
    this.flows[r.i].reset()
    const g = this.gridPos(r.slot); r.s = g.s; r.d = g.d; r.v = 0; r.dist = -this.road(g.s, 0); r.lastS = r.s; r.mode = r.player ? 'race' : 'grid'; r.idx = this.idxOf(r.s)
    r.boxD=g.d
    r.mergeAt=GRID_MERGE
    r.column=Math.sign(g.d-this.gridPos(r.slot^1).d) || (r.slot%2 ? 1 : -1)
    this.lastE.delete(r.i) // the starting straight can lie on either side of the timing line
    this.pose(r)
  }
  /** essais / qualif : 1 à 3 relais (sortie, 1–2 tours rapides, retour), le dernier calé avant le drapeau */
  planRuns(r: Racer) {
    const len = this.sessionLen || 900, lap = this.targetQ(r.id) * 1.25
    r.runs = []
    if (this.kind === 'qualifying') {
      // 2 relais : un tôt (banker un temps), un dernier calé pour franchir la ligne juste avant le drapeau
      r.runs.push(4 + this.rng.next() * Math.min(90, len * 0.12))
      r.runs.push(Math.max(r.runs[0] + lap * 3, len - lap * 2.1 - this.rng.next() * 30))
    } else { const n = Math.max(1, Math.min(3, Math.floor(len / (lap * 5 + 90)))); for (let k = 0; k < n; k++) r.runs.push(len * (k + 0.1 + this.rng.next() * 0.4) / n) }
    r.runIdx = 0
  }
  // ───────────── pose monde (rendu, contacts avec le joueur)
  pose(r: Racer) {
    if (r.mode === 'pit' && this.pit && this.pitCum) { const P = this.pit, k = this.pitIdx(r.pitP), k1 = Math.min(P.n - 1, k + 1), f = Math.max(0, Math.min(1, (r.pitP - this.pitCum[k]) / Math.max(0.01, this.pitCum[k1] - this.pitCum[k])))
      r.wx = P.x[k] + (P.x[k1] - P.x[k]) * f; r.wz = P.z[k] + (P.z[k1] - P.z[k]) * f; const hx = P.x[k1] - P.x[k], hz = P.z[k1] - P.z[k], n = Math.hypot(hx, hz) || 1; r.hx = hx / n; r.hz = hz / n
      if (r.pitLat) { const c0 = this.track.centre(P.s[k]); const gx = r.wx - c0.x, gz = r.wz - c0.z, gl = Math.hypot(gx, gz) || 1, ux = gx / gl, uz = gz / gl
        r.wx += ux * r.pitLat; r.wz += uz * r.pitLat
        // virage d'entrée / de sortie du garage : arc de rayon R tangent à la voie de travail à la case
        const G = r as Racer & { _gin?: number; _gout?: number }, gi = G._gin ?? 0, go = G._gout ?? 0
        if (gi > 0 || go > 0) { const R = 3.5, th = (gi > 0 ? gi : go) * Math.PI / 2, a = (gi > 0 ? 1 : -1) * R * Math.sin(th), l = R * (1 - Math.cos(th)), hx0 = r.hx, hz0 = r.hz
          const sg = gi > 0 ? 1 : -1   // entrée : nez vers le garage ; sortie : nez vers la piste
          r.wx += hx0 * a + ux * l; r.wz += hz0 * a + uz * l; r.hx = hx0 * Math.cos(th) + ux * sg * Math.sin(th); r.hz = hz0 * Math.cos(th) + uz * sg * Math.sin(th) } } }
    else { const c = this.track.centre(r.s), rx = -c.tz, rz = c.tx; r.wx = c.x + rx * r.d; r.wz = c.z + rz * r.d
      const a = Math.atan2(r.lat, Math.max(3, r.v)), ca = Math.cos(a), sa = Math.sin(a); r.hx = c.tx * ca + rx * sa; r.hz = c.tz * ca + rz * sa
      if (r.mode === 'spun') { const sp = r.spin; r.hx = c.tx * Math.cos(sp) + rx * Math.sin(sp); r.hz = c.tz * Math.cos(sp) + rz * Math.sin(sp) } }
    const g = this.track.sample(r.wx, r.wz, r.idx, smp); r.wy = g.h; r.nx = g.nx; r.ny = g.ny; r.nz = g.nz
    // anti-rebonds : assiette et hauteur sur le plan des 4 roues (±1,8 m, ±0,8 m), pas sur une seule cellule de 0,25 m de la
    // grille (micro-reliefs → caisse qui sautille, surtout au ralenti des stands). Point hors sol / mur / marche > 35 cm : centre.
    { const tr = this.track, g0 = g.h, i0 = g.i, hx = r.hx, hz = r.hz, rx = -hz, rz = hx
      const q = (px: number, pz: number) => { const w = tr.sample(px, pz, i0, smp4); return (w.type === 0 || w.type === 7 || Math.abs(w.h - g0) > 0.35) ? g0 : w.h }
      const F = q(r.wx + hx * 1.8, r.wz + hz * 1.8), B = q(r.wx - hx * 1.8, r.wz - hz * 1.8), L = q(r.wx - rx * 0.8, r.wz - rz * 0.8), Rr = q(r.wx + rx * 0.8, r.wz + rz * 0.8)
      const ay = F - B, by = Rr - L, ax = hx * 3.6, az = hz * 3.6, bx = rx * 1.6, bz = rz * 1.6
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz }
      const nl = Math.hypot(nx, ny, nz); if (nl > 1e-6) { r.wy = (F + B + L + Rr) / 4; r.nx = nx / nl; r.ny = ny / nl; r.nz = nz / nl } }
    // Yas : voiture des stands dans le tunnel de sortie (sous le virage 1) → hauteur du fond du tunnel, pas celle de la piste au-dessus
    if (r.mode === 'pit' && this.track.tunnel) { const h = this.track.tunnel.project(r.wx, r.wz, tunHit); if (h && h.l > -h.wl - 1 && h.l < h.wr + 1 && Math.abs(r.wy - h.y) > 0.3) { r.wy = h.y; r.nx = 0; r.ny = 1; r.nz = 0 } }
    if (Math.abs(g.d) < 60 && r.mode !== 'pit') r.idx = g.i
  }
  pitIdx(p: number) { const c = this.pitCum!; let lo = 0, hi = c.length - 1; while (lo < hi - 1) { const m = (lo + hi) >> 1; if (c[m] <= p) lo = m; else hi = m } return lo }
  /** après applyAnchors : recalcule les abscisses du chemin */
  rebindPit() {
    const P = this.pit; if (!P) return
    this.pitCum = P.cum
    this.pitLen = P.cum[P.n - 1]
    this.pitEntryS = P.s[P.iEntry] || P.s[0]
  }
  // ───────────── boucle
  update(dt: number) {
    let rest = Math.min(dt, 0.1)
    while (rest > 1e-6) { const h = Math.min(rest, 1 / 60); this.step(h); rest -= h }
  }
  /** avance rapide (garage, fin de séance) : pas fixes de 1/60 s */
  advance(sec: number) { const n = Math.round(sec * 60); for (let k = 0; k < n; k++) this.step(1 / 60) }
  step(dt: number) {
    this.t += dt
    if (this.vehicle) this.syncPlayer(this.vehicle, dt)
    this.ctrl.update(dt)
    if (this.kind === 'race') this.scenarioLogic()
    this.updateWakes(dt)
    if (this.hybridOn && this.vehicle) { (this.hybridBank ??= new HybridBank(this)).pick(this, this.near) }
    else if (this.near.size) this.near.clear()
    for (const r of this.cars) if (!r.player) this.stepAi(r, dt)
    if (this.hybridBank && this.hybridOn) this.hybridBank.step(this, dt)
    this.contacts()
    this.hybridBank?.nudge(this)
    for (const r of this.cars) { this.timing(r); if (!r.player && !this.drives(r)) this.pose(r) }
    this.classify()
  }
  syncPlayer(c: Vehicle, dt = 0) {
    const r = this.player
    r.fuel = c.fuel
    r.s = c.s; r.d = c.d; r.v = Math.max(0, c.forwardSpeed()); r.idx = c.trackIdx; r.wx = c.pos[0]; r.wy = c.pos[1]; r.wz = c.pos[2]
    // joueur dans la voie des stands (hors de la piste) : même abscisse de course que les IA dans la voie (cf. pitS)
    if (this.pit && this.pitCum) { const hw = c.d >= 0 ? this.track.wrR[c.trackIdx] : this.track.wlR[c.trackIdx]
      if (Math.abs(c.d) > hw + 1) { const q = this.pit.probe(c.pos[0], c.pos[2]); if (q.dist < 7 && q.p > 5 && q.p < this.pitLen - 5) r.s = this.pitS(q.p) } }
    const prevS = r.lastS
    r.dist += this.road(r.lastS, r.s); r.lastS = r.s
    // DRS du joueur : écart à la voiture devant mesuré au point de détection (course), libre en essais / qualif
    for (const det of this.drsDet) if (this.road(prevS, det) >= 0 && this.road(r.s, det) < 0) {
      let g = 1e9; for (const o of this.cars) { if (o === r || !this.onTrack(o)) continue; const d = this.road(r.s, o.s); if (d > 0 && d < g) g = d }
      r.drs = this.kind !== 'race' || this.ctrl.drsAllowed(r, g / Math.max(10, r.v)) }
    r.inPit = !!this.pit && this.pit.inLimitZone(c.pos[0], c.pos[2])
    if (dt > 0) this.playerRules(r, dt)
    r.dmg.fw = c.damage.frontWing; r.dmg.rw = c.damage.rearWing; r.dmg.floor = c.damage.floor
    r.tyre.c = PHYSICS_TO_RACE[c.setup.compound]
    r.tyre.temp = 1 + ((effTemp(c.wheels[0].tyre) + effTemp(c.wheels[1].tyre) +
      effTemp(c.wheels[2].tyre) + effTemp(c.wheels[3].tyre)) * .25 - W11.tyre.window[c.setup.compound][0]) / 40
    // usure réelle du joueur (modèle physique, pire roue) → âge équivalent du modèle 1D : stratégie, ingénieur et tour de chronométrage parlent la même langue
    { let wmax = 0; for (const w of c.wheels) wmax = Math.max(wmax, w.tyre.wear); r.tyre.age = wmax * (TYRE[r.tyre.c].cliff / 0.66) / Math.max(0.1, this.wearScale)
      let fs = 0; for (const w of c.wheels) fs = Math.max(fs, w.tyre.flatSpot); r.tyre.flat = fs }
    // essais / qualif : le joueur est « en tour lancé » (les IA lui cèdent le passage) quand il roule près du rythme de la trajectoire, hors voie des stands
    if (this.kind !== 'race') { this.hotK += (Math.min(1.3, r.v / Math.max(25, this.line.v[r.idx] * 1.04)) - this.hotK) * (1 - 0.975 ** (dt * 60)); this.playerOnHot = !r.inPit && r.v > 35 && this.hotK > 0.74 }
    else this.playerOnHot = false
    if (r.inPit) c.lead = null
  }
  /** Un seul instantané pour tous, avant de déplacer le premier rival.
   * Évite qu'un pilote plus loin dans la liste profite d'un tour de calcul. */
  private updateWakes(dt: number) {
    const emitters = this.emitters, wind = this.vehicle?.env?.wind ?? this.vehicle?.wind
    emitters.length = 0
    for (const r of this.cars) {
      const trail = this.trails[r.i]
      if (r.v < 8 || r.inPit || !this.onTrack(r) || r.mode === 'spun' || r.mode === 'grid') {
        trail.clear()
        this.flows[r.i].reset()
        continue
      }
      trail.record(r.s, r.d, this.L)
      const car = r.player ? this.vehicle : this.vehicleOf(r)
      this.flap[r.i] = car?.drsPos ?? (r.drs && this.inZone(r.s) ? 1 : 0)
      emitters.push(r)
    }
    for (const r of emitters) {
      const flow = this.flows[r.i], i = this.idxOf(r.s)
      const cross = wind ? wind[2] * this.track.tx[i] - wind[0] * this.track.tz[i] : 0
      flow.begin()
      for (const o of emitters) {
        const gap = this.road(r.s, o.s) - CL
        if (gap <= 0 || gap >= WAKE_RANGE) continue
        const offset = this.trails[o.i].at(gap) - r.d
        flow.add(gap, offset, r.v, o.v, cross, this.flap[o.i])
      }
      flow.finish(dt)
    }
    if (this.vehicle) this.vehicle.lead = this.wakeSource(this.player)
  }
  wakeSource(r: Racer) {
    const flow = this.flows[r.i]
    return flow.tow || flow.wash ? flow : null
  }
  onTrack(r: Racer) { return r.mode !== 'garage' && r.mode !== 'pit' && r.mode !== 'dnf' && r.mode !== 'redq' && !(r.player && r.inPit) }
  // ───────────── IA
  private paceK(r: Racer) {
    const T = r.prof.T, ty = TYRE[r.tyre.c], age = r.tyre.age * this.wearScale
    let dl = ty.delta + ty.deg * age * (1.05 - r.sk.tyre * 0.1) + Math.max(0, age - ty.cliff) ** 2 * 0.02 + (r.manage ? 0.35 : 0)
    dl += this.tyreTempLoss(r) + r.tyre.flat * 0.6 + r.dmg.fw * 2.5 + r.dmg.rw * 1.8 + r.dmg.floor * 1.5 + (r.tyre.punct ? 20 : 0)
    const wet = this.wetness()
    if (wet > 0.15) { const slick = r.tyre.c === 'S' || r.tyre.c === 'M' || r.tyre.c === 'H'; dl += slick ? wet * 28 : r.tyre.c === 'W' && wet < 0.6 ? (0.6 - wet) * 10 : 0; dl += wet * (1.1 - r.sk.wet) * 8 - (r.tyre.c === 'I' || r.tyre.c === 'W' ? ty.delta * Math.min(1, wet * 1.6) : 0) }
    if (this.kind === 'race') dl += r.fuel * 0.008 * this.L / 7004 // IA : même rythme en course qu'en qualif (plus de pénalité mode moteur / gestion de pneus, carburant ÷ 4) ; ancien réglage : // mode moteur course + gestion pneus (≈2 s vs Q, Spa 2020 : tours de course 1:47,5–1:49 vs pole 1:41,25), carburant (E : 0,035 s/kg)
    const difficulty = aiDifficultyTuning(this.difficulty)
    return r.kq * T / (T + Math.max(0,dl)) * Math.min(1, difficulty.pace / 1.03)
  }
  /** vraie physique (Vehicle) pour cette IA ce pas-ci */
  drives(r: Racer) {
    return this.hybridOn && this.near.has(r.i) && r.mode !== 'pit' && r.mode !== 'grid' && r.mode !== 'garage' && r.mode !== 'dnf' && r.mode !== 'spun' && r.mode !== 'redq'
  }
  private stepAi(r: Racer, dt: number) {
    const C = this.ctrl
    if (r.mode === 'garage') { this.garageLogic(r); return }
    if (r.mode === 'dnf' || r.mode === 'redq' || r.mode === 'grid') { r.v = 0; r.lat = 0; return }
    if (r.mode === 'pit') { this.stepPit(r, dt); return }
    // Pas de ravitaillement en course. Même règle que pour le joueur :
    // la voiture peut encore franchir la ligne sur son élan.
    const empty = this.kind === 'race' && r.fuel <= 0 && !r.finished
    if (empty && r.v < 1 && (r.mode === 'race' || r.mode === 'sc')) {
      this.retire(r, 'Panne d’essence')
      C.incident(r, r.s, 'stopped')
      return
    }
    const i = r.idx = this.idxOf(r.s), ln = this.line
    // qualif / essais : double jaune dans mon secteur = tour lancé abandonné (on lève, on refroidit les pneus, on relance au tour suivant)
    if (this.kind !== 'race' && r.mode === 'push' && C.yellowAt(r.s) === 'double') { r.mode = 'cool'; r.lapValid = false }
    // ─ appel radio météo (« box, box ») : la pluie arrive en plein tour → on rentre au prochain passage devant les stands,
    //   sans attendre la ligne ; seuil plus fin (réaction plus rapide) pour une IA plus forte ; slicks dans l'eau = arrêt même au dernier tour
    if (this.kind === 'race' && r.mode === 'race' && r.wantPit === null && !r.player && (r.tyre.c === 'S' || r.tyre.c === 'M' || r.tyre.c === 'H')) {
      const wet = this.wetness(), lv = aiDifficultyTuning(this.difficulty).level, left = this.laps - r.laps
      if ((wet > 0.42 - 0.12 * lv && left > 1) || (wet > 0.7 && left > 0)) r.wantPit = 'pluie'
    }
    // ─ décision de rentrer
    if (!empty && r.wantPit && r.mode !== 'formation' && this.pit && this.road(r.s, this.pitEntryS) > 0 && this.road(r.s, this.pitEntryS) < r.v * dt + 0.5 && C.pitOpenFor(r)) { this.enterPit(r); return }
    // ─ vitesse cible
    const phys = this.drives(r)
    const ability=aiDifficultyTuning(this.difficulty).racecraft
    const elapsed=C.goT<0 ? Infinity : this.t-C.goT
    const opening=this.kind==='race' && r.mode==='race' && r.laps===0 && elapsed<GRID_END && !C.sc.active && !C.vsc && !C.red
    const useD = r.drs && this.inZone(r.s)
    const P = useD ? r.prof.vD : r.prof.v
    const nx = Math.ceil(r.v / 60 / this.ds) + 1
    let vt = Math.min(P[i], P[(i + nx) % this.N]) * this.paceKCache(r)
    // plafond « physique » : personne ne roule au-delà de ce que le modèle physique de sa voiture sait tenir (même rythme pour les voitures 1D et physiques)
    const cap = useD ? r.prof.vPD : r.prof.vP
    vt = Math.min(vt, cap[i])
    // piste mouillée (voitures physiques) : vitesse de virage et freinage limités par l'adhérence RÉELLE du composé dans l'eau
    //   (même loi que Env.grip) ; marge de prudence d'autant plus grande que le pilote est peu à l'aise sous la pluie
    let rainProfile: Float64Array | undefined
    const film = this.wetness()
    if (film > 0.04 || r.tyre.c === 'I' || r.tyre.c === 'W') {
      const mu = wetGrip(r.tyre.c, film) * (0.93 + 0.05 * r.sk.wet)
      if (mu < 0.985) {
        rainProfile = this.wetCap(r.prof, mu, useD)
        vt = Math.min(vt, rainProfile[i])
      }
      // Avant le changement de gommes, même la ligne droite peut devenir
      // impraticable. Le train arrière large sature en premier. Garder une
      // réserve en virage et rester derrière un rival sur les mêmes pneus.
      const kind = r.tyre.c === 'I' ? 'inter' : r.tyre.c === 'W' ? 'wet' : 'slick'
      const lateral = ramp(Math.abs(ln.k[i]) * r.v * r.v, 2, 14)
      vt = Math.min(vt, drainageSpeed(kind, film, W11.tyreWidthR, .23 - .13 * lateral))
    }
    const modeK = r.mode === 'out' ? 0.86 : r.mode === 'cool' ? 0.78 : r.mode === 'in' ? 0.8 : 1
    vt *= modeK
    if (r.mode === 'spun') vt = 0
    if (r.err) vt *= r.err.kind === 'lock' ? 0.94 : r.err.kind === 'wide' ? 0.9 : r.err.kind === 'mech' ? 0.55 : 1
    // ─ voisins : devant (même voie), à côté, derrière
    let nearest=Infinity
    let ahead: Racer | null = null, gA = 1e9, behind: Racer | null = null, gB = 1e9
    for (const o of this.cars) {
      if (o === r || !this.onTrack(o)) continue
      const g = this.road(r.s, o.s)
      // « devant dans ma voie » : chevauchement latéral maintenant, ou sur la trajectoire que je vais reprendre
      if(opening)nearest=Math.min(nearest,Math.abs(g))
      const lane = Math.abs(o.d - r.d) < CW + 0.2 || (!opening && r.off === null && o.mode !== 'grid' && r.mode !== 'formation' && g > CL && Math.abs(o.d - ln.e[(i + Math.round(g / this.ds)) % this.N]) < CW + 0.1 && Math.abs(o.d - r.d) < 4.5)
      if (g > 0 && g < 160 && lane && g < gA) { gA = g; ahead = o }
      if (g < 0 && g > -120 && -g < gB) { gB = -g; behind = o }
    }
    // Marge de pilotage sur le profil en air libre. L'accélération reste
    // limitée par la puissance et la traînée, jamais ajoutée à la vitesse.
    const k = Math.abs(ln.k[i]), flow = this.flows[r.i]
    // Évaluer la courbe au point visé par le pilote. Attendre la corde
    // pour lever le pied en air perturbé laisse trop peu de piste en sortie.
    const bend = (i + Math.round((5 + .30 * r.v) / this.ds)) % this.N
    const turn = ramp(Math.max(k, Math.abs(ln.k[bend])) * r.v * r.v, 4, 27)
    // Rendre la marge avant un gros freinage. Une vitesse gagnée dans
    // l'aspiration augmente l'énergie à dissiper, même après le déboîtement.
    const preview = (i + Math.round(.85 * r.v / this.ds)) % this.N
    const braking = ramp(P[i] - P[preview], 1, 16)
    const draft = flow.tow * .25 * (1 - turn) * ramp(r.v, 40, 70) * (1 - braking) * (1 - ramp(film, .04, .25))
    // Le déficit d'appui pèse davantage quand il domine la charge statique.
    const pace = 1 + draft - (.045 + .06 * ramp(r.v, 38, 70)) * turn * flow.wash
    vt *= pace
    vt = C.speedCap(r, i, vt)
    if ((r as Racer).mode === 'grid') return // RaceControl completed formation at the exact box
    if (C.vsc && r.mode === 'race') C.vscOver(r, r.v, r.prof.v[i] * 0.62, dt)
    // ─ suivre (pas de place à côté) : on ne rentre pas dans la voiture devant
    if(ahead) {
      const limit=trafficLimit(r.v,ahead.v,gA,ability,Math.min(1,film),opening && elapsed<LAUNCH_SECONDS)
      vt=Math.min(vt,limit)
    }
    // ─ tactique (attaque, défense, bleus, trafic) toutes les ~0,2 s
    // qualif / essais : tour de sortie ou de refroidissement = on prépare le tour lancé → écart propre (≈ 3 s) à la voiture qui précède, pas de train de voitures
    if (this.kind !== 'race' && ahead && (r.mode === 'out' || r.mode === 'cool') && (ahead.mode === 'out' || ahead.mode === 'cool' || ahead.mode === 'push' || ahead.player) && gA < Math.max(45, r.v * 3.2)) vt = Math.min(vt, Math.max(6, ahead.v * 0.94))
    this.tk = 1
    // Do not mistake every stationary car on the grid for a passing opportunity.
    // A genuinely stalled car is an exception once there is room to change lanes.
    const stalled=ahead && ahead.v<3 && gA>12
    if(!opening || elapsed>2.5 && stalled || elapsed>8 && gA>24)
      this.tactics(r, ahead, gA, behind, gB, dt)
    else { r.attackT=0; r.defMoved=false; r.off=null }
    vt *= this.tk
    vt = Math.min(vt, cap[i] * pace, rainProfile?.[i] ?? Infinity)
    // ─ intégration longitudinale
    const ghost = this.drives(r)
    if (!ghost) {
      // Reduced model: share available lateral/longitudinal force, drag and
      // power budget. No instant speed change to catch a reference profile.
      const car = r.prof.car!, mass = car.m - 12 + r.fuel
      const pressure = .5 * W11.rho * r.v * r.v / mass
      const drag = pressure * car.CdA * (useD ? .84 : 1) * (1 - flow.tow)
      const grip = wetGrip(r.tyre.c,film) * (9.81 * W11.profileMuM + pressure * car.ClA * W11.profileMuA * (1 - .24 * flow.wash))
      const lateral = Math.min(1, r.v*r.v*k/grip)
      const available = W11.tyre.muX / .78 * grip * Math.sqrt(Math.max(0,1-lateral*lateral))
      // Roulement et frein moteur estimés en roue libre pour le modèle réduit.
      const drive = empty ? -(.16 + Math.min(1.35, r.v * .06))
        : Math.min(available * .56, r.prof.aMax * car.m / (mass * Math.max(8,r.v)))
      const brake = available * (r.err?.kind === 'lock' ? .65 : .93)
      r.v = Math.max(0, r.v + Math.max(-(brake+drag)*dt, Math.min((drive*(r.err?.kind === 'mech' ? .4 : 1)-drag)*dt, vt-r.v)))
    }
    // ─ latéral : la trajectoire de course est suivie exactement (anticipation) ; seul l'ÉCART à la trajectoire
    //   (attaque, défense, céder le passage, sortie large, tour de formation) est dynamique et limité en vitesse
    const eL = Math.min(this.track.wlR[i], this.track.wl[i] + .15) - 1.12, eR = Math.min(this.track.wrR[i], this.track.wr[i] + .15) - 1.12
    const e0 = ln.e[i]
    // écart voulu RELATIF à la trajectoire : une attaque / défense décale la voiture de la ligne, puis elle épouse la forme du
    // virage avec ce décalage (au lieu de rester sur un « d » figé qui la sortait de la ligne, voire au bord, dans les courbes)
    const rk = r as Racer & { _offP?: number | null; _offE?: number }
    if (r.off !== null && r.off !== rk._offP) rk._offE = e0
    rk._offP = r.off
    let dT = r.off === null ? e0 : (XP_SIM.ABSOFF ? r.off : e0 + (r.off - (rk._offE ?? e0)))
    // Keep room for the second half of a chicane. In traffic the passing
    // corridor, flags and start boxes take priority over driving style.
    const styleK=DRIVING[r.id]
    if(styleK && r.off===null && !opening && !r.err && !C.sc.active && !C.vsc &&
        (r.mode==='race'||r.mode==='push') && !r.wantPit && film<.35){
      const space=ramp(Math.min(gA,gB),8,26)*(1-ramp(film,.035,.35))*(1-ramp(r.v,37,62))
      dT+=styleK.apex*this.corners.bias[i]*space
    }
    if(opening && r.off===null) {
      // A driver who has cleared the pack can use the whole width again.
      // Commit once, otherwise a pursuing car can make the target oscillate.
      if(elapsed>=10 && nearest>32 && elapsed<(r.mergeAt??GRID_MERGE))r.mergeAt=elapsed
      // At Monza the spline is asymmetric. Fit two full lanes into the
      // available width instead of squeezing both against the left verge.
      if(ln.venue==='monza' && r.s<480){
        const centre=.5*(Math.min(5.55,eR)-eL)
        const half=.5*(Math.min(5.55,eR)+eL)
        dT=centre+launchLine(e0-centre,half,half,(r.boxD??r.d)-centre,r.column??1,elapsed,r.mergeAt)
      }else dT=launchLine(e0,eL,eR,r.boxD??r.d,r.column??1,elapsed,r.mergeAt)
    }
    if (r.mode === 'formation' || C.weave(r)) { if (k < 0.0025 && r.v > 12 && r.off === null) dT = e0 * 0.3 + Math.sin(this.t * 3.1 + r.weave) * 2.2 }
    if (r.err?.kind === 'wide') dT = r.side > 0 ? eR + 0.9 : -(eL + 0.9) // sortie large : deux roues sur le vibreur, jamais dans l'herbe
    if (r.mode === 'spun') dT = r.d
    if (!(r.err?.kind === 'wide') && r.mode !== 'spun') dT = Math.max(-eL, Math.min(eR, dT))
    // évitement : ne pas se rabattre sur une voiture qui est à côté
    // marge latérale 2,45 m (2,15 avant) et fenêtre longitudinale élargie par la vitesse relative (≥ 0,25 s de rapprochement) : plus de
    // « changement de trajectoire » sur une voiture à côté ; la voiture qui était déjà à côté garde sa ligne, l'autre cède
    const avM = Number(XP_SIM.AVM ?? 2.9)
    for (const o of this.cars) { if (o === r || !this.onTrack(o)) continue; const g = this.road(r.s, o.s); if (Math.abs(g) > CL + 0.8 + Math.max(0, (o.v - r.v) * (g > 0 ? -0.25 : 0.25), (r.v - o.v) * (g > 0 ? 0.25 : -0.25))) continue
      const sd = o.d - r.d; if (Math.abs(sd) < 3.4) { if (sd > 0 && dT > o.d - avM) dT = o.d - avM; if (sd <= 0 && dT < o.d + avM) dT = o.d + avM } }
    const devT = dT - e0, dev0 = r.d - (opening && elapsed<2.2 ? e0 : this.lastE.get(r.i) ?? e0)
    const combat = (r.attackT > 0 || r.defMoved) && !C.sc.active && !C.vsc && this.wetness() < .15
    const rate = (1.0 + 0.035 * r.v) * (combat ? 1 + .18 * r.sk.craft * aiDifficultyTuning(this.difficulty).level : 1)
    const dl = Math.max(-rate * dt, Math.min(rate * dt, (devT - dev0) * Math.min(1, dt * 2.5)))
    const nd = e0 + dev0 + dl
    // une voiture hors de la bande utilisable (retour de tête-à-queue, sortie des stands) y revient à vitesse latérale limitée au lieu d'être téléportée
    const inBand = r.d >= -(eL + 0.55) && r.d <= eR + 0.55
    const ndc = r.err?.kind === "wide" || r.mode === "spun" || !inBand ? nd : Math.max(-(eL + 0.1), Math.min(eR + 0.1, nd))
    if (ghost) {
      // Physical driver receives current and previewed speed limits and a smoothed lateral target.
      const NN = this.N
      const precision = ability * (styleK?.braking ?? r.sk.craft)
      const inPack=ahead && r.laps===0 && gA<22 && elapsed<24 && r.v-ahead.v>4
      const free = !inPack && gA > Math.max(18,r.v*.34) && r.mode === 'race' && film < .08 && r.tyre.flat < .2 && !r.err
      const pro = Math.max(0, Math.min(1, (this.difficulty-100)/10))
      // Shorten the preview for a committed driver in clear air. Keep the
      // extra braking distance for a wake, tyre wear and closing traffic.
      const commit = free && pro>0 && !opening && !r.manage && !r.wantPit && film<.04 &&
        !C.sc.active && !C.vsc && !C.yellowAt(r.s) && r.off===null
        ? pro * (styleK?.commitment ?? r.sk.craft) * (1-turn) * ramp(r.v,45,65) *
          (1-ramp(Math.abs(r.d-ln.e[i]),.35,1.3)) : 0
      const leadTime = free ? .205 - (.095 + .038 * pro + .026 * commit) * precision + .065 * this.wearOf(r)
        : .22 - (!inPack && film<.08 && r.mode==='race' ? .062*precision : 0)
      // Freinage dans le sillage. Moins de traînée, moins d'appui à l'avant.
      // Anticiper la décélération sans réduire la consigne en ligne droite.
      const wake = flow.wash
      // La Caixa closes while the front tyres are still braking. Reserve
      // up to five metres on initial application, taper before the apex.
      const shortExit=ln.venue==='barcelona' && r.s>3300 && r.s<3450
        ? .065*ramp(3450-r.s,0,30) : 0
      // Red Bull Ring T9 drops away on entry. Finish the initial braking
      // before turn-in so the front tyres can hold the downhill right and
      // the driver can accelerate through the exit instead of running wide.
      const downhill = ln.venue==='redbull'
        ? .18*ramp(r.s,3230,3300)*(1-ramp(r.s,3375,3410)) : 0
      const anticipation = (rainProfile ? Math.min(.25, film * .42) : 0)
        + shortExit + downhill
        + wake * Math.min(.20, Math.max(0, (r.v - 25) * .004))
        + braking * ramp(r.v, 35, 75) * (.5 * flow.tow + Math.min(.15, Math.max(0, r.v - P[i]) / 36))
      // Resolve the braking point continuously between profile samples.
      // Shorten only the preview on an established, clear lane. Preserve
      // current speed, following and yellow-flag caps and emergency braking.
      const reserve=combat && !opening && free && !rainProfile && film<.04 && !r.manage && !r.wantPit &&
        r.off!==null && !C.yellowAt(r.s) && !C.red && r.tyre.punct===0 && Math.abs(r.d-dT)<.8
        ? brakeReserve(ln,this.brakeTargets[this.corners.next[i]],r,precision,this.wearOf(r),wake) : 0
      const previewM=r.v*(leadTime+anticipation)+3-(free?1.8*precision:0)
      const offset=(r.s/this.ds-i)+Math.max(1,previewM-reserve)/this.ds
      const steps=Math.floor(offset), blend=offset-steps
      const iL=(i+steps+NN)%NN, iNext=(iL+1)%NN
      const bL=P[iL]+(P[iNext]-P[iL])*blend
      // Apply the preview to the free-track speed, never to an already
      // reduced following speed. Otherwise every car compounds the lift.
      const vH=vt
      const vL=Math.min(vH,bL*this.paceKCache(r)*modeK * (bL < r.v ? Math.min(1,pace) : pace),rainProfile?.[iL]??Infinity)
      { const c = this.cmd.get(r.i); if (c) { c.vt = vH; c.vtLook = vL; c.dT = dT; c.cap = undefined } else this.cmd.set(r.i, { vt: vH, vtLook: vL, dT }) } // objet réutilisé (phase 17 : pas d'allocation par voiture et par pas)
    }
    else { r.lat = (ndc - r.d) / dt * 0.3 + r.lat * 0.7; r.d = ndc }
    ;(r as Racer & { _dr?: number })._dr = dl / dt
    // ─ avance (la physique hybride écrit s / d / v ensuite)
    const ds = r.v * dt
    if (!ghost) { r.s = this.wrapS(r.s + ds); r.dist += ds }
    this.lastE.set(r.i, ln.e[this.idxOf(r.s)])
    r.steer = Math.max(-1, Math.min(1, ln.k[i] * 9 + r.lat * 0.05)); r.steerRad = undefined; r.spin += r.v * dt / 0.33
    // ─ pneus : chauffe (tour de sortie ≈ 1 tour pour atteindre la fenêtre), usure, carburant
    // même modèle que la physique (tyre.ts) en version 1 nœud : 1 = bas de la fenêtre du composé, 40 °C par unité.
    // Chauffe ∝ distance vers un équilibre qui dépend du rythme (attaque > course > voiture de sécurité/formation > stands),
    // refroidissement lent (inertie carcasse ≈ 80 s) : un pneu chaud ne redevient pas froid d'un coup.
    const style = this.wearStyle(r, ahead, gA, gB, k)
    if (!ghost) {
      // Reduced model when no Vehicle is assigned. Keep the same thermal
      // scale on promotion, including overheating above the working window.
      const ty = TYRE[r.tyre.c], slow = r.mode === 'formation' || r.mode === 'sc'
      const kind = r.tyre.c === 'W' ? 'wet' : r.tyre.c === 'I' ? 'inter' : 'slick'
      const block = dryBlocks(kind, film)
      const eq = r.v < 22 ? .45 : slow ? 1 : (r.mode === 'cool' || r.manage ? 1.12 : r.mode === 'push' ? 1.38 : 1.25)
        + block * Math.min(1,r.v/55) * 1.8 - (kind === 'slick' ? Math.min(1,film)*.9 : 0)
      const rate = eq > r.tyre.temp ? ds * ty.warm * (.5+r.v/80) / this.L * 1.4 * (slow ? 1.6 : 1) : .0125*dt
      r.tyre.temp += (eq-r.tyre.temp) * (1-Math.exp(-rate))
      r.tyre.age += ds / this.L * style * (1 + block * (1+Math.max(0,r.tyre.temp-1.6)*2))
    }
    if (this.kind === 'race' && !ghost) r.fuel = Math.max(0, r.fuel - ds / this.L * 2.45 * this.L / 7004)
    // ─ erreurs, pannes
    this.errors(r, i, ds, ahead, gA, behind, gB, dt)
    // ─ limites de piste : 4 roues au-delà de la ligne blanche (bord asphalte + 1 m)
    const edge = r.d < 0 ? Math.max(this.track.wl[i], this.track.wlR[i]) : Math.max(this.track.wr[i], this.track.wrR[i])
    if (Math.abs(r.d) > edge + 1.0) { if (r.lapValid) { r.lapValid = false; C.trackLimits(r) } }
    // ─ zones DRS : détection (course : < 1 s de la voiture devant, dès le 3e tour)
    for (let z = 0; z < this.drsDet.length; z++) { const det = this.drsDet[z]; if (this.road(r.s - ds, det) > 0 && this.road(r.s, det) <= 0) r.drs = C.drsAllowed(r, ahead && gA < 200 ? gA / Math.max(10, r.v) : 9) }
    if (!this.inZone(r.s)) r.drs = r.drs && this.road(r.s, this.nextZoneStart(r.s)) < 150
    if (r.mode === 'push' || r.mode === 'out' || r.mode === 'cool') r.drs = this.kind !== 'race' && r.mode === 'push' && C.drsGlobal()
    // ─ séance : relais (sortie / rapide / retour)
    this.runLogic(r)
  }
  /** Usure « au style » (tours d'usure équivalents par tour roulé) : attaque et défense poussent les pneus, l'air sale en
   *  courbe les fait surchauffer, la gestion (lift & coast) les épargne, SC / VSC / tours lents presque rien.
   *  Le pilote gère aussi seul : pneus au-delà de 70 % de la falaise, relais encore long et personne à moins de ~1,4 s → gestion. */
  private wearStyle(r: Racer, ahead: Racer | null, gA: number, gB: number, k: number) {
    let f = 1.04 - r.sk.tyre * 0.08
    if (r.mode === 'cool' || r.mode === 'in' || r.mode === 'out' || r.mode === 'formation') f *= 0.55
    else if (r.mode === 'sc' || this.ctrl.sc.active || this.ctrl.vsc) f *= 0.3
    else {
      if (r.attackT > 0 || r.mode === 'push') f *= 1.22
      if (r.defMoved) f *= 1.1
      if (ahead && gA < 32 && k > 0.002) f *= 1.18
      if (r.err?.kind === 'lock' || r.err?.kind === 'wide') f *= 1.6
    }
    // gestion décidée ici (pas d'allocation) : course, en piste, pas de bataille
    if (this.kind === 'race' && this.ctrl.phase === 'racing' && r.mode === 'race') {
      const ty = TYRE[r.tyre.c], age = r.tyre.age * this.wearScale, nextPit = r.plan.length ? r.plan[0].lap : this.laps
      const stintLeft = Math.max(0, nextPit - r.laps) * this.wearScale
      const free = gA > Math.max(40, r.v * 1.4) && gB > Math.max(35, r.v * 1.2) && r.attackT <= 0
      r.manage = free && age > ty.cliff * 0.7 && age + stintLeft > ty.cliff * 0.95
    } else r.manage = false
    if (r.manage) f *= 0.78
    return f
  }
  lastE = new Map<number, number>()
  private kCache = new Map<number, { t: number; k: number }>()
  /** usure de la bande de roulement (0 neuf → 1 fini) d'une voiture du modèle 1D, sur la même échelle que le modèle physique :
   *  la falaise de la gomme (TYRE.cliff) tombe à ≈ 66 % d'usure, là où wearGrip() plonge */
  /** perte de temps (s/tour) due à la température : courbe d'adhérence du modèle physique (tempFactor) ; ≈ 0,35 % du tour par % d'adhérence */
  tyreTempLoss(r: Racer) { const comp = COMP[r.tyre.c] ?? 'C3', T = W11.tyre.window[comp][0] + (r.tyre.temp - 1) * 40; return (1 - tempFactor(T, comp)) * r.prof.T * 0.35 }
  wearOf(r: Racer) { return Math.min(1.1, r.tyre.age * this.wearScale / (TYRE[r.tyre.c].cliff / 0.66)) }
  private paceKCache(r: Racer) { const c = this.kCache.get(r.i); if (c && this.t - c.t < 0.5) return c.k; const k = this.paceK(r); this.kCache.set(r.i, { t: this.t, k }); return k }
  inZone(s: number) { return this.zones.some(([a, b]) => s >= a && s <= b) }
  nextZoneStart(s: number) { let best = this.zones[0][0], bg = 1e9; for (const [a] of this.zones) { const g = this.road(s, a); if (g > 0 && g < bg) { bg = g; best = a } } return best }
  /** attaque (côté intérieur du prochain virage ou opposé à la voiture devant), défense (un seul changement de
   *  direction, jamais au freinage), drapeaux bleus et trafic de qualif (on s'écarte), retour sur la trajectoire */
  private tactics(r: Racer, ahead: Racer | null, gA: number, behind: Racer | null, gB: number, dt: number) {
    const C = this.ctrl, ln = this.line, i = r.idx
    const difficulty = aiDifficultyTuning(this.difficulty)
    r.attackT = Math.max(0, r.attackT - dt); r.yieldT = Math.max(0, r.yieldT - dt); r.sepT = Math.max(0, r.sepT - dt)
    const edgeL = this.track.wlR[i] - 0.9, edgeR = this.track.wrR[i] - 0.9
    // céder le passage (bleu en course, trafic en qualif) : on se range du côté opposé à la trajectoire et on lève le pied
    // trafic de qualif / essais : on repère la voiture en tour lancé (ou le joueur) qui arrive derrière, jusqu'à ~400 m, pour se ranger à temps
    if (this.kind !== 'race' && r.mode !== 'push') {
      let hot: Racer | null = null, gH = 1e9
      for (const o of this.cars) {
        if (o === r || !this.onTrack(o) || !(o.mode === 'push' || (o.player && this.playerOnHot))) continue
        const g = -this.road(r.s, o.s)
        if (g > 0 && g < 420 && g < gH) { gH = g; hot = o }
      }
      if (hot && hot !== behind) { behind = hot; gB = gH }
    }
    const mustYield = behind && gB < Math.max(35, Math.min(420, (behind.v - r.v) * 6)) && (C.isBlue(r, behind) || (this.kind !== 'race' && behind.mode === 'push' && r.mode !== 'push') || (this.kind !== 'race' && behind.player && this.playerOnHot && r.mode !== 'push'))
    if (mustYield) {
      // une fois sur ~25 (pilote distrait), l'IA ne voit pas la voiture arriver → gêne (enquête)
      const rk = r as Racer & { _yr?: number }, key = behind!.i * 1e6 + Math.floor(behind!.dist / this.L)
      if (rk._yr !== key) { rk._yr = key; if (this.rng.next() < 0.008 * (1.15 - r.sk.cons) / 0.25) { r.yieldT = 4; if (behind!.mode === 'push' || behind!.player) C.impeding(r, behind!) } }
      if (r.yieldT === 0) { const side = ln.e[i] > 0 ? -1 : 1; r.off = side < 0 ? -edgeL + 0.3 : edgeR - 0.3; if (gB < 160) { this.tk = 0.82 } }
      return
    }
    // voiture physique à l'approche d'un gros freinage : l'attaquant qui n'est pas encore à hauteur renonce et reprend la
    // trajectoire (avant, il gardait le décalage de l'attaque — souvent l'extérieur, à 9 m de la ligne — jusque dans l'épingle :
    // sous-virage, sortie de piste, voiture de devant percutée, file arrêtée à La Source) ; le défenseur reprend aussi sa ligne
    const physT = this.drives(r) && !XP_SIM.TACOLD
    // Dans un enchaînement, la vitesse à la sortie peut masquer le freinage
    // intermédiaire. Ne pas plonger à distance en pleine charge latérale.
    const approach = Math.max(60, r.v * 1.6) / this.ds
    const brakeAhead = physT && Math.min(r.prof.v[(i + Math.round(approach)) % this.N],
      r.prof.v[(i + Math.round(approach * .5)) % this.N]) < r.v - 8
    const distant = ahead && gA > CL + 4 + 1.4 * Math.max(0, r.v - ahead.v)
    const holdLine = physT && distant && Math.abs(ln.k[i]) * r.v * r.v > 12 && !C.isBlue(ahead, r)
    if (brakeAhead && r.attackT > 0 && gA > CL * 0.9) r.attackT = 0
    if (brakeAhead && r.defMoved) r.defMoved = false
    if (holdLine) r.attackT = 0
    if (ahead && !holdLine && gA < 1.2 * Math.max(20, r.v) && C.mayOvertake(r, ahead) && !(brakeAhead && gA > CL * 0.9)) {
      const qi = (i + Math.round(gA / this.ds)) % this.N
      const laneD = passingLane(ahead.d, ln.e[i], ln.e[qi], gA, CL)
      const gain = brakeAhead ? 0 : this.flows[r.i].tow * ramp(r.v, 45, 70) * .15
      const pot = Math.min(r.prof.v[qi] * this.paceKCache(r), r.prof.vP[qi]) * ((r.drs ? 1.03 : 1) + gain)
      const commitment = DRIVING[r.id]?.commitment ?? r.sk.craft
      const threshold = ahead.v + difficulty.overtakeMargin + .45 * (1 - commitment)
      // Only influence the preparation of a move, never a side-by-side car,
      // an avoidance manoeuvre, a blue flag or an approaching braking zone.
      const straight = this.intelligence.duels[r.i] && r.v >= 42 && Math.abs(ln.k[i]) * r.v * r.v < 5 &&
        r.prof.v[(i + Math.round(1.1 * r.v / this.ds)) % this.N] >= r.v - 4 &&
        r.prof.v[(i + Math.round(2.2 * r.v / this.ds)) % this.N] >= r.v - 4
      const intent = straight && !brakeAhead && gA > CL + 2 && !r.attackT && !ahead.err && !C.isBlue(ahead, r)
        ? this.intelligence.intent(this, r, ahead) : 0
      // Do not defer a rapidly closing pass or pull out behind a faster rival.
      const stayInTow = intent < 0 && gA > Math.max(17, r.v * (1.2 + .75 * intent))
        && r.v - ahead.v < 2
      const discount = intent > 0 && r.v >= ahead.v ? intent * (.12 + .22 * commitment) : 0
      const prepare = !stayInTow && pot > Math.max(ahead.v, threshold - discount)
      if (intent && !prepare && pot > threshold) this.intelligence.applied(r)
      if (prepare || C.isBlue(ahead, r) || ahead.mode === 'out' || ahead.mode === 'cool' || ahead.mode === 'in' || ahead.err) {
        let room=true
        if (r.attackT === 0) {
          // La courbe suivante peut commencer de l'autre côté de l'axe,
          // notamment si sa sortie prépare le deuxième volet d'un S.
          const turn=this.corners.turns[this.corners.next[i]]
          const distance=turn?(turn.apex-i+this.N)%this.N*this.ds:Infinity
          let side=distance<300?turn.direction:(laneD>0?-1:1)
          if (Math.abs(ahead.d - (side < 0 ? -edgeL : edgeR)) < 2.4) side = -side
          if (ahead.off !== null && (C.isBlue(ahead, r) || ahead.mode !== 'push')) side = ahead.off > ahead.d - 0.01 && ahead.off > 0 ? -1 : 1
          // A move needs a car width at the apex AND space along the
          // approach. A rapidly closing third car owns its existing lane.
          const space=(sign:number)=>{
            const target=laneD+sign*2.65
            if(target < -edgeL+.35 || target > edgeR-.35)return false
            // Reserve a legal lane on the approach and through the apex
            // if it falls in the manoeuvre. A paved escape road is not room.
            const reach=Math.max(15,r.v*(.7+.3*difficulty.racecraft))
            for(let step=1;step<=3;step++){
              const s=step===3 && distance<reach?distance:reach*step/3
              const j=(i+Math.round(s/this.ds))%this.N
              const shifted=target+ln.e[j]-ln.e[i]
              const left=Math.min(this.track.wlR[j],this.track.wl[j]+.15)
              const right=Math.min(this.track.wrR[j],this.track.wr[j]+.15)
              if(shifted<1.17-left || shifted>right-1.17)return false
            }
            for(const other of this.cars) {
              if(other===r || other===ahead || !this.onTrack(other))continue
              const gap=this.road(r.s,other.s), predicted=gap+.7*(other.v-r.v)
              if(Math.max(gap,predicted)<-7 || Math.min(gap,predicted)>gA+7)continue
              if(Math.abs(other.d-target)<2.28 || Math.abs(gap)<6.5 && (other.d-r.d)*(other.d-target)<0)return false
            }
            return true
          }
          if(!space(side)) {
            room=space(-side)
            side=-side
          }
          if(room)r.side = side
        }
        if(room) {
          if (intent && pot <= threshold) this.intelligence.applied(r)
          r.attackT = difficulty.attackDuration * (.9 + .2 * commitment)
          r.off = Math.max(-edgeL, Math.min(edgeR, laneD + r.side * 2.65))
          return
        }
        // A blocked attack must still allow the normal return to the line.
      }
    }
    // défense : la voiture derrière attaque d'un côté → on couvre l'intérieur une seule fois, hors freinage
    if (!behind || gB > 60) {r.defMoved = false; r.defended=false}
    if (behind && this.kind==='race' && gB<30 && !r.defended && !r.attackT && !brakeAhead &&
        !r.err && !r.wantPit && !C.yellowAt(r.s) && C.mayOvertake(behind,r)) {
      const turn=this.corners.turns[this.corners.next[i]]
      const distance=turn?(turn.apex-i+this.N)%this.N*this.ds:Infinity
      // A manual player has no AI attack timer. Require actual closing
      // speed and a declared lane, never react to the player's controls.
      const playerMove=behind.player && behind.v>r.v+1 && Math.abs(behind.d-r.d)>.65 && distance<300
      const braking=r.prof.v[(i+Math.round(60/this.ds))%this.N]<r.v-6
      if ((behind.attackT>0 || playerMove) && !braking && gB>CL+2+Math.max(0,behind.v-r.v)*.7 &&
          Math.abs(ln.k[i])*r.v*r.v<6 && this.rng.next()<1-Math.pow(1-r.sk.craft*.04,60*dt)) {
        const side=playerMove?turn.direction:behind.side
        const target=Math.max(-edgeL,Math.min(edgeR,r.d+side*1.6))
        const j=(i+Math.round(.7*r.v/this.ds))%this.N, d=target+ln.e[j]-ln.e[i]
        const clear=d>1.2-Math.min(this.track.wl[j],this.track.wlR[j]) &&
          d<Math.min(this.track.wr[j],this.track.wrR[j])-1.2 &&
          !this.cars.some(o=>o!==r && this.onTrack(o) && Math.abs(this.road(r.s,o.s))<CL+2 && Math.abs(o.d-target)<2.5)
        if(clear && Math.abs(target-r.d)>.4){r.off=target;r.defMoved=true;r.defended=true}
      }
    }
    // ordre d'équipe : en fin de course, l'équipier le plus lent laisse passer une fois
    if (behind && this.kind === 'race' && behind.team === r.team && gB < Math.max(18, behind.v * 0.7) && r.laps > this.laps * 0.65 && behind.sk.craft > r.sk.craft + 0.015 && !(r as Racer & { _ord?: boolean })._ord) {
      ;(r as Racer & { _ord?: boolean })._ord = true
      const side = ln.e[i] > 0 ? -1 : 1
      r.off = side < 0 ? -edgeL + 0.4 : edgeR - 0.4
      this.ctrl.msg(`${r.code} laisse passer ${behind.code} (ordre d'équipe)`, 'team')
      return
    }
    // retour progressif sur la trajectoire (sans couper la route d'une voiture à côté)
    if (r.off !== null && r.attackT === 0 && !r.defMoved && r.sepT <= 0) {
      const side = this.cars.find(o => o !== r && this.onTrack(o) && Math.abs(this.road(r.s, o.s)) < CL + 1 && Math.abs(o.d - r.d) < 3.2)
      if (!side) { const e = XP_SIM.ABSOFF ? ln.e[i] : ((r as Racer & { _offE?: number })._offE ?? ln.e[i]); r.off += (e - r.off) * Math.min(1, dt * (XP_SIM.ABSOFF ? 0.8 : 1.4)); if (Math.abs(r.off - e) < 0.15) r.off = null; (r as Racer & { _offP?: number | null })._offP = r.off }
    }
  }
  /** erreurs RARES, aux freinages et gros virages, selon le pilote et la situation (E, voir docs/RESEARCH_RACE_2020.md) */
  private errors(r: Racer, i: number, ds: number, ahead: Racer | null, gA: number, behind: Racer | null, gB: number, dt: number) {
    if (r.err) { r.err.t -= dt; if (r.err.t <= 0) { if (r.err.kind === 'spin') { r.mode = 'spun'; r.stopT = 4 + this.rng.next() * 8 } r.err = null } }
    if (r.mode === 'spun') { r.v = Math.max(0, r.v - 12 * dt); r.spin += dt * (r.v > 3 ? 6 : 0); r.stopT -= dt
      // repart quand la voie est libre (≥ 3 s devant la prochaine voiture)
      if (r.stopT <= 0) { const clear = r.stopT < -15 || !this.cars.some(o => o !== r && this.onTrack(o) && o.v > 8 && this.road(o.s, r.s) > 0 && this.road(o.s, r.s) < Math.max(60, o.v * 3)); if (clear) { r.mode = this.kind === 'race' ? 'race' : 'in'; r.spin = 0; this.ctrl.clearIncident(r) } }
      return }
    if (r.mode === 'formation' || r.mode === 'grid') return
    // panne mécanique (par tour, indépendante du lieu)
    if (this.kind === 'race' && this.rng.next() < (RELIAB[r.team] ?? 0.0005) * ds / this.L) {
      if (this.rng.next() < 0.55) { r.err = { kind: 'mech', t: 1e9 }; r.wantPit = 'panne'; this.ctrl.msg(`${r.code} : problème mécanique, rentre au ralenti`, 'info') }
      else { this.retire(r, 'Panne moteur'); this.ctrl.incident(r, r.s, 'stopped') }
      return
    }
    const w = this.crit[i] * ds / this.ds / this.critSum
    if (w <= 0) return
    const f = (1 - r.sk.cons) / 0.1, wet = this.wetness()
    let M = 1
    if (wet > 0.25) M *= 1 + wet * 4 * (1.6 - r.sk.wet)
    if (r.tyre.temp < 0.75) M *= 2.5
    if (r.tyre.age * this.wearScale > TYRE[r.tyre.c].cliff) M *= 2
    if ((ahead && gA < r.v * 0.6) || (behind && gB < r.v * 0.5)) M *= 1.8
    if (r.dmg.fw > 0.3) M *= 1.5
    M *= this.scn.errorMult
    const late = r.attackT > 0 ? 2.5 : 1, push = r.mode === 'push' ? 1.4 : 1
    if (r.mode === 'sc' || this.ctrl.sc.active || this.ctrl.vsc) M *= 0.15
    const diffM = aiDifficultyTuning(this.difficulty).mistakeMultiplier
    const p = (x: number) => this.rng.next() < x * w * M * f * diffM
    const phys = this.drives(r) // voiture physique : ses vrais accidents viennent de la physique (driver.ts), pas de tirages au sort
    if (!phys && p(0.0003 * (wet > 0.3 ? 2 : 1))) { this.crash(r); return }
    if (!phys && p(0.0007)) { r.err = { kind: 'spin', t: 0.8 }; r.v *= 0.7; this.ctrl.incident(r, r.s, 'spin'); r.tyre.flat = Math.min(1, r.tyre.flat + 0.5); return }
    if (p(0.010 * late * push)) { r.err = { kind: 'lock', t: 0.9 }; r.tyre.flat = Math.min(1, r.tyre.flat + 0.08); if (r.tyre.flat > 0.6) r.wantPit = r.wantPit ?? 'plat'; return }
    if (!phys && p(0.010 * late * push)) { r.err = { kind: 'wide', t: 1.6 }; r.side = Math.sign(this.line.e[(i + Math.round(80 / this.ds)) % this.N]) || 1; return }
  }
  /** voiture physique (hybride) : tête-à-queue, immobilisée ou détruite → retour au modèle 1D avec incident (drapeaux jaunes, SC / VSC / rouge selon la gravité) */
  private stranded = new WeakMap<Racer, { start: number; dist: number; attempts: number }>()
  physIncident(r: Racer, kind: 'spin' | 'stuck' | 'wreck', yaw: number) {
    if (r.mode === 'dnf' || r.mode === 'spun' || r.out) return
    r.err = null; r.off = null; r.attackT = 0; r.spin = yaw
    if (kind === 'wreck') { this.retire(r, 'Accident'); this.ctrl.incident(r, r.s, 'crash'); return }
    const edge = r.d < 0 ? this.track.wl[r.idx] : this.track.wr[r.idx]
    if (kind === 'stuck' && this.kind === 'race' && Math.abs(r.d) > edge + 1) {
      let recovery = this.stranded.get(r)
      if (!recovery || this.t - recovery.start > 90 || Math.abs(r.dist - recovery.dist) > 12) {
        recovery = { start: this.t, dist: r.dist, attempts: 0 }
        this.stranded.set(r, recovery)
      }
      if (++recovery.attempts >= 3 && this.t - recovery.start >= 25) {
        this.ctrl.clearIncident(r)
        this.retire(r, 'Voiture immobilisée')
        this.ctrl.incident(r, r.s, 'stopped')
        return
      }
    } else this.stranded.delete(r)
    r.mode = 'spun'; r.stopT = kind === 'stuck' ? 5 + this.rng.next() * 6 : 2 + this.rng.next() * 4
    this.ctrl.incident(r, r.s, 'spin')
  }
  /** essais / qualif : à la sortie des stands on laisse passer une voiture en tour lancé (ou le joueur) ; au plus 20 s d'attente */
  private exitBusy(r: Racer, dt: number) {
    const k = r as Racer & { _xh?: number }, P = this.pit
    if (this.kind === 'race' || !P || !this.pitCum || r.pitP < this.pitCum[P.iExit] - 40) { k._xh = 0; return false }
    if ((k._xh ?? 0) > 20) return false
    const ex = this.wrapS(P.s[P.n - 1])
    for (const o of this.cars) {
      if (o === r || !this.onTrack(o) || !(o.mode === 'push' || (o.player && this.playerOnHot))) continue
      const g = this.road(o.s, ex)
      if (g > -20 && g < Math.max(110, o.v * 6.5)) { k._xh = (k._xh ?? 0) + dt; return true }
    }
    return false
  }
  /** temps perdu à un arrêt (s) : voie des stands à 80 km/h moins le même tronçon au rythme de course, plus service et freinage / relance */
  private pitLoss() {
    const vAvg = this.L / Math.max(60, this.profs.get('mercedes')?.T ?? 100)
    const transit = this.pitLen > 0 ? Math.max(6, this.pitLen / PIT_LIMIT - this.pitLen / Math.max(30, vAvg)) : 11
    return transit + 2.6 + 4.2
  }
  /** coût (s) de n tours sur la gomme c en partant de l'âge a0 (tours d'usure équivalents) : même loi que paceK + prime de risque (0,5 s par tour au-delà de 85 % de la falaise : on ne planifie pas un relais au bord de la falaise) */
  private stintCost(c: Comp, a0: number, n: number, sk: number) {
    const ty = TYRE[c], ws = this.wearScale
    let s = 0
    for (let k = 0; k < n; k++) { const a = a0 + k * ws; s += ty.delta + ty.deg * a * (1.05 - sk * 0.1) + Math.max(0, a - ty.cliff) ** 2 * 0.02 + 0.5 * Math.max(0, a - 0.85 * ty.cliff) }
    return s
  }
  /** stratégie d'arrêt (sec) : relais optimal sur l'horizon restant : arrêt à la fin de ce tour, plus tard ou jamais (règle des 2 gommes comprise).
   *  k = part du temps d'arrêt réellement perdue si on rentre maintenant (safety car 0,45, VSC 0,62, course 1) */
  private stratDecide(r: Racer, k: number, gain = 0): { pit: boolean; c: Comp } | null {
    const left = this.laps - r.laps
    if (left < 3 || r.tyre.c === 'I' || r.tyre.c === 'W') return null
    const ws = this.wearScale, sk = r.sk.tyre, cur = r.tyre.c
    // âge perçu : un biais propre à chaque voiture étale les arrêts (les équipes ne rentrent pas toutes au même tour)
    const a0 = (r.tyre.age + ((r as Racer & { _sb?: number })._sb ?? 0)) * ws
    const loss = this.pitLoss()
    const used = new Set<Comp>(r.tyre.used.filter(u => u !== 'I' && u !== 'W'))
    const noStop = used.size >= 2 ? this.stintCost(cur, a0, left, sk) : Infinity
    let nowBest = Infinity, nowC: Comp = 'M', laterBest = Infinity
    for (const c of ['S', 'M', 'H'] as Comp[]) {
      if (!this.shortRace && used.size === 1 && used.has(c)) continue
      const now = this.stintCost(cur, a0, 1, sk) + loss * k + this.stintCost(c, 0, left - 1, sk)
      if (now < nowBest) { nowBest = now; nowC = c }
      for (let m = 2; m <= left - 2; m++) { const later = this.stintCost(cur, a0, m, sk) + loss + this.stintCost(c, 0, left - m, sk); if (later < laterBest) laterBest = later }
    }
    const margin = aiDifficultyTuning(this.difficulty).strategyMargin
    const allowance = k === 1 ? this.intelligence.pitAllowance(this, r) : 0
    const pit = nowBest + margin + gain < noStop && nowBest + gain <= laterBest + allowance
    if (pit && nowBest + gain > laterBest) this.intelligence.stats.earlier++
    return { pit, c: nowC }
  }
  crash(r: Racer) {
    const heavy = this.rng.next() < 0.7
    r.v = 0; r.d = Math.sign(r.d || 1) * ((r.d < 0 ? this.track.WL[r.idx] : this.track.WR[r.idx]) - 0.6)
    if (heavy) { this.retire(r, 'Accident'); this.ctrl.incident(r, r.s, 'crash') }
    else { r.dmg.fw = 1; r.wantPit = 'aileron'; r.mode = 'spun'; r.stopT = 6; this.ctrl.incident(r, r.s, 'spin') }
  }
  retire(r: Racer, why: string) { r.out = why; r.mode = 'dnf'; r.v = 0; this.ctrl.msg(`${r.code} abandonne : ${why.toLowerCase()}`, 'info') }
  // ───────────── stands
  boxOf(team: string) {
    if (!this.pit || !this.pitCum) return 0
    return pitBoxP(this.pit, team)
  }
  enterPit(r: Racer) { r.prevMode = r.mode === 'in' || this.kind !== 'race' ? 'garage' : r.mode; r.mode = 'pit'; r.pitP = 0; r.pitT = 0; r.boxP = this.boxOf(r.team); r.off = null; r.attackT = 0; r.pitLat = 0
    this.ctrl.pitEvent(r, 'in') }
  /** départ du garage (essais/qualif) : la voiture apparaît à son box, en voie de travail, et rejoint la voie rapide */
  leaveGarage(r: Racer) { (r as Racer & { _gout?: number })._gout = this.kind !== 'race' ? 1 : 0; r.mode = 'pit'; r.prevMode = 'out'; r.pitP = this.boxOf(r.team); r.boxP = -1; r.pitT = -1; r.v = 0; r.pitLat = 2.7; r.tyre.temp = 0.72; r.tyre.age = 0; r.tyre.flat = 0; r.lapValid = false
    if (!r.tyre.used.includes(r.tyre.c)) r.tyre.used.push(r.tyre.c) }
  private stepPit(r: Racer, dt: number) {
    // essais / qualifs : entrée au garage après l'arrêt à la case, sortie du garage en roulant (virage de 3,5 m de rayon, nez devant)
    const G = r as Racer & { _gin?: number; _gout?: number }
    if (G._gin && G._gin > 0) { G._gin += dt / 3.2; r.v = 1.8; if (G._gin >= 1) { G._gin = 0; r.mode = 'garage'; r.pitLat = 0; return } this.posePit(r); return }
    if (G._gout && G._gout > 0) { G._gout -= dt / 3.4; r.v = 2.5; if (G._gout <= 0) { G._gout = 0; r.v = 2 } else { this.posePit(r); return } }
    const P = this.pit!, c = this.pitCum!, inLim = r.pitP >= c[P.iIn] - 2 && r.pitP <= c[P.iOut]
    let vt = inLim ? PIT_LIMIT - 0.3 : Math.min(55, r.prof.v[this.idxOf(P.s[this.pitIdx(r.pitP)])] * 0.8)
    if (r.pitP < c[P.iIn]) vt = Math.min(vt, Math.sqrt(PIT_LIMIT ** 2 + 2 * 14 * Math.max(0, c[P.iIn] - 4 - r.pitP)))
    // voie de travail seulement pour s'arrêter au box ; drive-through et file = voie rapide
    // on suit la voie rapide et on ne bifurque vers sa case qu'au dernier moment, après les voitures déjà arrêtées à leur case (pas de file derrière elles)
    const parkedAhead = (o: Racer) => o !== r && o.mode === 'pit' && o.boxP > 0 && o.v < 0.05 && Math.abs(o.pitP - o.boxP) < 0.5
    let workFrom = r.boxP - 30
    if (r.boxP > 0) for (const o of this.cars) if (parkedAhead(o) && o.pitP < r.boxP - 2 && o.pitP + 9 > workFrom) workFrom = Math.min(r.boxP - 7, Math.max(workFrom, o.pitP + 9))
    const wantWork = r.boxP > 0 && r.pitP > workFrom && r.boxP - r.pitP > -2
    const latT = wantWork ? 2.7 : 0
    r.pitLat += (latT - r.pitLat) * Math.min(1, dt * 2.2)
    // arrêt exactement sur la case (abscisse du chemin, voie de travail)
    if (r.boxP > 0) { const togo = r.boxP - r.pitP; vt = Math.min(vt, Math.sqrt(2 * 9 * Math.max(0, togo))); if (togo < 0.35) { r.v = 0; r.pitP = r.boxP; r.pitLat = 2.7; this.serviceTick(r, dt); this.posePit(r); return } }
    // file / voiture devant dans la voie
    for (const o of this.cars) if (o !== r && o.mode === 'pit') { const g = o.pitP - r.pitP
      if (Math.abs(o.pitLat - r.pitLat) > 1.6 && (parkedAhead(o) || o.pitLat > 1.6)) continue   // autre voie (arrêt en cours, voiture qui sort de sa case) : on passe
      if (g > 0 && g < 14) vt = Math.min(vt, Math.max(0, o.v + (g - 8) * 0.8)) }
    // feu de sortie : on s'arrête sur la ligne tant qu'il est rouge (drapeau rouge compris)
    const exitP = c[P.iExit]
    if ((!this.ctrl.pitExitGreen() || this.exitBusy(r, dt)) && r.pitP < exitP) vt = Math.min(vt, Math.sqrt(2 * 8 * Math.max(0, exitP - r.pitP - 1.2)))
    // drapeau rouge : file dans la voie rapide à la sortie, dans l'ordre
    if (this.ctrl.red) { const q = this.ctrl.redSlot(r); if (q !== null) { const tgt = exitP - 8 - q * 8; vt = Math.min(vt, Math.sqrt(2 * 6 * Math.max(0, tgt - r.pitP))); if (tgt - r.pitP < 0.5) { r.v = 0; r.mode = 'redq'; r.pitLat = 0; return } } }
    r.v = Math.max(0, r.v + Math.max(-30 * dt, Math.min(10 * dt, vt - r.v)))
    const before = r.pitP; r.pitP += r.v * dt
    if (inLim && r.v > PIT_LIMIT + 0.4) this.ctrl.pitSpeeding(r, r.v)
    if (before < exitP && r.pitP >= exitP) {
      if (!this.ctrl.pitExitGreen()) this.ctrl.pitLine(r, 'sortie')
      this.ctrl.pitEvent(r, 'out')
    }
    // quitter le chemin avant la ligne de sortie = on coupe la ligne
    if (r.pitP < exitP - 8 && Math.abs(r.pitLat) > 8) this.ctrl.pitLine(r, 'sortie')
    if (r.pitP >= this.pitLen) {
      r.mode = r.prevMode === 'garage' ? 'out' : r.prevMode
      const k = P.n - 1
      r.s = this.wrapS(P.s[k]); r.d = P.d[k]; r.idx = this.idxOf(r.s); r.lat = 0; r.off = P.d[k]; r.pitLat = 0
    }
    this.posePit(r)
    if (r.boxP < 0 && r.pitT < 0) r.pitT = 0
  }
  /** abscisse de course d'une voiture dans la voie des stands : interpolation LINÉAIRE et monotone entre l'entrée et la
   *  sortie (et non la projection du chemin sur la piste, qui saute de >120 m à Spa là où la voie s'écarte de la chicane).
   *  L'ordre de course reste ainsi celui que l'on voit dans la voie : personne ne « gagne » des places en entrant aux stands. */
  pitS(pitP: number) { const P = this.pit!, a = P.s[0], span = this.road(a, P.s[P.n - 1]); return this.wrapS(a + Math.max(0, Math.min(1, pitP / Math.max(1, this.pitLen))) * (span > 0 ? span : span + this.L)) }
  private posePit(r: Racer) { const s = this.pitS(r.pitP); const d = this.road(r.s, s); r.dist += Math.max(0, d); r.s = this.wrapS(s); r.lastS = r.s }
  /** service au box : pénalité (immobile, personne ne touche la voiture), stop-and-go 10 s, puis pneus / aileron */
  private serviceTick(r: Racer, dt: number) {
    if (r.pitT === 0) {
      let tStill = 0, work = false
      if (r.sgPend > 0) { tStill = 10; r.sgPend--; this.ctrl.msg(`${r.code} purge son stop-and-go de 10 s`, 'pen') }
      else {
        if (r.pen > 0) { tStill += r.pen; this.ctrl.msg(`${r.code} purge sa pénalité de ${r.pen} s`, 'pen'); r.penServed += r.pen; r.pen = 0 }
        const crew = this.kind === 'race' ? PIT_CREW[r.team] ?? 2.7 : 1, slow = this.kind === 'race' && this.rng.next() < 0.04 ? 2 + this.rng.next() * 6 : 0
        tStill += crew + Math.abs(this.rng.gauss()) * 0.25 + slow + (r.dmg.fw > 0.2 ? 7 : 0)
        if (slow && this.kind === 'race') this.ctrl.msg(`${r.code} : arrêt lent (${(crew + slow).toFixed(1)} s)`, 'info')
        work = true
      }
      r.pitT = tStill; r.pitWhy = work ? 'work' : 'sg'
      ;(r as Racer & { _work?: boolean })._work = work
    }
    r.pitT -= dt
    const total = (r as Racer & { _pitTot?: number })._pitTot || r.pitT
    if (!(r as Racer & { _pitTot?: number })._pitTot && r.pitT > 0) (r as Racer & { _pitTot?: number })._pitTot = r.pitT + dt
    const tot = (r as Racer & { _pitTot?: number })._pitTot ?? 1
    const u = 1 - Math.max(0, r.pitT) / tot
    const marks = [0.12, 0.28, 0.4, 0.62, 0.84, 0.94, 1]
    const names = ['stop', 'jack', 'guns', 'off', 'on', 'drop', 'go']
    r.pitPhase = names[marks.findIndex(m => u <= m)] ?? 'go'
    if (r.pitT <= 0) {
      r.boxP = -1; r.pitT = -1; r.pitPhase = 'go'; (r as Racer & { _pitTot?: number })._pitTot = 0
      if (this.kind !== 'race' && r.prevMode === 'garage') { (r as Racer & { _gin?: number })._gin = 1e-3; r.v = 0; r.wantPit = null; return }
      if (r.wantPit === 'panne') { r.wantPit = null; this.retire(r, 'Panne mécanique'); r.mode = 'dnf'; return }
      r.wantPit = null
      if ((r as Racer & { _work?: boolean })._work) this.fitNext(r)
      r.stops++
      this.ctrl.release(r)
    }
  }
  /** gomme la moins chère sur la distance restante (même loi que stratDecide) ; la règle des 2 gommes (sec) impose de changer si on n'en a utilisé qu'une */
  private bestCompound(r: Racer, left: number): Comp {
    const used = new Set<Comp>(r.tyre.used.filter(u => u !== 'I' && u !== 'W'))
    let best: Comp = 'M', bc = Infinity
    for (const c of ['S', 'M', 'H'] as Comp[]) {
      if (!this.shortRace && used.size === 1 && used.has(c)) continue
      const cost = this.stintCost(c, 0, Math.max(1, left), r.sk.tyre)
      if (cost < bc) { bc = cost; best = c }
    }
    return best
  }
  private fitNext(r: Racer) {
    const lapsLeft = this.laps - r.laps, wet = this.wetness()
    let c: Comp = r.plan.find(p => p.lap >= r.laps && p.lap - r.laps <= 1)?.c ?? this.bestCompound(r, lapsLeft)
    const fc = this.forecast((this.targetQ(r.id) || 100) * 1.2)
    if (wet > 0.75 || fc > 16 && wet > 0.45) c = 'W'; else if (wet > 0.3 || wet > 0.14 && fc > 3) c = 'I'
    else if (!this.shortRace && !r.tyre.used.some(u => u !== c && u !== 'I' && u !== 'W') && r.tyre.used.length && r.tyre.used[0] === c) c = c === 'H' ? 'M' : 'H' // 2 gommes obligatoires (sec)
    r.tyre = { c, age: 0, temp: 0.75, flat: 0, punct: 0, used: [...r.tyre.used, c] }
    r.dmg.fw = 0; r.err = r.err?.kind === 'mech' ? r.err : null
  }
  // ───────────── séance (essais / qualif)
  private garageLogic(r: Racer) {
    if (this.kind === 'race' || this.chequered || r.out) return
    if (r.runIdx < r.runs.length && this.t >= r.runs[r.runIdx] && this.ctrl.pitExitGreen() && (this.t + this.targetQ(r.id) * 1.9 < this.sessionLen || r.runIdx === 0)) {
      r.runIdx++; r.tyre.c = this.kind === 'qualifying' ? 'S' : this.rng.pick<Comp>(['S', 'M', 'M', 'H'])
      r.pushLeft = this.kind === 'qualifying' ? (this.rng.next() < 0.3 ? 2 : 1) : 2 + Math.floor(this.rng.next() * 4)
      this.leaveGarage(r)
    }
  }
  private runLogic(r: Racer) {
    if (this.kind === 'race' || r.mode === 'pit') return
    // lancement du tour rapide dès l'avant-dernier virage (on ne commence pas un tour lancé au ralenti)
    const toLine = this.road(r.s, 0), rp = r as Racer & { _prep?: boolean }
    if ((r.mode === 'out' || r.mode === 'cool') && !this.chequered && toLine > 0 && toLine < 650 && r.tyre.temp > 0.85 && (r.mode === 'cool' || r.pushLeft > 0)) { r.mode = 'push'; rp._prep = true }
    if ((r.mode === 'in') && !r.wantPit) r.wantPit = 'fin de relais'
  }
  /** franchissement de la ligne (tour bouclé) et des 2 portes de secteurs, pour l'IA comme pour le joueur */
  private timing(r: Racer) {
    if (r.mode === 'garage') return
    const b = Math.floor(r.dist / this.binW)
    if (this.kind === 'race' && b >= 0 && b < this.leaderT.length && isNaN(this.leaderT[b])) this.leaderT[b] = this.t
    if (this.kind === 'race' && b >= 0 && b < this.leaderT.length) r.gap = this.t - this.leaderT[b]
    const lapNow = Math.floor(r.dist / this.L)
    const gates = this.gates
    const prevDist = (r as Racer & { _pd?: number })._pd ?? r.dist; (r as Racer & { _pd?: number })._pd = r.dist
    for (let g = 0; g < 2; g++) { const gd = Math.floor(prevDist / this.L) * this.L + gates[g]; if (prevDist < gd && r.dist >= gd && r.sector === g && !isNaN(r.secT0)) { r.sectors[g] = this.t - r.secT0; r.secT0 = this.t; r.sector = g + 1 } }
    if (lapNow > Math.floor(prevDist / this.L) && r.dist > 0) {
      if (!isNaN(r.lapT0)) {
        const T = this.t - r.lapT0; r.sectors[2] = this.t - r.secT0
        r.last = T; r.lapTimes.push(T)
        const hot = (r as Racer & { _hot?: boolean })._hot !== false
        const valid = r.lapValid && (this.kind === 'race' || r.player || hot)
        if (valid && (isNaN(r.best) || T < r.best)) { r.best = T; this.ctrl.bestLap(r, T) }
        r.laps = lapNow
        if ((globalThis as any).process?.env?.DBG === r.id) console.log('LAP', r.id, T.toFixed(3), r.mode, valid, r.tyre.c, r.tyre.temp.toFixed(2))
        this.ctrl.lapDone(r, T, valid)
      } else r.laps = Math.max(r.laps, lapNow)
      r.lapT0 = this.t; r.secT0 = this.t; r.sector = 0; r.sectors = []; r.lapValid = true
      this.intelligence.atLine(this, r)
      if (!r.player) this.lapPlan(r)
      ;(r as Racer & { _hot?: boolean })._hot = r.player || this.kind === 'race' || r.mode === 'push'
    }
  }
  /** fin de tour IA : enchaînement des relais en essais/qualif, arrêts prévus en course */
  private lapPlan(r: Racer) {
    // tour de formation : pas de décision d'arrêt (à Marina Bay la ligne est avant les places de grille → la moitié du plateau rentrait aux stands)
    if (this.kind === 'race' && (r.mode === 'formation' || r.mode === 'grid')) return
    if (this.kind !== 'race') {
      const rp = r as Racer & { _prep?: boolean }
      if (rp._prep) { rp._prep = false; if (!this.chequered) return }
      if (this.chequered) { r.mode = 'in'; r.wantPit = 'drapeau'; return }
      if (r.mode === 'out') r.mode = 'push'
      else if (r.mode === 'push') { r.pushLeft--; r.mode = r.pushLeft > 0 ? (this.kind === 'qualifying' ? 'cool' : 'push') : 'in' }
      else if (r.mode === 'cool') r.mode = 'push'
      if (r.mode === 'in') r.wantPit = 'fin de relais'
      return
    }
    // course : arrêt prévu (tour du plan, usure au-delà de la falaise, dégâts, crevaison, météo)
    const ty = TYRE[r.tyre.c], age = r.tyre.age * this.wearScale, left = this.laps - r.laps
    if (left <= 0) return
    const wet = this.wetness(), slick = !(r.tyre.c === 'I' || r.tyre.c === 'W')
    // stratégie : relais optimal sur l'horizon restant (usure, temps perdu à l'arrêt, règle des 2 gommes) ; une équipe n'empile pas ses deux voitures
    const strat = !this.shortRace && slick && r.wantPit === null ? this.stratDecide(r, 1) : null
    const mate = this.cars.some(o => o !== r && o.team === r.team && !o.out && (o.mode === 'pit' || o.wantPit !== null))
    if (strat?.pit && (!mate || age > ty.cliff)) { r.plan = [{ lap: r.laps + 1, c: strat.c }]; r.wantPit = 'stratégie' }
    if (age > ty.cliff + 4 && left * this.wearScale > 4) r.wantPit = r.wantPit ?? 'pneus usés'
    // météo : décision avec la prévision (≈ 1 tour d'avance) — on anticipe une vraie averse, on ne rentre pas pour une bruine qui passe,
    // on ne repasse pas en slicks si la pluie revient ; seuils propres à chaque pilote (pari)
    const lapT = this.targetQ(r.id) || 100, fc = this.forecast(lapT * 1.2), fcLong = this.forecast(lapT * 2.5), g = this.wxGamble(r)
    if (slick && left > 1) {
      if (wet > 0.35 + 0.06 * g && !(fcLong < 0.3 && wet < 0.5 && left < 4)) r.wantPit = 'pluie'
      else if (wet > 0.16 && fc > 3.5 + 1.5 * g) r.wantPit = 'pluie (anticipée)'
    }
    if (!slick && left > 2 && wet < 0.18 + 0.04 * g && fcLong < 1.2) r.wantPit = 'piste sèche'
    // pluie → déluge : des intermédiaires aux pneus pluie (et l'inverse quand la pluie faiblit)
    if (r.tyre.c === 'I' && left > 2 && (wet > 0.85 || fc > 16 && wet > 0.6)) r.wantPit = r.wantPit ?? 'déluge'
    if (r.tyre.c === 'W' && left > 3 && wet < 0.45 && fc < 6) r.wantPit = r.wantPit ?? 'intermédiaires'
    if (r.dmg.fw > 0.3 || r.tyre.punct) r.wantPit = 'dégâts'
    if (r.dtPend > 0) r.wantPit = 'drive'
    if (r.sgPend > 0) r.wantPit = 'stop-go'
    // SC / VSC : arrêt « bon marché » quand le calcul de relais le préfère à un arrêt normal plus tard
    if (!this.shortRace && (this.ctrl.sc.active || this.ctrl.vsc) && slick && r.wantPit === null && left > 2 && this.cars.filter(o => !o.out && (o.mode === 'pit' || o.wantPit !== null)).length < 6) {
      // les voitures de tête ne cèdent pas leur place en piste pour un arrêt à peine moins cher ; la voie des stands ne se double pas : au plus 6 voitures à la fois
      const sc = this.ctrl.sc.active, gain = (sc ? 4 : 6) + 8 * Math.exp(-(r.pos - 1) / 4) * (sc ? 1 : 1.25) + ((r as Racer & { _sb?: number })._sb ?? 0) * 1.5
      const d = this.stratDecide(r, sc ? 0.45 : 0.62, gain)
      if (d?.pit) { r.plan = [{ lap: r.laps + 1, c: d.c }]; r.wantPit = sc ? 'safety car' : 'vsc' }
    }
    /* VSC : voir le calcul de relais ci-dessus */
    const threat = this.cars.some(o => o !== r && !o.out && this.road(o.s, r.s) > 0 && this.road(o.s, r.s) < Math.max(40, o.v * 2.4) && o.v > r.v - 2)
    const difficulty = aiDifficultyTuning(this.difficulty).value
    if (!this.shortRace && threat && age > ty.cliff * (difficulty > 70 ? 0.62 : 0.85) && left > 6 && difficulty > 55) r.wantPit = r.wantPit ?? 'undercut'
    // règle des 2 gommes (sec) : arrêt obligatoire avant la fin
    if (!this.shortRace && left === 2 && slick && wet < 0.2 && new Set(r.tyre.used.filter(u => u !== 'I' && u !== 'W')).size < 2) r.wantPit = r.wantPit ?? 'gomme obligatoire'
  }
  /** stratégie de départ : top 10 sur la gomme de leur meilleur Q2 (tendre), les autres choisissent ; 1 arrêt prévu */
  /** scénarios rares : accrochage au départ, safety car / VSC aléatoires (plan tiré une fois, générateur à part) */
  private scenarioLogic() {
    const C = this.ctrl
    if (C.phase !== 'racing' || C.red) return
    if (!this.scnPlan) { this.scnRng = new Rng(((this.rng.s ^ 0x5c0de) >>> 0) + 17); this.scnPlan = planScenarios(this.scn, this.scnRng, this.laps) }
    const P = this.scnPlan, R = this.scnRng!, sinceGo = this.t - C.goT
    const st = P.start
    if (st && !st.done && sinceGo >= st.at) {
      st.done = true
      const ord = this.ordered().filter(r => !r.player && !r.out && r.mode === 'race')
      const a = ord[Math.min(ord.length - 2, st.pair)], b = ord[Math.min(ord.length - 1, st.pair + 1)]
      // A scripted opportunity still needs actual proximity and closing speed.
      if (a && b && a !== b && !C.sc.active && !C.vsc && a.v > 8 && b.v > 8 &&
          Math.abs(this.road(a.s,b.s)) < CL + 1 && Math.abs(a.d-b.d) < CW + .3 &&
          (b.v > a.v + 1 || (a.d-b.d)*(a.lat-b.lat) < -.25)) {
        this.scnLog.push(`départ : ${a.code}/${b.code}${st.severe ? ' (grave)' : ''}`)
        this.ctrl.msg(`ACCROCHAGE au 1er virage : ${a.code} et ${b.code}`, 'rc')
        b.dmg.fw = Math.min(1, b.dmg.fw + 0.5); b.wantPit = b.wantPit ?? 'aileron'; b.v *= 0.6
        if (st.severe) { this.retire(a, 'Accident'); this.ctrl.incident(a, a.s, 'crash') }
        else { a.mode = 'spun'; a.stopT = 3 + R.next() * 3; a.v *= 0.3; this.ctrl.incident(a, a.s, 'spin') }
      }
    }
    const lead = this.leader(), lapF = Math.max(0,lead.dist) / (this.L * Math.max(1, this.laps))
    if (P.sc && !P.sc.done && lapF >= P.sc.lapFrac && !C.sc.active && !C.vsc) { P.sc.done = true; this.scnLog.push('safety car'); C.scDeploy('débris sur la piste') }
    if (P.vsc && !P.vsc.done && lapF >= P.vsc.lapFrac && !C.sc.active && !C.vsc) { P.vsc.done = true; this.scnLog.push('vsc'); C.vscDeploy('voiture arrêtée en bord de piste') }
  }
  planRace() {
    const difficulty = aiDifficultyTuning(this.difficulty)
    for (const r of this.cars) {
      if (r.player) continue
      const top10 = r.slot < 10
      r.tyre.c = top10 ? 'S' : this.rng.next() < 0.7 ? 'M' : this.rng.next() < 0.6 ? 'H' : 'S'
      r.tyre.used = [r.tyre.c]; (r as Racer & { _sb?: number })._sb = (this.rng.next() - 0.5) * 2 * (1 + (100 - difficulty.value) / 100 * 2)
      // départ sous la pluie : intermédiaires ou pneus pluie selon le film d'eau ; l'arrêt « piste sèche » se décide en course
      const w0 = this.wetness()
      if (w0 > 0.3) { r.tyre.c = w0 > 0.75 ? 'W' : 'I'; r.tyre.used = [r.tyre.c]; r.plan = []; continue }
      // Short game format: normal tyre life. Wet, damage and penalty calls remain active.
      if (this.shortRace) { r.plan = []; continue }
      const life = TYRE[r.tyre.c].cliff / this.wearScale
      const agg = difficulty.strategyAggression
      const two = this.laps >= 20 && this.rng.next() < (difficulty.value > 60 ? 0.45 : 0.15)
      if (two) {
        const a = Math.max(2, Math.round(this.laps * (0.28 + this.rng.next() * 0.08)))
        const b = Math.max(a + 2, Math.round(this.laps * (0.62 + this.rng.next() * 0.08)))
        r.plan = [{ lap: a, c: 'M' }, { lap: Math.min(this.laps - 2, b), c: 'H' }]
      } else {
        let lap = Math.round(Math.min(this.laps - 2, Math.max(2, life * (0.7 + this.rng.next() * 0.3 * agg))))
        if (this.rng.next() < (difficulty.value < 50 ? 0.22 : 0.08)) lap = Math.max(2, Math.min(this.laps - 1, lap + (this.rng.next() < 0.5 ? -2 : 3)))
        const second: Comp = r.tyre.c === 'H' ? 'M' : (this.laps - lap) * this.wearScale > 24 ? 'H' : 'M'
        r.plan = [{ lap, c: second }]
      }
    }
  }
  // ───────────── contacts : SAT et impulsions si activés ; le mode diagnostic legacy reste disponible.
  private contacts() {
    if (!this.hullCollisions) { this.legacyContacts(); return }
    this.rigidContacts()
  }
  // ───────────── contacts
  private legacyContacts() {
    const A = this.cars
    // joueur ↔ voitures : enveloppes orientées en repère monde (SAT), avant les contacts en repère piste
    if (this.hullCollisions && this.hybridOn && this.player.player && this.vehicle) for (const o of A) if (o !== this.player) this.hullContact(this.player, o)
    for (let a = 0; a < A.length; a++) for (let b = a + 1; b < A.length; b++) {
      const p = A[a], q = A[b]
      if (!this.onTrack(p) || !this.onTrack(q)) continue
      const ds = this.road(p.s, q.s), dd = q.d - p.d
      if (Math.abs(ds) > CL - 0.4 || Math.abs(dd) > CW - 0.1) continue
      const rear = ds > 0 ? p : q, front = ds > 0 ? q : p
      const dr = (x: Racer) => x.player ? x.lat : ((x as Racer & { _dr?: number })._dr ?? 0)
      const dvLong = rear.v - front.v, dvLat = Math.min(6, Math.abs(dr(q) - dr(p)))
      const ovS = CL - 0.4 - Math.abs(ds), ovD = CW - 0.1 - Math.abs(dd)
      const sideHit = ovD < ovS * 0.6
      if (p.player || q.player) { if (!this.hullCollisions || !this.hybridOn) this.playerContact(p.player ? p : q, p.player ? q : p, sideHit); continue }
      if (sideHit) { const sg = Math.sign(dd) || 1; p.d -= sg * ovD * 0.5; q.d += sg * ovD * 0.5 }
      else { rear.v = Math.max(0, Math.min(rear.v, front.v) - Math.max(0, dvLong) * 0.2); front.v += Math.max(0, dvLong) * 0.3; const sg = Math.sign(dd) || 1; p.d -= sg * 0.3; q.d += sg * 0.3 }
      this.contactDamage(rear, front, sideHit ? dvLat * 1.5 : dvLong, sideHit)
    }
    this.separate()
  }
  /** pousse les voitures qui se chevauchent (l'enveloppe 5,6 × 1,9 m) et les y maintient un instant */
  private separate() {
    const A = this.cars
    for (let a = 0; a < A.length; a++) for (let b = a + 1; b < A.length; b++) {
      const p = A[a], q = A[b]
      if (!this.onTrack(p) || !this.onTrack(q)) continue
      const ds = this.road(p.s, q.s), dd = q.d - p.d
      const ovS = CL + 0.2 - Math.abs(ds), ovD = CW + 0.15 - Math.abs(dd)
      if (ovS <= 0 || ovD <= 0) continue
      if (ovD < ovS * 1.15) {
        const sg = Math.sign(dd) || 1, push = ovD * 0.55 + 0.04
        if (!p.player) { p.d -= sg * push; p.off = p.d; p.sepT = 0.45 }
        if (!q.player) { q.d += sg * push; q.off = q.d; q.sepT = 0.45 }
      } else {
        const rear = ds > 0 ? p : q
        if (!rear.player) rear.v = Math.min(rear.v, Math.max(0, (ds > 0 ? q : p).v - 0.6))
      }
    }
  }
  /** voiture suivie en mode TV / spectateur : la physique complète (hybride) se recentre sur elle ; null = le joueur */
  focus: Racer | null = null
  /** nombre maximal d'IA en physique complète : 4 en jeu, davantage en mode TV */
  hybridMax = 19
  /** débris des IA (physique complète ou modèle 1D) : repris par Game (balistique, crevaisons, rendu) */
  debrisOut: { part: string; pos: number[]; vel: number[] }[] = []
  /** SAT activé par défaut pour l'essai; l'application accepte ?hull=0 pour le désactiver. */
  hullCollisions = true
  private hn = { nx: 0, nz: 0, pen: 0 }
  /** Évite de recompter chaque tick le même choc tant que les enveloppes se chevauchent. */
  private hullImpactAt = new Map<number, number>()
  /** une épave (abandon) encore visible sur la piste est un obstacle plein : plus de traversée */
  private wreckSolid(r: Racer) {
    if (r.mode !== 'dnf') return false
    const x = r as Racer & { _gone?: boolean; _goneAt?: number }
    return !x._gone && !(x._goneAt !== undefined && this.t > x._goneAt)
  }
  /** deux rectangles orientés (théorème de l'axe séparateur) : normale unitaire de B vers A et pénétration minimale, ou null s'ils ne se touchent pas */
  private hullOverlap(ax: number, az: number, afx: number, afz: number, bx: number, bz: number, bfx: number, bfz: number) {
    const HL = 2.7, HW = 0.95 // demi-longueur / demi-largeur d'une F1 2020 (5,4 × 1,9 m : 5,5 × 2,0 m moins la tolérance aileron / roue)
    const dx = ax - bx, dz = az - bz, arx = -afz, arz = afx, brx = -bfz, brz = bfx
    let best = Infinity, bnx = 0, bnz = 0
    for (let k = 0; k < 4; k++) {
      const ux = k === 0 ? afx : k === 1 ? arx : k === 2 ? bfx : brx
      const uz = k === 0 ? afz : k === 1 ? arz : k === 2 ? bfz : brz
      const ra = HL * Math.abs(afx * ux + afz * uz) + HW * Math.abs(arx * ux + arz * uz)
      const rb = HL * Math.abs(bfx * ux + bfz * uz) + HW * Math.abs(brx * ux + brz * uz)
      const proj = dx * ux + dz * uz, ov = ra + rb - Math.abs(proj)
      if (ov <= 0) return null
      if (ov < best) { best = ov; const sg = proj >= 0 ? 1 : -1; bnx = ux * sg; bnz = uz * sg }
    }
    this.hn.nx = bnx; this.hn.nz = bnz; this.hn.pen = best
    return this.hn
  }
  /** contact joueur ↔ voiture, enveloppes orientées (SAT) : sortie d'interpénétration à chaque pas (plus de traversée, épaves comprises),
   *  impulsion symétrique (le joueur et l'IA reçoivent la même ; Vehicle.carHit des deux côtés si l'IA est en physique complète), dégâts et pénalités comme avant */
  private hullContact(pl: Racer, ai: Racer) {
    const c = this.vehicle; if (!c || !this.onTrack(pl)) return
    const wreck = this.wreckSolid(ai)
    if (!wreck && !this.onTrack(ai)) return
    const dx = pl.wx - ai.wx, dz = pl.wz - ai.wz
    if (dx * dx + dz * dz > 38) return // plus de 6,2 m entre centres : aucun contact possible
    const pf = Math.hypot(c.R[6], c.R[8]) || 1, pfx = -c.R[6] / pf, pfz = -c.R[8] / pf
    const af = Math.hypot(ai.hx, ai.hz) || 1, afx = ai.hx / af, afz = ai.hz / af
    const hit = this.hullOverlap(pl.wx, pl.wz, pfx, pfz, ai.wx, ai.wz, afx, afz)
    if (!hit) return
    const nx = hit.nx, nz = hit.nz, pen = hit.pen // n : de l'IA vers le joueur
    const av = this.drives(ai) ? (this.hybridBank?.vehicleOf(ai) ?? null) : null
    const avx = wreck ? 0 : av ? av.vel[0] : ai.hx * ai.v, avz = wreck ? 0 : av ? av.vel[2] : ai.hz * ai.v
    const dvn = -((c.vel[0] - avx) * nx + (c.vel[2] - avz) * nz) // > 0 : elles se rapprochent
    // 1) sortir de l'interpénétration (≤ 0,35 m par pas) : une IA physique partage à parts égales ; une IA 1D ou une épave ne se déplace pas, le joueur reprend tout
    const push = Math.min(0.35, pen + 0.01), kp = av ? 0.5 : 1
    c.pos[0] += nx * push * kp; c.pos[2] += nz * push * kp; pl.wx = c.pos[0]; pl.wz = c.pos[2]
    if (av) { av.pos[0] -= nx * push * (1 - kp); av.pos[2] -= nz * push * (1 - kp); ai.wx = av.pos[0]; ai.wz = av.pos[2] }
    else if (!wreck) { ai.d += (ai.d - pl.d >= 0 ? 1 : -1) * 0.05; ai.off = ai.d; ai.sepT = 0.45 }
    if (dvn <= 0.05) return
    const lastImpact = this.hullImpactAt.get(ai.i)
    if (lastImpact !== undefined && this.t - lastImpact < 0.75) return
    this.hullImpactAt.set(ai.i, this.t)
    // 2) impulsion : mêmes règles pour les deux voitures (masses égales : 0,55 × la vitesse de rapprochement chacune) ; contre une épave, tout pour le joueur
    const fwd = -(c.R[6] * nx + c.R[8] * nz) // > 0 : l'IA est derrière le joueur
    const right = c.R[0] * nx + c.R[2] * nz
    const side = Math.abs(right) > Math.abs(fwd)
    const part = side ? (right > 0 ? (fwd < 0 ? 10 : 12) : (fwd < 0 ? 11 : 13)) : fwd < 0 ? 1 : (this.rng.next() < 0.5 ? 2 : 12 + (right > 0 ? 0 : 1))
    c.carHit(nx, nz, dvn, part)
    // L'IA 1D ne reçoit pas de vitesse latérale : donner au joueur le complément
    // de l'impulsion évite de recompter le même contact à chaque tick.
    if (!wreck && !av && side) { c.vel[0] += nx * dvn * 0.45; c.vel[2] += nz * dvn * 0.45 }
    if (wreck) { c.vel[0] += nx * dvn * 0.55; c.vel[2] += nz * dvn * 0.55 }
    else if (av) {
      const nfa = afx * nx + afz * nz, nra = -afz * nx + afx * nz // composantes de n sur l'avant et la droite de l'IA
      av.carHit(-nx, -nz, dvn, side ? (nra > 0 ? (nfa > 0 ? 11 : 13) : (nfa > 0 ? 10 : 12)) : nfa > 0 ? 1 : 2)
      ai.v = Math.max(0, av.forwardSpeed()) // sinon nudge() annulerait l'impulsion reçue
    } else {
      ai.v = Math.max(0, ai.v - dvn * 0.55 * (afx * nx + afz * nz))
      ai.d += (ai.d - pl.d >= 0 ? 1 : -1) * Math.min(0.4, dvn * 0.05); ai.lat *= 0.3
    }
    const rearIsPlayer = !side && fwd < 0
    this.contactDamage(rearIsPlayer ? pl : ai, rearIsPlayer ? ai : pl, dvn, side)
  }
  private cBodies: CBody[] = []
  private cPool: CBody[] = []
  private cHits: Contact[] = []
  private cSeen = new Map<number, number>()
  private cT = [0, 0]; private cLa = [0, 0]; private cLb = [0, 0]; private cVa = [0, 0]; private cVb = [0, 0]
  private cBody(r: Racer, k: number): CBody | null {
    const b = (this.cPool[k] ??= { r, v: null, x: 0, z: 0, fx: 0, fz: 1, vx: 0, vz: 0, m: 790 })
    b.r = r
    const v = r.player ? this.vehicle : this.hybridBank && this.hybridOn ? this.hybridBank.vehicleOf(r) : null
    if (v) {
      const R = v.R, fx = -R[6], fz = -R[8], n = Math.hypot(fx, fz)
      if (!(n > 1e-6)) return null
      v.centreXZ(this.cT); b.v = v; b.x = this.cT[0]; b.z = this.cT[1]; b.fx = fx / n; b.fz = fz / n; b.vx = v.vel[0]; b.vz = v.vel[2]; b.m = v.mass
      return Number.isFinite(b.x + b.z + b.vx + b.vz) ? b : null
    }
    b.v = null; b.m = 790
    if (r.player) { b.x = r.wx; b.z = r.wz; b.fx = r.hx; b.fz = r.hz; b.vx = r.v * r.hx; b.vz = r.v * r.hz; return b }
    const c = this.track.centre(r.s), c2 = this.track.centre(this.wrapS(r.s + 3)), rx = -c.tz, rz = c.tx
    b.x = c.x + rx * r.d; b.z = c.z + rz * r.d
    const a = r.mode === 'spun' ? r.spin : Math.atan2(r.lat, Math.max(3, r.v)), ca = Math.cos(a), sa = Math.sin(a) // même cap que pose()
    b.fx = c.tx * ca + rx * sa; b.fz = c.tz * ca + rz * sa
    // vitesse monde : r.v est l'avance le long de l'axe de la piste → le long de la tangente × (1 − κ·d) (plus lent à l'intérieur d'une courbe), + dérive latérale
    const kap = Math.atan2(c.tx * c2.tz - c.tz * c2.tx, c.tx * c2.tx + c.tz * c2.tz) / 3, sp = r.v * Math.max(0.3, 1 - kap * r.d)
    b.vx = c.tx * sp + rx * r.lat; b.vz = c.tz * sp + rz * r.lat
    return Number.isFinite(b.x + b.z + b.fx + b.fz + b.vx + b.vz) ? b : null
  }
  private rigidContacts() {
    // Les épaves restent des obstacles immobiles, selon le comportement actuel.
    if (this.hybridOn && this.player.player && this.vehicle) for (const r of this.cars) {
      if (r !== this.player && r.mode === 'dnf' && this.wreckSolid(r)) this.hullContact(this.player, r)
    }
    const B = this.cBodies; B.length = 0
    for (const r of this.cars) { if (!this.onTrack(r) || r.mode === 'dnf') continue; const b = this.cBody(r, B.length); if (b) B.push(b) }
    const H = this.cHits; H.length = 0
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i], b = B[j]
      if (Math.abs(a.x - b.x) > 6.2 || Math.abs(a.z - b.z) > 6.2) continue
      const h = boxHit(a, b); if (h) H.push({ a, b, h, dv: 0 })
    }
    if (!H.length) return
    for (let it = 0; it < 2; it++) for (const c of H) if (c.a.v || c.b.v) this.cSolveVel(c, it === 0)
    for (const c of H) this.cSolvePos(c)
    for (const c of H) this.cReport(c)
  }
  private cLever(b: CBody, h: Hit, out: number[]) { if (b.v) { out[0] = h.px - b.v.pos[0]; out[1] = h.pz - b.v.pos[2] } else { out[0] = 0; out[1] = 0 } return out }
  private cSolveVel(c: Contact, first: boolean) {
    const { a, b, h } = c, la = this.cLever(a, h, this.cLa), lb = this.cLever(b, h, this.cLb), va = this.cVa, vb = this.cVb
    if (a.v) a.v.pointVel(la[0], la[1], va); else { va[0] = a.vx; va[1] = a.vz }
    if (b.v) b.v.pointVel(lb[0], lb[1], vb); else { vb[0] = b.vx; vb[1] = b.vz }
    const iA = a.v ? a.v.invMassAt(h.nx, h.nz, la[0], la[1]) : 1 / a.m, iB = b.v ? b.v.invMassAt(h.nx, h.nz, lb[0], lb[1]) : 1 / b.m
    const s = solveImpulse(h.nx, h.nz, vb[0] - va[0], vb[1] - va[1], iA, iB)
    if (!s) return
    if (first) c.dv = -s.vn
    const Jx = s.j * h.nx + s.jt * s.tx, Jz = s.j * h.nz + s.jt * s.tz
    this.cGive(b, lb, Jx, Jz); this.cGive(a, la, -Jx, -Jz)
  }
  private cGive(b: CBody, l: number[], Jx: number, Jz: number) {
    if (b.v) { b.v.applyImpulse(l[0], l[1], Jx, Jz); return }
    const dx = Jx / b.m, dz = Jz / b.m, r = b.r
    b.vx += dx; b.vz += dz
    r.v = Math.max(0, r.v + dx * b.fx + dz * b.fz) // composante longitudinale
    r.lat += -dx * b.fz + dz * b.fx // composante latérale (vers la droite de la voiture)
  }
  private cShift(b: CBody, dx: number, dz: number) {
    b.x += dx; b.z += dz
    if (b.v) { b.v.pos[0] += dx; b.v.pos[2] += dz; b.r.wx = b.v.pos[0]; b.r.wz = b.v.pos[2]; return }
    const r = b.r, c = this.track.centre(r.s), ds = dx * c.tx + dz * c.tz, dd = dx * -c.tz + dz * c.tx
    r.s = this.wrapS(r.s + ds); r.dist += ds; r.d += dd
    if (!r.player) { r.off = r.d; r.sepT = 0.4 } // la trajectoire voulue suit le décalage un instant
  }
  private cSolvePos(c: Contact) {
    const { a, b, h } = c, k = Math.min(Math.max(0.15, Math.min(1.2, c.dv * 0.02)), Math.max(0, h.depth - 0.01) * 0.6) // plafond : 15 cm / pas, davantage à grande vitesse de choc
    if (k <= 0) return
    const sa = a.r.player ? 0.3 : b.r.player ? 0.7 : 0.5
    this.cShift(a, -h.nx * k * sa, -h.nz * k * sa); this.cShift(b, h.nx * k * (1 - sa), h.nz * k * (1 - sa))
  }
  /** dégâts (zone touchée, effets) sur les corps rigides, puis dégâts du modèle 1D et règles (commissaires) : une fois par accrochage, pas à chaque pas */
  private cReport(c: Contact) {
    const { a, b, h } = c
    const key = a.r.i * 64 + b.r.i, was = this.cSeen.get(key); this.cSeen.set(key, this.t)
    const side = Math.abs(h.nx * a.fx + h.nz * a.fz) < 0.55 || Math.abs(h.nx * b.fx + h.nz * b.fz) < 0.55
    const bAhead = (b.x - a.x) * a.fx + (b.z - a.z) * a.fz > 0
    const rear = bAhead ? a : b, front = bAhead ? b : a
    let dv = c.dv
    if (!a.v && !b.v) { // deux IA 1D : écarts de vitesse du modèle piste (comme avant)
      const dr = (x: Racer) => (x as Racer & { _dr?: number })._dr ?? 0
      dv = side ? Math.min(6, Math.abs(dr(b.r) - dr(a.r))) : Math.max(0, rear.r.v - front.r.v)
      if (!side) { rear.r.v = Math.min(rear.r.v, Math.max(0, front.r.v - 0.6)) } // pas de ricochet : l'arrière ne dépasse pas l'avant
    }
    if (dv < 0.3 || (was !== undefined && this.t >= was && this.t - was < 0.3 && dv < 8)) return // contact qui dure : déjà signalé
    for (const [x, sg] of [[a, -1], [b, 1]] as [CBody, number][]) {
      const v = x.v; if (!v) continue
      const ntx = h.nx * sg, ntz = h.nz * sg, R = v.R, fwd = -(R[6] * ntx + R[8] * ntz), right = R[0] * ntx + R[2] * ntz
      const part = side ? (right > 0 ? (fwd < 0 ? 10 : 12) : (fwd < 0 ? 11 : 13)) : fwd < 0 ? 1 : (this.rng.next() < 0.5 ? 2 : 12 + (right > 0 ? 0 : 1))
      v.carContact(ntx, ntz, h.px - v.pos[0], h.pz - v.pos[2], dv, part)
    }
    this.contactDamage(rear.r, front.r, side && (a.v || b.v) ? dv * 1.5 : dv, side)
  }
  /** pièce arrachée d'une IA en modèle 1D (la physique complète produit ses propres débris) : z < 0 = vers l'avant */
  private shed(r: Racer, part: string, z: number) {
    const hx = r.hx || 0, hz = r.hz || 1, n = Math.hypot(hx, hz) || 1, fx = hx / n, fz = hz / n
    this.debrisOut.push({ part, pos: [r.wx - fx * z, r.wy + 0.25, r.wz - fz * z], vel: [fx * r.v * 0.7 + (this.rng.next() - 0.5) * 5, 2 + this.rng.next() * 3, fz * r.v * 0.7 + (this.rng.next() - 0.5) * 5] })
    if (this.debrisOut.length > 24) this.debrisOut.splice(0, this.debrisOut.length - 24)
  }
  private contactDamage(rear: Racer, front: Racer, dv: number, side: boolean) {
    if ((globalThis as any).process?.env?.CDBG && dv > 2.5) console.log('CONTACT', this.t.toFixed(2), rear.code, front.code, 'dv', dv.toFixed(1), 'side', side, 's', rear.s.toFixed(0), front.s.toFixed(0), 'd', rear.d.toFixed(2), front.d.toFixed(2), 'v', rear.v.toFixed(1), front.v.toFixed(1), rear.mode, front.mode, rear.off?.toFixed(1), front.off?.toFixed(1), rear.err?.kind, front.err?.kind)
    if (dv < 2.5) return
    const sev = Math.min(1, (dv - 2.5) / 14)
    const fw0 = rear.dmg.fw, rw0 = front.dmg.rw
    if (!side) {
      if (!rear.player) rear.dmg.fw = Math.min(1, rear.dmg.fw + sev * 1.2)
      if (!front.player) { if (this.rng.next() < sev * 0.6) front.tyre.punct = 1; front.dmg.rw = Math.min(1, front.dmg.rw + sev * 0.8) }   // choc par l'arrière : aileron AR / diffuseur de la voiture touchée
      if (!this.drives(rear) && fw0 <= 0.6 && rear.dmg.fw > 0.6) this.shed(rear, 'frontWing', -2.6)
      if (!this.drives(front) && rw0 <= 0.6 && front.dmg.rw > 0.6) this.shed(front, 'rearWing', 2.2)
    }
    else for (const r of [rear, front]) if (!r.player && this.rng.next() < sev * 0.5) r.tyre.punct = 1
    for (const r of [rear, front]) if (!r.player) { if (r.dmg.fw > 0.3 || r.tyre.punct) r.wantPit = 'dégâts'; if (sev > 0.8 && this.rng.next() < 0.3 && !r.err) { r.err = { kind: 'spin', t: 0.4 }; this.ctrl.incident(r, r.s, 'spin') } }
    this.ctrl.collision(rear, front, dv, side)
  }
  private pAhead = new Map<Racer, number>()
  /** règles appliquées au joueur : dépassement sous drapeau jaune / SC / VSC, delta VSC (vitesse), drapeau bleu ignoré */
  private playerRules(p: Racer, dt: number) {
    const C = this.ctrl
    if (this.kind === 'race' && (C.phase === 'racing' || C.phase === 'formation')) for (const o of this.cars) {
      if (o === p || !this.onTrack(o)) { this.pAhead.delete(o); continue }
      const g = this.road(p.s, o.s), was = this.pAhead.get(o)
      if (Math.abs(g) > 40) { this.pAhead.delete(o); continue }
      if (was !== undefined && was > 0 && g < -1 && !p.inPit) {
        const ok = C.phase === 'racing' && (C.mayOvertake(p, o) || C.isBlue(o, p) || o.mode === 'pit' || o.wantPit !== null && Math.abs(o.d) > 4)
        if (!ok) C.caseNew(p, o, C.phase === 'formation' ? 'dépassement pendant le tour de formation' : C.sc.active ? 'dépassement sous safety car' : C.vsc ? 'dépassement sous VSC' : 'dépassement sous drapeau jaune', C.sc.active || C.vsc ? '10s' : '5s', 'dépassement interdit', 8)
      }
      this.pAhead.set(o, g)
    }
    // VSC : delta minimum (E : ≈ 60 % de la vitesse de course au même point)
    if (C.vsc && !p.inPit) { const ref = this.profs.get(p.team)!.v[this.idxOf(p.s)] * 0.62; C.vscOver(p, p.v, ref, dt) }
  }
  /** contact joueur ↔ IA : impulsion et dégâts sur la vraie physique du joueur (Vehicle.carHit) */
  private playerContact(pl: Racer, ai: Racer, side: boolean) {
    const c = this.vehicle; if (!c) return
    const nxw = pl.wx - ai.wx, nzw = pl.wz - ai.wz, n = Math.hypot(nxw, nzw) || 1, nx = nxw / n, nz = nzw / n
    const avx = ai.hx * ai.v, avz = ai.hz * ai.v
    const dvn = -((c.vel[0] - avx) * nx + (c.vel[2] - avz) * nz)
    if (dvn <= 0.05) { ai.d += (ai.d - pl.d >= 0 ? 1 : -1) * 0.05; return }
    const fwd = -(c.R[6] * nx + c.R[8] * nz) // > 0 : l'IA est derrière le joueur
    const right = c.R[0] * nx + c.R[2] * nz
    const part = side ? (right > 0 ? (fwd < 0 ? 10 : 12) : (fwd < 0 ? 11 : 13)) : fwd < 0 ? 1 : (this.rng.next() < 0.5 ? 2 : 12 + (right > 0 ? 0 : 1))
    c.carHit(nx, nz, dvn, part)
    ai.v = Math.max(0, ai.v - dvn * 0.45 * Math.max(0, ai.hx * -nx + ai.hz * -nz))
    ai.d += (ai.d - pl.d >= 0 ? 1 : -1) * Math.min(0.4, dvn * 0.05); ai.lat *= 0.3
    const rearIsPlayer = !side && fwd < 0
    this.contactDamage(rearIsPlayer ? pl : ai, rearIsPlayer ? ai : pl, dvn, side)
  }
  // ───────────── classement en direct
  classify() {
    const A = this.cars
    if (this.kind === 'race' && this.ctrl.red && this.ctrl.frozenOrder) {
      const rank = new Map(this.ctrl.frozenOrder.map((r, i) => [r, i]))
      const act = A.slice().sort((a, b) => (a.out ? 1 : 0) - (b.out ? 1 : 0) || (rank.get(a) ?? 99) - (rank.get(b) ?? 99))
      act.forEach((r, k) => {
        r.pos = k + 1
        const g = (r as Racer & { _fgap?: number })._fgap
        if (g !== undefined) r.gap = g
        r.int = k === 0 ? 0 : (act[k - 1].out || r.out ? NaN : r.gap - act[k - 1].gap)
      })
      return
    }
    if (this.kind === 'race') {
      // classement : distance parcourue ; une voiture arrivée est figée sur (tours, ordre d'arrivée)
      const sc = (r: Racer) => r.finished ? r.laps * this.L + (1e6 - r.finishT) * 1e-6 : r.dist
      const act = A.slice().sort((a, b) => (a.out ? 1 : 0) - (b.out ? 1 : 0) || (a.out && b.out ? b.dist - a.dist : sc(b) - sc(a)))
      act.forEach((r, k) => { r.pos = k + 1; r.int = k === 0 ? 0 : (act[k - 1].out || r.out ? NaN : r.gap - act[k - 1].gap) })
    } else {
      const act = A.slice().sort((a, b) => (isNaN(a.best) ? 1e9 : a.best) - (isNaN(b.best) ? 1e9 : b.best))
      const p1 = act[0].best
      act.forEach((r, k) => { r.pos = k + 1; r.gap = isNaN(r.best) ? NaN : r.best - p1; r.int = k === 0 || isNaN(r.best) ? NaN : r.best - act[k - 1].best })
    }
  }
  ordered() { return this.cars.slice().sort((a, b) => a.pos - b.pos) }
  leader() { return this.ordered()[0] }
}
const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 1, s: 0, d: 0, i: -1 }
const smp4 = { h: 0, nx: 0, ny: 1, nz: 0, type: 1, s: 0, d: 0, i: -1 }
const tunHit = { k: 0, t: 0, u: 0, l: 0, y: 0, slope: 0, tx: 0, tz: 0, wl: 0, wr: 0 }
