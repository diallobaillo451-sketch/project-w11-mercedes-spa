import { dryBlocks, skinCapacity } from './tread.ts'
/**
 * Pneus Pirelli P Zero / Cinturato 2020 (13") : formule magique normalisée + modèle d'état complet.
 *  - 5 composés secs C1–C5 (fenêtres de température P : Pirelli 2020 via motorsport.com) + intermédiaire et pluie.
 *  - Thermique 2 couches : surface (bande de roulement, réagit en ~1 s) et carcasse (≈ 30 s) ; 3 zones de surface
 *    (intérieur / milieu / extérieur) selon le carrossage et la charge latérale.
 *  - Pression à chaud = gaz parfait sur la température de carcasse ; optimum de pression (minimums Pirelli Spa P).
 *  - Dégradation : usure mécanique (abrasion ∝ puissance de glissement), dégradation thermique (surchauffe de surface),
 *    grainage (déchirement à froid, se résorbe en partie), cloquage (carcasse trop chaude, irréversible), plat (blocage),
 *    gommes ramassées (« pick-up »), saleté (sortie de piste), crevaison.
 * E = estimation calée sur des ordres de grandeur publics (Pirelli, F1 TV) ; non publié précisément.
 */
import { W11, type Compound } from './params.ts'
import type { TyreKind } from './env.ts'
const T = W11.tyre
let B = Math.tan(Math.PI / (2 * T.C)), BC = T.C // B dépend de C : recalculé si une autre classe de voiture (GT) change C
/** Formule magique normalisée : pic = 1 à s = 1. */
export function mf(s: number): number { if (T.C !== BC) { BC = T.C; B = Math.tan(Math.PI / (2 * T.C)) } return Math.sin(T.C * Math.atan(B * s)) }

/** Force combinée et dérivée longitudinale analytique. Le solveur implicite
 * utilise la pente au point de fonctionnement exact, aussi au passage de
 * zéro. Le dernier appel de chaque roue n'a pas besoin de la dérivée. */
export function combinedForce(out: Float64Array, omega: number, radius: number, vx: number,
  v0: number, sy: number, limit: number, needSlope: boolean) {
  if (T.C !== BC) { BC = T.C; B = Math.tan(Math.PI / (2 * T.C)) }
  const kap = (omega * radius - vx) / v0
  const sx = kap / T.kPeak, s2 = sx*sx + sy*sy
  out[2] = kap
  const scale = limit * T.muX
  if (s2 < 1e-16) {
    out[0] = scale * T.C * B * sx
    out[1] = -limit * T.C * B * sy
    return scale * T.C * B * radius / (v0 * T.kPeak)
  }
  const slip = Math.sqrt(s2), angle = T.C * Math.atan(B * slip)
  const ratio = Math.sin(angle) / slip
  out[0] = scale * ratio * sx
  out[1] = -limit * ratio * sy
  if (!needSlope) return 0
  const radial = T.C * B * Math.cos(angle) / (1 + B * B * s2)
  return scale * (radial * sx*sx + ratio * sy*sy) * radius / (s2 * v0 * T.kPeak)
}

/** Relative flexibility of the tread, distinct from the pressure-supported
 * carcass. Estimated, bounded tuning values, not manufacturer data.
 * A hot, deep soft tread shears further before building lateral force. */
const compliance:Record<Compound,number>={C1:-.045,C2:-.026,C3:0,C4:.023,C5:.038,I:.052,W:.08}
function treadFlex(ty:TyreState,c:Compound) {
  const [lo,hi]=T.window[c]
  const heat=Math.max(-1,Math.min(1,(ty.temp-(lo+hi)*.5)/48))
  const worn=Math.min(1,Math.max(0,ty.wear))
  return 1+(compliance[c]+.049*heat)*(1-.55*worn)-.057*worn
}

/** Vertical deformation as a fraction of free radius. Use the actual hot
 * pressure and retain the same load ceiling on player and hybrid cars. */
