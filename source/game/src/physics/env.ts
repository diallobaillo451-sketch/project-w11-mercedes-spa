import { filmGrip } from './tread.ts'
/**
 * État de la piste et météo (sans three.js → testable sous Node).
 *  - Gomme (« rubbering-in ») : chaque passage de pneu qui glisse dépose de la gomme sur la trajectoire ; trafic virtuel
 *    du plateau (19 autres voitures) en plus de la nôtre → la trajectoire gagne jusqu'à +3 % d'adhérence (E, ordre de
 *    grandeur cité par Pirelli / ingénieurs : 1 à 3 %, ~1–2 s/tour sur un week-end).
 *  - « Marbles » : petites boulettes de gomme rejetées hors trajectoire, proportionnelles à la gomme de la session :
 *    jusqu'à −22 % d'adhérence (E) et ramassage (« pick-up ») par les pneus qui roulent dessus.
 *  - Eau : film d'eau (mm) par case (s, d) : pluie − drainage − évaporation − passages (gerbes) → une trajectoire sèche
 *    se forme ; flaques aux points bas (bruit déterministe). Aquaplaning selon épaisseur, vitesse, largeur et capacité
 *    d'évacuation des rainures (Pirelli : pluie 85 L/s, intermédiaire 30 L/s par pneu à 300 km/h — P).
 *  - Températures air / piste (soleil, nuages, pluie) ; densité de l'air (pression à 400 m, humidité) ; vent + rafales.
 * P = publié, E = estimation.
 */
export type Weather = 'dry' | 'damp' | 'wet' | 'rain' | 'deluge'
export type TyreKind = 'slick' | 'inter' | 'wet'
export const WEATHER: Record<Weather, { rain: number; water: number; air: number; track: number; cloud: number; label: string }> = {
  //        pluie mm/h   film initial mm   air °C   piste °C   couverture
  dry:  { rain: 0, water: 0, air: 18, track: 27, cloud: 0.25, label: 'Sec' },      // E : qualif Spa 2020 ≈ 18 °C air / 25–30 °C piste
  damp: { rain: 0, water: 0.25, air: 15, track: 17, cloud: 0.8, label: 'Humide' },
  wet:  { rain: 3, water: 0.5, air: 13, track: 15, cloud: 0.95, label: 'Pluie légère' },
  rain: { rain: 9, water: 1.5, air: 12, track: 14, cloud: 1, label: 'Forte pluie' },
  // déluge (E) : orage tropical / Spa 2021, 25 mm/h ; rivières aux points bas, aquaplaning même en pneus pluie au-delà de ~280 km/h
  deluge: { rain: 25, water: 3.0, air: 11, track: 12, cloud: 1, label: 'Déluge' },
}
/** capacité d'évacuation d'eau par pneu à 300 km/h (L/s) : P pour pluie/inter (Pirelli 2017→2020), E pour le slick (pas de rainures) */
export const EVAC: Record<TyreKind, number> = { slick: 4, inter: 30, wet: 85 }

/** Vitesse (m/s) correspondant à une fraction d'aquaplanage donnée.
 * Inverse du calcul de TrackEnv.grip, en résolvant pour x = √v.
 * Sert uniquement à la planification. Les roues voient le vrai film local. */
export function drainageSpeed(kind: TyreKind, water: number, width: number, fraction: number) {
  if (water <= .05 || width <= 0) return Infinity
  const a = width * water / (1 + 1.5 * fraction)
  const b = EVAC[kind] / Math.sqrt(83.3)
  const x = (b + Math.sqrt(b*b + 6*a)) / (2*a)
  return x*x
}
const NB = 26, D0 = -9.75, DD = 0.75 // cases latérales de 0,75 m de −9,75 à +9,75 m
const SS = 8                           // cases longitudinales de 8 m
/** dimensions de la grille de piste (s, d), lues par le rendu (src/render/asphalt.ts) pour afficher gomme, eau et gravillons au bon endroit */
export const TRACK_GRID = { NB, D0, DD, SS } as const
const DRAIN = 0.0017                    // s⁻¹ : drainage du film par le dévers (E : équilibre ≈ 0,5 mm sous 3 mm/h, ≈ 1,5 mm sous 9 mm/h)
const TRAFFIC = 19                      // autres voitures (trafic virtuel du plateau)

