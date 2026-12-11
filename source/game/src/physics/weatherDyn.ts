/**
 * Météo dynamique (phase 16) — sans three.js, testable sous Node.
 * Un « directeur » tire au départ de la séance un scénario réaliste selon le climat du circuit, puis pilote EN CONTINU les grandeurs
 * de TrackEnv (couverture nuageuse, intensité de pluie mm/h, températures air / piste). L'eau sur la piste n'est jamais imposée :
 * elle vient de la physique de TrackEnv.update (pluie × flaques − drainage − évaporation − passages du plateau) → la trajectoire
 * sèche d'abord, les flaques rétrécissent, le hors-trajectoire reste humide.
 *
 * Phases : soleil → chaleur (piste qui chauffe) → nuages (ombres) → pluie (bruine / averse / déluge, montée et baisse progressives)
 *          → accalmie → soleil et séchage. Sans pluie tirée : soleil, passages nuageux, chaleur.
 * Climat (E, d'après les statistiques des GP) : Bahreïn, Yas quasi jamais ; Spa, Silverstone, Interlagos, Nürburgring, Sepang,
 * Shanghai, Hungaroring possible ; Marina Bay : orages tropicaux courts et violents ; autres : rare.
 * URL : ?wx=fixed (météo fixe) | dyn | sun | heat | clouds | drizzle | shower | storm | deluge | drying   ?wxspeed=<×> (accélère le temps)
 *       ?wxseed=<n> (tirage reproductible) ?wxdbg=1 (journal des phases dans la console)
 */
import type { TrackEnv } from './env.ts'

export type WxScenario = 'sun' | 'heat' | 'clouds' | 'drizzle' | 'shower' | 'storm' | 'deluge' | 'drying'
export interface Climate { rainP: number; storm: number; heat: number; air: number; drizzle: number }
/** rainP : probabilité d'une pluie pendant une course ; storm : part des pluies qui tournent à l'orage/déluge ; heat : °C d'air en plus au
 *  plein soleil (base 18 °C) ; drizzle : part des pluies qui restent une bruine */
export const CLIMATE: Record<string, Climate> = {
  bahrain: { rainP: 0.01, storm: 0, heat: 10, air: 0, drizzle: 0.9 }, yas: { rainP: 0.01, storm: 0, heat: 10, air: 0, drizzle: 0.9 },
  spa: { rainP: 0.45, storm: 0.15, heat: 0, air: -2, drizzle: 0.35 }, silverstone: { rainP: 0.35, storm: 0.08, heat: 2, air: 0, drizzle: 0.45 },
  interlagos: { rainP: 0.4, storm: 0.3, heat: 6, air: 2, drizzle: 0.25 }, nurburgring: { rainP: 0.4, storm: 0.1, heat: 0, air: -5, drizzle: 0.45 },
  sepang: { rainP: 0.45, storm: 0.45, heat: 13, air: 0, drizzle: 0.1 }, shanghai: { rainP: 0.3, storm: 0.1, heat: 2, air: 0, drizzle: 0.4 },
  montreal: { rainP: 0.3, storm: 0.35, heat: 6, air: 2, drizzle: 0.3 }, magnycours: { rainP: 0.3, storm: 0.2, heat: 5, air: 0, drizzle: 0.45 },   // Canada : averses orageuses de juin ; Nièvre : pluie fine
  hungaroring: { rainP: 0.25, storm: 0.25, heat: 10, air: 0, drizzle: 0.3 }, marina: { rainP: 0.35, storm: 0.75, heat: 12, air: 0, drizzle: 0.05 },
}
const RARE: Climate = { rainP: 0.07, storm: 0.1, heat: 5, air: 0, drizzle: 0.5 }
export const climateOf = (id: string) => CLIMATE[id] ?? RARE

/** clé du scénario : t (s de séance), couverture 0–1, pluie mm/h, soleil 0–1 (chauffe de la piste) */
interface Key { t: number; cloud: number; rain: number }
export interface WxPhase { t: number; name: string }