export function tyreDeflection(load:number,radius:number,front:boolean,ty:TyreState,c:Compound) {
  if(!(load>0 && radius>0))return 0
  const nominal=front ? T.pColdF : T.pColdR
  const pressure=Math.min(1.35,Math.max(.7,ty.pressure/(1.12*nominal)))
  const flex=W11.isGT?1:treadFlex(ty,c)
  const stiffness=(front?260000:288000)*(.36+.64*pressure)
  return Math.min(.085,load*(.58+.42*flex)/(stiffness*radius))
}

/** Pick up loose rubber only where the track simulation reports marbles.
 * Integrate per travelled metre. A wet or cold tyre retains less debris. */
export function collectRubber(ty:TyreState,c:Compound,density:number,water:number,speed:number,dt:number){
  if(density<=0 || speed<=1 || dt<=0)return
  const sticky=Math.min(1,Math.max(0,(ty.temp-T.window[c][0]+47)/61))
  const dry=1-.86*Math.min(1,Math.max(0,water/.6))
  const rate=Math.min(1,density)*Math.min(55,speed)*.0039*(.44+.78*sticky)*dry
  ty.pickup+=(1-ty.pickup)*(-Math.expm1(-rate*dt))
}

/** Longueur de relaxation (m). Une empreinte chargée s'allonge, une
 * carcasse plus gonflée réagit plus vite. Bornes estimées hors crevaison. */
export function relaxationLength(load: number, pressure: number, front: boolean,ty?:TyreState,c?:Compound) {
  const relativeLoad = load / (front ? T.fz0 : 1.25 * T.fz0)
  const relativePressure = pressure / (front ? T.pColdF : T.pColdR)
  const flex=ty && c?treadFlex(ty,c):1
  return T.relax * Math.min(1.24, Math.max(.83,flex*(
    1 + .115 * (relativeLoad - 1) / (1 + .4 * relativeLoad) + .36 * (1.08 - relativePressure))))
}

export interface TyreState {
  temp: number; core: number; wear: number; pressure: number; slipPower: number
  /** garage : pression à froid au-dessus du minimum Pirelli (psi) */
  pOff?: number
  /** températures de surface intérieur / milieu / extérieur (°C) */
  zones: [number, number, number]
  thermalDeg: number; graining: number; blister: number; flatSpot: number; pickup: number; dirt: number
  puncture: number // 0 intact → 1 à plat
  kind: TyreKind
}
export const kindOf = (c: Compound): TyreKind => c === 'I' ? 'inter' : c === 'W' ? 'wet' : 'slick'
export function newTyre(front: boolean, c: Compound = 'C4', blanket?: number): TyreState {
  const k = kindOf(c)
  const t = blanket ?? (k === 'slick' ? (front ? T.blanketF : T.blanketR) : k === 'inter' ? 60 : 60) // P 2020 : couvertures 100/80 °C slicks, 60 °C pluie/inter
  return { temp: t, core: t, wear: 0, pressure: front ? T.pColdF : T.pColdR, slipPower: 0, zones: [t, t, t], thermalDeg: 0, graining: 0, blister: 0, flatSpot: 0, pickup: 0, dirt: 0, puncture: 0, kind: k }
}
/** Thermique 2 couches (DOK-10) — constantes en °C/s, exposées pour l'étalonnage et les tests.
 *  surface : chauffée par la puissance de glissement (long. + lat.) et le roulement, refroidie par l'air (∝ √v) et l'eau,
 *  échange avec la carcasse ; carcasse : grosse inertie (≈ 70–90 s), chauffée par la surface, la flexion sous charge et la
 *  jante (freins), perd lentement vers l'air ambiant. L'adhérence suit la température « effective » (surface + carcasse) :
 *  une ligne droite refroidit la bande de roulement de quelques degrés sans faire retomber le pneu à froid. */