export interface GripSample { mu: number; aqua: number; water: number; rubber: number; marbles: number }
export class TrackEnv {
  L: number; NS: number
  rubber: Float32Array; marbles: Float32Array; water: Float32Array; puddle: Float32Array
  /** dépôts d'herbe/terre ramenés en piste après une sortie (s'efface avec les passages) */
  dirt: Float32Array
  weather: Weather = 'dry'; rainRate = 0; cloud = 0.25; airT = 18; trackT = 27; trackTTarget = 27
  pressure = 96_600 // Pa : Spa ≈ 400 m d'altitude (P : altitude ; E : météo)
  humidity = 0.6
  wind = [0, 0, 0]; private gust = [0, 0]; windBase = [-2.2, 1.6] // E : vent dominant de sud-ouest ≈ 2,7 m/s
  lapsTraffic = 0
  private lineD: (s: number) => number
  private lineOffset: Float64Array
  private lineWeight: Float64Array
  private seed = 1
  constructor(length: number, lineD: (s: number) => number) {
    this.L = length; this.NS = Math.ceil(length / SS); this.lineD = lineD
    const n = this.NS * NB
    this.lineOffset = new Float64Array(this.NS).fill(NaN)
    this.lineWeight = new Float64Array(n)
    this.rubber = new Float32Array(n); this.marbles = new Float32Array(n); this.water = new Float32Array(n); this.puddle = new Float32Array(n); this.dirt = new Float32Array(n)
    // flaques : points bas pseudo-aléatoires mais stables (même piste à chaque session), plus fréquents près des bords
    for (let i = 0; i < this.NS; i++) for (let j = 0; j < NB; j++) {
      const h = hash(i * 0.37, j * 1.31), h2 = hash(Math.floor(i / 6) * 2.1, 7.7), edge = Math.abs(D0 + (j + 0.5) * DD) / 9
      this.puddle[i * NB + j] = 1 + 1.0 * Math.max(0, h2 - 0.72) / 0.28 * (0.5 + 0.5 * h) + 0.4 * edge * edge
    }
    this.setWeather('dry'); this.setEvolution(0.55)
  }
  idx(s: number, d: number) {
    let i = Math.floor((((s % this.L) + this.L) % this.L) / SS); if (i >= this.NS) i = this.NS - 1
    let j = Math.floor((d - D0) / DD); j = j < 0 ? 0 : j >= NB ? NB - 1 : j
    return i * NB + j
  }
  /** niveau de gomme de départ de la session (0 piste verte, 1 piste très gommée) ; marbles hors trajectoire en proportion */
  setEvolution(level: number) {
    for (let i = 0; i < this.NS; i++) {
      const ld = this.lineD(i * SS + SS / 2)
      for (let j = 0; j < NB; j++) {
        const d = D0 + (j + 0.5) * DD, off = Math.abs(d - ld)
        this.rubber[i * NB + j] = level * Math.exp(-(off * off) / (2 * 1.1 * 1.1))
        this.marbles[i * NB + j] = off > 2.4 && off < 7.5 ? level * 0.7 * Math.min(1, (off - 2.4) / 1.2) : 0
        this.dirt[i * NB + j] = 0
      }
    }
  }
  setWeather(w: Weather) {
    const W = WEATHER[w]; this.weather = w; this.rainRate = W.rain; this.cloud = W.cloud; this.airT = W.air; this.trackT = this.trackTTarget = W.track
    for (let k = 0; k < this.water.length; k++) this.water[k] = W.water * (W.water > 0 ? this.puddle[k] : 0)
    // la pluie lave la gomme et disperse les marbles
    if (w === 'wet' || w === 'rain' || w === 'deluge') for (let k = 0; k < this.rubber.length; k++) { this.rubber[k] *= 0.6; this.marbles[k] *= 0.3 }
    this.wetness = this.lineWater()   // lu tout de suite (choix des gommes au départ), sans attendre la première mise à jour
  }
  /** film d'eau moyen sur la trajectoire */
  lineWater() {
    let ws = 0, n = 0
    for (let i = 0; i < this.NS; i++) { const ld = this.lineD(i * SS + SS / 2), j = Math.max(0, Math.min(NB - 1, Math.floor((ld - D0) / DD))); ws += this.water[i * NB + j]; n++ }
    return n ? ws / n : 0
  }
  /** Repart d'un vent et d'un bruit reproductibles pour une nouvelle démo. */
  resetWind() {
    this.gust[0] = 0; this.gust[1] = 0
    this.wind[0] = this.windBase[0]; this.wind[1] = 0; this.wind[2] = this.windBase[1]
    this.seed = 1; this.lapsTraffic = 0
  }
  /** la pluie arrive ou s'en va : le film d'eau rejoint la cible sans saut (k ≈ 0,02 à 0,08 par pas de 0,1 s) */
  approach(target: Weather, k: number) {
    const W = WEATHER[target]
    this.weather = target
    this.rainRate += (W.rain - this.rainRate) * k
    this.cloud += (W.cloud - this.cloud) * k
    this.airT += (W.air - this.airT) * k
    this.trackTTarget += (W.track - this.trackTTarget) * k
    for (let i = 0; i < this.water.length; i++) {
      const dest = W.water > 0 ? W.water * this.puddle[i] : 0
      this.water[i] += (dest - this.water[i]) * k
    }
    if ((target === 'wet' || target === 'rain' || target === 'deluge') && k > 0.2) for (let i = 0; i < this.rubber.length; i++) { this.rubber[i] *= 1 - 0.02 * k; this.marbles[i] *= 1 - 0.04 * k }
  }
  /** film d'eau moyen à la trajectoire (pour l'affichage, l'audio, les gerbes) */
  wetness = 0
  /** densité de l'air (kg/m³) : gaz parfait avec vapeur d'eau (formule de Tetens), P/(R·T) */
  get rho() {
    const T = this.airT + 273.15, ps = 610.78 * Math.exp(17.27 * this.airT / (this.airT + 237.3)), pv = this.humidity * ps
    return (this.pressure - pv) / (287.05 * T) + pv / (461.5 * T)
  }
  /** Adhérence de la surface pour un pneu (multiplicateur du μ sec), aquaplaning compris. */
  grip(s: number, d: number, speed: number, kind: TyreKind, width: number, out: GripSample): GripSample {
    const k = this.idx(s, d), w = this.water[k], r = this.rubber[k], m = this.marbles[k], dirt = this.dirt[k]
    // sec : gomme +3 % max ; marbles −22 % max ; terre −30 % max (E)
    let mu = (1 + 0.03 * r) * (1 - 0.22 * m) * (1 - 0.3 * Math.min(1, dirt))
    // mouillé : adhérence du composé selon le film d'eau (E, calé sur les écarts de temps au tour pluie/sec ≈ 12–20 %)
    const wf = Math.min(1, w / 0.6)
    // slicks : fenêtre de température de piste (≈ 25–48 °C) ; piste froide ou brûlante = un peu moins de grip (phase 16)
    mu *= filmGrip(kind, w)
    if (kind === 'slick') mu *= Math.max(0.94, 1 - 0.0025 * Math.max(0, 25 - this.trackT) - 0.0015 * Math.max(0, this.trackT - 48))
    // trajectoire gommée mouillée : plus glissante (la gomme lisse ne draine pas)
    mu *= 1 - 0.07 * r * wf
    // aquaplaning : débit à chasser D = largeur × vitesse × épaisseur ; capacité des rainures C(v) = C300·√(v/83,3)
    let aqua = 0
    if (w > 0.05 && speed > 5) {
      const D = width * speed * w // L/s (m × m/s × mm = L/s)
      const C = EVAC[kind] * Math.sqrt(speed / 83.3) + 1.5
      aqua = Math.max(0, Math.min(1, (D / C - 1) / 1.5))
      mu *= 1 - 0.85 * aqua
    }
    out.mu = mu; out.aqua = aqua; out.water = w; out.rubber = r; out.marbles = m
    return out
  }
  /** passage d'un pneu : dépôt de gomme selon la puissance de glissement, l'eau chassée, la terre balayée */
  pass(s: number, d: number, slipPower: number, speed: number, dt: number, worn: number) {
    const k = this.idx(s, d)
    const hot = 0.6 + 0.4 * Math.min(1.5, this.trackT / 30)
    this.rubber[k] = Math.min(1, this.rubber[k] + slipPower * 2.2e-9 * hot * dt * (this.water[k] > 0.3 ? 0.2 : 1))
    if (worn > 0.3 && this.rnd() < dt * 0.4) { const j = this.idx(s, d + (this.rnd() < 0.5 ? -3 : 3)); this.marbles[j] = Math.min(1, this.marbles[j] + 0.01) }
    if (speed > 10) { this.water[k] *= 1 - Math.min(0.5, dt * 0.25); this.dirt[k] *= 1 - Math.min(0.5, dt * 0.6) }
  }
  /** sortie dans l'herbe / le gravier : terre ramenée sur la piste à l'endroit du retour */
  dropDirt(s: number, d: number, amount: number) {
    for (let a = -2; a <= 2; a++) { const k = this.idx(s + a * SS, d); this.dirt[k] = Math.min(1, this.dirt[k] + amount * (1 - Math.abs(a) * 0.3)) }
  }
  /** Évolution : pluie, drainage, évaporation, trafic virtuel (gomme + trajectoire qui sèche), température, rafales. */
  update(dt: number, lapTime = 106) {
    // température de piste : soleil (1 − nuages) chauffe, pluie refroidit (E)
    this.trackT += (this.trackTTarget - this.trackT) * Math.min(1, dt / 300)
    const evap = (0.00012 + 0.00025 * (1 - this.cloud)) * Math.max(0.3, this.trackT / 25)
    const rain = this.rainRate / 3600
    const pass = TRAFFIC * dt / lapTime // passages virtuels par case de trajectoire
    let wsum = 0, wn = 0
    for (let i = 0; i < this.NS; i++) {
      const ld = this.lineD(i * SS + SS / 2), jl = Math.max(0, Math.min(NB - 1, Math.floor((ld - D0) / DD))), rl = this.rubber[i * NB + jl]
      // Rebuild only rows affected by a new racing line. Same precision and
      // same order of updates for rubber, drainage, marbles and gusts.
      if (this.lineOffset[i] !== ld) {
        this.lineOffset[i] = ld
        for (let j = 0; j < NB; j++) {
          const d = D0 + (j + .5) * DD - ld
          this.lineWeight[i * NB + j] = Math.exp(-(d * d) / 2)
        }
      }
      for (let j = 0; j < NB; j++) {
        const k = i * NB + j, off = Math.abs(D0 + (j + 0.5) * DD - ld), onLine = this.lineWeight[k]
        let w = this.water[k]
        w += (rain * this.puddle[k] - DRAIN * w - (w > 0 ? evap : 0)) * dt
        w -= w * 0.012 * pass * onLine // gerbes du plateau : la trajectoire sèche en premier
        this.water[k] = w > 0 ? w : 0
        if (w < 0.2) this.rubber[k] = Math.min(1, this.rubber[k] + 0.0035 * pass * onLine)
        else this.rubber[k] *= 1 - 0.00002 * dt * w // la pluie lave lentement la gomme
        if (off > 2.4 && off < 7.5 && w < 0.2) this.marbles[k] = Math.min(1, this.marbles[k] + 0.0012 * pass * rl)
        this.dirt[k] *= 1 - 0.002 * pass * onLine
        if (onLine > 0.6) { wsum += this.water[k]; wn++ }
      }
    }
    this.wetness = wn ? wsum / wn : 0
    this.lapsTraffic += pass
    // rafales : processus d'Ornstein-Uhlenbeck (σ ≈ 1,6 m/s, τ ≈ 5 s, E)
    const tau = 5, sig = 1.6
    for (let a = 0; a < 2; a++) this.gust[a] += (-this.gust[a] / tau) * dt + sig * Math.sqrt(2 * dt / tau) * gauss(this)
    this.wind[0] = this.windBase[0] + this.gust[0]; this.wind[2] = this.windBase[1] + this.gust[1]
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647 }
}
function smooth(x: number) { return x * x * (3 - 2 * x) }
function hash(x: number, y: number) { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h) }
function gauss(e: TrackEnv) { const u = Math.max(1e-9, e.rnd()), v = e.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) }