/** mulberry32 : bien réparti dès le premier tirage, même pour une petite graine */
class Rng { s: number; constructor(s: number) { this.s = (s * 2654435761) >>> 0 } next() { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const sm = (x: number) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)

export class WeatherDirector {
  readonly keys: Key[] = []
  readonly phases: WxPhase[] = []
  readonly scenario: WxScenario
  readonly climate: Climate
  t = 0
  speed: number
  private dbg: boolean
  private lastPhase = -1
  /** valeurs pilotées (lisibles par le rendu, la radio, l'IA) */
  cloud = 0.2; rain = 0
  /** pluie attendue dans ~horizon s (mm/h), pour l'IA et l'ingénieur */
  readonly duration: number
  constructor(circuitId: string, duration: number, opts: { scenario?: WxScenario | null; seed?: number; speed?: number; night?: boolean; dbg?: boolean } = {}) {
    this.climate = climateOf(circuitId); this.speed = opts.speed ?? 1; this.dbg = !!opts.dbg
    const R = new Rng(opts.seed ?? (Date.now() & 0x7fffffff)), C = this.climate, D = Math.max(300, duration); this.duration = D
    let sc = opts.scenario ?? null
    if (!sc) {
      const u = R.next()
      if (u < C.rainP) { const v = R.next(); sc = v < C.storm ? (circuitId === 'marina' || R.next() < 0.5 ? 'storm' : 'deluge') : v < C.storm + (1 - C.storm) * C.drizzle ? 'drizzle' : 'shower' }
      else sc = R.next() < 0.45 ? 'clouds' : C.heat >= 8 || R.next() < 0.5 ? 'heat' : 'sun'
    }
    this.scenario = sc
    const K = (f: number, cloud: number, rain: number, name?: string) => { this.keys.push({ t: f * D, cloud, rain }); if (name) this.phases.push({ t: f * D, name }) }
    const j = () => (R.next() - 0.5) * 0.06
    switch (sc) {
      case 'sun': K(0, 0.12, 0, 'soleil'); K(0.5, 0.2, 0); K(1, 0.15, 0); break
      case 'heat': K(0, 0.08, 0, 'soleil'); K(0.3, 0.05, 0, 'chaleur'); K(1, 0.1, 0); break
      case 'clouds': K(0, 0.15, 0, 'soleil'); K(0.25 + j(), 0.2, 0); K(0.4 + j(), 0.62, 0, 'nuages'); K(0.7, 0.7, 0); K(0.85, 0.35, 0, 'éclaircies'); K(1, 0.25, 0); break
      case 'drizzle': K(0, 0.15, 0, 'soleil'); K(0.2 + j(), 0.3, 0, 'chaleur'); K(0.32 + j(), 0.85, 0, 'nuages'); K(0.4, 0.95, 1.6, 'bruine'); K(0.55 + j(), 0.95, 2.2); K(0.62, 0.8, 0, 'accalmie'); K(0.75, 0.4, 0, 'séchage'); K(1, 0.2, 0); break
      case 'shower': K(0, 0.15, 0, 'soleil'); K(0.18 + j(), 0.25, 0, 'chaleur'); K(0.3 + j(), 0.85, 0, 'nuages'); K(0.36, 1, 2, 'bruine'); K(0.42, 1, 8, 'averse'); K(0.52 + j(), 1, 9); K(0.58, 0.95, 1.5); K(0.62, 0.8, 0, 'accalmie'); K(0.72, 0.4, 0, 'séchage'); K(1, 0.2, 0); break
      case 'storm': // orage tropical (Marina Bay, Sepang) : ciel qui se ferme vite, déluge bref, retour au calme rapide
        K(0, 0.2, 0, 'soleil'); K(0.3 + j(), 0.35, 0, 'chaleur'); K(0.4, 0.95, 0, 'nuages'); K(0.43, 1, 6, 'averse'); K(0.46, 1, 24, 'déluge'); K(0.52 + j(), 1, 22); K(0.56, 1, 4, 'averse'); K(0.6, 0.85, 0, 'accalmie'); K(0.7, 0.45, 0, 'séchage'); K(1, 0.25, 0); break
      case 'deluge': K(0, 0.2, 0, 'soleil'); K(0.22 + j(), 0.8, 0, 'nuages'); K(0.3, 1, 3, 'bruine'); K(0.36, 1, 10, 'averse'); K(0.42, 1, 25, 'déluge'); K(0.55, 1, 20); K(0.62, 1, 6, 'averse'); K(0.7, 0.9, 0.5, 'accalmie'); K(0.8, 0.5, 0, 'séchage'); K(1, 0.3, 0); break
      case 'drying': K(0, 1, 6, 'averse'); K(0.08, 0.95, 1.5, 'bruine'); K(0.15, 0.8, 0, 'accalmie'); K(0.3, 0.45, 0, 'séchage'); K(1, 0.15, 0, 'soleil'); break
    }
    this.keys.sort((a, b) => a.t - b.t)
    const k0 = this.keys[0]; this.cloud = k0.cloud; this.rain = k0.rain
  }
  /** valeur interpolée (lissée, sans saut) au temps t */
  sample(t: number) {
    const K = this.keys; if (t <= K[0].t) return K[0]
    for (let i = 1; i < K.length; i++) if (t < K[i].t) { const a = K[i - 1], b = K[i], f = sm((t - a.t) / Math.max(1e-6, b.t - a.t)); return { t, cloud: a.cloud + (b.cloud - a.cloud) * f, rain: a.rain + (b.rain - a.rain) * f } }
    return K[K.length - 1]
  }
  /** pluie maximale attendue sur [t, t + horizon] (mm/h) */
  forecastRain(horizon: number) { let m = 0; for (let k = 0; k <= 8; k++) m = Math.max(m, this.sample(this.t + horizon * k / 8).rain); return m }
  phaseName() { let n = this.phases[0]?.name ?? ''; for (const p of this.phases) if (p.t <= this.t) n = p.name; return n }
  /** avance de dt (s de jeu) et pousse les grandeurs dans TrackEnv (appelé à 10 Hz) */
  apply(env: TrackEnv, dt: number, night = false) {
    this.t += dt * this.speed
    const s = this.sample(this.t); this.cloud = s.cloud; this.rain = s.rain
    env.cloud = s.cloud; env.rainRate = s.rain
    const C = this.climate, sun = night ? 0 : (1 - s.cloud) * (1 - Math.min(1, s.rain / 2))
    // air : base 18 °C + chaleur du climat au soleil, −6 °C sous la pluie ; piste : air + rayonnement (jusqu'à +22 °C au plein soleil), refroidie par l'eau
    env.airT = 18 + C.air + C.heat * (0.4 + 0.6 * sun) - 6 * Math.min(1, s.rain / 8)
    env.trackTTarget = env.airT + 22 * sun * (night ? 0 : 1) + 3 - 5 * Math.min(1, env.wetness / 0.5)
    env.humidity = 0.55 + 0.4 * Math.min(1, s.cloud * 0.6 + s.rain / 6)
    if (this.dbg) { const i = this.phases.filter(p => p.t <= this.t).length - 1; if (i !== this.lastPhase) { this.lastPhase = i; console.log('[météo]', this.scenario, Math.round(this.t) + ' s', this.phases[i]?.name, 'nuages', s.cloud.toFixed(2), 'pluie', s.rain.toFixed(1)) } }
  }
}

/** lecture des paramètres d'URL (mode, scénario forcé, accélération, graine) */
export function wxParams(q: URLSearchParams | null) {
  const w = q?.get('wx') ?? null, sp = Number(q?.get('wxspeed') ?? 1), seed = q?.get('wxseed')
  const SC = ['sun', 'heat', 'clouds', 'drizzle', 'shower', 'storm', 'deluge', 'drying']
  return { mode: w === 'fixed' ? 'fixed' as const : w ? 'dynamic' as const : null, scenario: (w && SC.includes(w) ? w : null) as WxScenario | null,
    speed: Number.isFinite(sp) && sp > 0 ? sp : 1, seed: seed ? Number(seed) : undefined, dbg: q?.get('wxdbg') === '1',
    /** ?wxt=0.45 : démarre la séquence à 45 % (eau et température de piste pré-calculées jusque-là) — captures, tests */
    t0: q?.get('wxt') ? Math.max(0, Math.min(1, Number(q.get('wxt')))) || 0 : 0 }
}