export const TH = {
  heat: 1.5,        // gain chaleur surface (× la puissance de glissement normalisée)
  roll: 0.0007,      // chauffe surface par roulement (fz·v)
  airBase: 0.012, airSpeed: 0.0062, // convection surface : (airBase + airSpeed·√v) (1/s)
  sc: 0.16,          // couplage surface ↔ carcasse vu de la surface (1/s)
  cs: 0.0125,        // couplage carcasse ← surface (1/s) : inertie ≈ 80 s
  flex: 0.00028,     // chauffe carcasse par flexion (fz·v)
  coreAir: 0.0024,   // perte carcasse → air (1/s, × (1 + v/90))
  rim: 0.00009,      // conduction jante ← disque (1/s) quand le frein est plus chaud que la carcasse
  effSurf: 0.55,     // température effective = 55 % surface + 45 % carcasse
}
/** Température qui pilote l'adhérence, l'usure thermique et l'affichage (°C). */
export const effTemp = (ty: { temp: number; core: number }) => TH.effSurf * ty.temp + (1 - TH.effSurf) * ty.core
/** Facteur d'adhérence selon la température effective / la fenêtre du composé.
 *  Froid : la gomme ne « mord » pas (−10 % à 25 °C sous la fenêtre, −28 % à 50 °C) ; surchauffe : la gomme se ramollit
 *  (−5 % à 15 °C au-dessus, −18 % à 30 °C). Bords de fenêtre adoucis (pas de marche). */
export function tempFactor(temp: number, c: Compound): number {
  const [lo, hi] = T.window[c]
  if (temp < lo) { const x = Math.min(1.4, (lo - temp) / 50); return Math.max(0.7, 1 - 0.28 * Math.pow(x, 1.5)) }
  if (temp > hi) { const x = (temp - hi) / 30; return Math.max(0.72, 1 - 0.15 * x * x - 0.03 * x) }
  return 1
}
/** μ de pic (sec, avant le multiplicateur de surface/eau). */
export function muPeak(fz: number, ty: TyreState, c: Compound, front: boolean): number {
  const load = Math.max(0.6, 1 - T.loadSens * (fz / (front ? T.fz0 : T.fz0 * 1.25) - 1)) // pneu AR plus large (405 vs 305 mm)
  const wearF = wearGrip(ty.wear)
  const po = ty.pOff ?? 0, pOpt = (front ? T.pColdF : T.pColdR) * 1.12 + po * 1.12
  // (E) +1 psi : bande de roulement plus bombée → empreinte plus petite, ≈ −0,7 % d'adhérence (mais carcasse plus froide)
  const pF = (1 - 0.012 * Math.abs(ty.pressure - pOpt)) * (1 - 0.007 * po)
  const state = (1 - 0.06 * ty.thermalDeg) * (1 - 0.08 * ty.graining) * (1 - 0.1 * ty.blister) * (1 - 0.02 * ty.flatSpot) * (1 - 0.05 * ty.pickup) * (1 - 0.2 * ty.dirt)
  const punct = 1 - 0.72 * ty.puncture
  return T.mu0 * load * tempFactor(effTemp(ty), c) * T.gripC[c] * wearF * pF * state * punct
}
/** Adhérence relative selon l'usure de la bande de roulement (0 neuf → 1 plus de gomme utile).
 *  Perte quasi linéaire tant qu'il reste de l'épaisseur (−7 % à 100 %), puis « falaise » au-delà de ≈ 62 % :
 *  la gomme amincie surchauffe et ne tient plus la charge (−17 % de plus). Au-delà de 100 % : toile, crevaison proche. */
export function wearGrip(w: number): number {
  const x = Math.max(0, Math.min(1.1, w)), c = Math.max(0, Math.min(1, (x - 0.62) / 0.38))
  return 1 - 0.07 * Math.min(1, x) - 0.17 * c * c * (3 - 2 * c) - (x > 1 ? (x - 1) * 1.5 : 0)
}
/** Usure : constantes du modèle (exposées pour l'étalonnage et les tests). k : par W de glissement ; p0 : puissance de
 *  glissement à partir de laquelle l'abrasion devient nettement super-linéaire (glisser fort use bien plus que glisser souvent). */
export const WEAR = { k: 3.2e-8, p0: 45_000, kerb: 1.7, off: 3.0, cold: 1.35, lockKappa: 0.55 }
/** contexte d'usure d'une roue ce pas-ci (vibreur, hors-piste, taux de glissement longitudinal, multiplicateur de séance) */
export interface WearCtx { mul: number; kerb: boolean; off: boolean; kappa: number; brakeT?: number }
const WCTX: WearCtx = { mul: 1, kerb: false, off: false, kappa: 0 }
/** Thermique et dégradation, pas de temps dt. slipPower (W) ; rolling = travail de déformation ; lat = force latérale signée
 *  (N, + vers l'extérieur de la voiture pour cette roue) ; camber (rad, négatif) ; locked = roue bloquée ; wet = film d'eau (mm). */
