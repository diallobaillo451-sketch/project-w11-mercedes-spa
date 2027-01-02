/** Scénarios de course « vraie F1 », rares mais possibles, tous paramétrables (et coupables) :
 *  - accrochage au départ / au 1er virage (une voiture en tête-à-queue, sa voisine abîmée ; sévère = abandon → safety car),
 *  - safety car et VSC aléatoires (débris, voiture arrêtée) : regroupement du peloton et règles de base gérés par RaceControl,
 *  - erreurs / sorties de piste des pilotes (multiplicateur de la fréquence de base).
 *  Les batailles roue contre roue, les undercuts et les freinages tardifs sont déjà dans sim.ts (tactics / strategy) : leur nombre est mesuré
 *  par tests/_ai_pace.ts.
 *  Réglages : option `scenarios` de RaceSim, ou URL ?scn=off|real|chaos , ?scnstart=0.12 ?scnsevere=0.3 ?scnsc=0.12 ?scnvsc=0.08 ?scnerr=1
 *  (Node : SCN=…, SCNSTART=…). Tirages faits avec un générateur à part de la graine : activer / couper les scénarios ne change pas le reste de la course. */
export interface Scenarios {
  /** probabilité d'un accrochage au départ / 1er virage (par course) */ startIncident: number
  /** part de ces accrochages qui sont graves (abandon, safety car) */ startSevere: number
  /** probabilité d'une safety car aléatoire (par course) */ randomSC: number
  /** probabilité d'une VSC aléatoire (par course) */ randomVSC: number
  /** multiplicateur de la fréquence des erreurs / blocages de roues / sorties */ errorMult: number
}
export const SCN_OFF: Scenarios = { startIncident: 0, startSevere: 0, randomSC: 0, randomVSC: 0, errorMult: 1 }
export const SCN_REAL: Scenarios = { startIncident: 0.14, startSevere: 0.3, randomSC: 0.12, randomVSC: 0.08, errorMult: 1 }
/** banc d'essai : tout se produit à chaque course */
export const SCN_CHAOS: Scenarios = { startIncident: 1, startSevere: 0.5, randomSC: 1, randomVSC: 1, errorMult: 2.5 }
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null
const env = ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}) as Record<string, string | undefined>
const get = (k: string) => q?.get(k) ?? env[k.toUpperCase()] ?? null
export function scenariosFromEnv(base: Scenarios = SCN_REAL): Scenarios {
  const m = get('scn'); const b = m === 'off' ? SCN_OFF : m === 'chaos' ? SCN_CHAOS : base
  const n = (k: string, d: number) => { const v = get(k); return v !== null && Number.isFinite(+v) ? +v : d }
  return { startIncident: n('scnstart', b.startIncident), startSevere: n('scnsevere', b.startSevere), randomSC: n('scnsc', b.randomSC), randomVSC: n('scnvsc', b.randomVSC), errorMult: n('scnerr', b.errorMult) }
}
/** plan tiré une fois par course */
export interface ScnPlan { start: { at: number; pair: number; severe: boolean; done: boolean } | null; sc: { lapFrac: number; done: boolean } | null; vsc: { lapFrac: number; done: boolean } | null }
export function planScenarios(s: Scenarios, rng: { next(): number }, laps: number): ScnPlan {
  const hit = (p: number) => rng.next() < p
  const st = hit(s.startIncident) ? { at: 6 + rng.next() * 14, pair: 2 + Math.floor(rng.next() * 12), severe: hit(s.startSevere), done: false } : null
  // Convert the full-race chance into a hazard over the actual race distance.
  const risk = (p:number) => 1 - (1 - Math.min(1,Math.max(0,p))) ** Math.min(1,laps/44)
  const sc = laps >= 5 && hit(risk(s.randomSC)) ? { lapFrac: 0.15 + rng.next() * 0.55, done: false } : null
  const vsc = laps >= 5 && hit(risk(s.randomVSC)) ? { lapFrac: 0.15 + rng.next() * 0.6, done: false } : null
  return { start: st, sc, vsc }
}