export function tyreThermal(ty: TyreState, slipPower: number, speed: number, airT: number, trackT: number, dt: number, c: Compound, front: boolean, rolling: number,
  lat = 0, camber = 0, locked = false, wet = 0, wc: WearCtx = WCTX) {
  ty.slipPower = slipPower
  const kind = ty.kind
  // l'eau refroidit fortement la bande de roulement (évaporation) : pneus pluie gardés au chaud par leur gomme tendre (E)
  const block = dryBlocks(kind, wet)
  const film = Math.max(0, Math.min(1, wet))
  const wetCool = (2.5 * Math.min(1, film / .12) + 6 * film) *
    (kind === 'slick' ? 1.3 : kind === 'inter' ? .75 : .64)
  // Tread blocks deform on a dry contact patch even in a straight line.
  const flexWork = rolling * (1 + .68 * block)
  const compoundHeat = c === 'C4' ? 1.025 : c === 'C2' ? .975 : c === 'C1' ? .95 : c === 'C5' ? 1.05 : 1
  const heat = compoundHeat * (slipPower * T.heatGain * 0.001 * TH.heat + flexWork * TH.roll) *
    (front ? T.frontHeat : 1) * (kind === 'slick' ? 1 : 1.16) * (1 - 0.035 * (ty.pOff ?? 0))
  const amb = airT * 0.55 + trackT * 0.45, v = Math.max(0, speed)
  const air = (TH.airBase + TH.airSpeed * Math.sqrt(v) + wetCool * 0.01) * (ty.temp - amb)
  // gomme amincie : moins de masse thermique → la surface chauffe plus vite (un pneu usé surchauffe, typique des fins de relais)
  ty.temp += (heat * 6 - air - (ty.temp - ty.core) * TH.sc) * dt / (T.heatCap * skinCapacity[c] * (1 - 0.35 * Math.min(1, ty.wear)))
  const rim = wc.brakeT !== undefined && wc.brakeT > ty.core ? (wc.brakeT - ty.core) * TH.rim : 0
  ty.core += ((ty.temp - ty.core) * TH.cs + flexWork * TH.flex * (front ? T.frontHeat : 1) + rim - TH.coreAir * (1 + v / 90) * (ty.core - amb) - wetCool * 0.0008 * (ty.core - amb)) * dt
  ty.temp = Math.max(amb - 5, Math.min(190, ty.temp)); ty.core = Math.max(amb - 5, Math.min(170, ty.core))
  // 3 zones : le carrossage négatif charge l'épaule intérieure en ligne droite ; l'appui latéral charge l'épaule extérieure
  const tilt = Math.max(-1, Math.min(1, -camber / 0.06 * 0.6 - lat / 9000))
  const te = effTemp(ty)
  // Répartir la chaleur, pas en créer. Une pression plus élevée sollicite
  // le centre. La dissymétrie disparaît à l'arrêt et diminue sous l'eau.
  const activity = Math.min(1, (flexWork + .016 * slipPower) / 230)
  const gradient = (6 + 4 * Math.min(1, slipPower / 50000)) * tilt * activity / (1 + wetCool * .09)
  const crown = (.7 + .32 * (ty.pOff ?? 0)) * activity
  for (let i = 0; i < 3; i++) {
    const delta = W11.isGT ? (i === 1 ? 2 : (1-i)*7*tilt) : (i === 1 ? 2*crown : (1-i)*gradient-crown)
    ty.zones[i] += (te + delta - ty.zones[i]) * Math.min(1, dt * 2)
  }
  const [lo, hi] = T.window[c]
  // usure mécanique (abrasion) ; × usure du composé ; carcasse cloquée et surchauffe l'accélèrent
  // abrasion super-linéaire en puissance de glissement : (P · (1 + √(P/p0))) — une glissade appuyée, un blocage ou un patinage
  // usent bien plus qu'une conduite propre au même rythme. Surface trop chaude (gomme ramollie) ou trop froide (déchirement),
  // vibreurs (arêtes) et hors-piste (gravier abrasif) l'accélèrent ; le multiplicateur de séance compresse la course (cf. RaceSim.wearScale).
  const sp = Math.max(0, slipPower), abr = sp * (1 + Math.min(1.2, Math.sqrt(sp / WEAR.p0)))
  const thermal = 1 + 0.6 * Math.max(0, te - hi) / 15 + (te < lo - 10 ? WEAR.cold - 1 : 0)
  const surf = (wc.kerb ? WEAR.kerb : 1) * (wc.off ? WEAR.off : 1)
  // basse vitesse (départ arrêté, sortie de gravier) : la puissance de glissement est surtout de la rotation à vide sur une
  // empreinte peu chargée (pas d'appui aéro) → beaucoup moins d'arrachement par joule qu'un dérapage à 200 km/h
  const vk = 0.3 + 0.7 * Math.min(1, Math.max(0, (speed - 8) / 30))
  ty.wear += (abr + block * rolling * 3) * dt * WEAR.k * T.wearC[c] * (front ? 1.15 : 1) * (1 + ty.blister) * thermal * surf * wc.mul * vk
  // dégradation thermique : surface au-dessus de la fenêtre (irréversible, lente)
  if (te > hi + 5) ty.thermalDeg = Math.min(1, ty.thermalDeg + (te - hi - 5) * 4e-4 * dt)
  // grainage : glissement important sur une surface froide (sous la fenêtre) ; se résorbe (« clean up ») dans la fenêtre
  if (te < lo - 8 && slipPower > 25_000) ty.graining = Math.min(1, ty.graining + (lo - 8 - te) / 40 * slipPower * 1.5e-7 * dt * T.grainC[c])
  else if (te > lo && slipPower < 40_000) ty.graining = Math.max(0, ty.graining - 0.004 * dt)
  // cloquage : carcasse trop chaude (> haut de fenêtre + 12 °C), irréversible
  if (ty.core > hi + 12) ty.blister = Math.min(1, ty.blister + (ty.core - hi - 12) * 1.2e-3 * dt)
  // plat : roue bloquée en glissement → la gomme s'use en un point (irréversible, vibrations)
  // blocage franc ou glissement longitudinal > 55 % au freinage : la gomme s'arrache en un point (irréversible, vibrations)
  const lockK = locked ? 1 : wc.kappa < -WEAR.lockKappa ? Math.min(1, (-wc.kappa - WEAR.lockKappa) / 0.3) : 0
  if (lockK > 0 && speed > 8) { const f = speed * 9e-4 * dt * T.wearC[c] * lockK * Math.max(1, wc.mul * 0.5); ty.flatSpot = Math.min(1, ty.flatSpot + f); ty.wear += f * 0.04 }
  ty.wear = Math.min(1.1, ty.wear)
  // pick-up et saleté se nettoient en roulant (plus vite si la gomme est chaude et glisse)
  if(ty.pickup>0) {
    const warm=Math.min(1,Math.max(0,(te-lo+20)/40))
    const clean=W11.isGT ? .004+sp*3e-8 : Math.min(v,80)*(.000057+.000069*warm)+sp*3e-8
    ty.pickup=Math.max(0,ty.pickup-dt*clean)
  }
  ty.dirt = Math.max(0, ty.dirt - dt * speed * 0.0009)
  // crevaison : la pression tombe en quelques secondes
  const cold = (front ? T.pColdF : T.pColdR) + (ty.pOff ?? 0)
  const tRef = kind === 'slick' ? (front ? T.blanketF : T.blanketR) : 60
  ty.pressure = Math.max(0, (cold + 14.7) * (ty.core + 273.15) / (tRef + 273.15) - 14.7) * (1 - ty.puncture)
  // jusqu'à la toile : la carcasse finit par céder (déterministe, pas d'aléa dans la physique)
  if (ty.wear > 1.05 && ty.puncture === 0) ty.puncture = 0.02
}
