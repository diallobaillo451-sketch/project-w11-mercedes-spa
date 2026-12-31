/** Réglages de performance des IA, à un seul endroit.
 *  Surcharge de test dans l'URL : ?aigrip=1&aik=1.12&aispread=0.5&aiboost=1
 *
 *  Difficulté = part de la limite réelle de la voiture (adhérence utilisée), pas un élastique.
 *  100 et 110 = 100 % de ce que le modèle physique tient sans bonus d'adhérence.
 *  110 (légende) garde ce rythme et resserre la régularité / la science de course. */
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null
const num = (k: string, d: number) => { const v = q ? Number(q.get(k)) : NaN; return Number.isFinite(v) && v > 0 ? v : d }

/** Plus de bonus d'adhérence : la difficulté max doit rester dans la limite réelle de la voiture. */
export const AI_GRIP = num('aigrip', 1)
/** part des écarts réels 2020 entre équipes / pilotes conservée (1 = écarts réels, 0 = plateau identique) */
export const AI_SPREAD = num('aispread', 0.55)
/** conservé pour compatibilité d'URL ; le rythme vient maintenant de la limite physique, plus d'un boost des temps 2020 */
export const AI_BOOST_T = num('aiboost', 1)

/** multiple du profil de ligne que le pilote de référence tient à Spa sans sortir (mesuré : 1,13 → 1:39,6 ; 1,12 laisse une marge course) */
export const LIMIT_PACE = num('aik', 1.12)

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)

/** 0 = plancher du menu (40), 1 = limite réelle (100 et au-dessus) */
export function skillOf(difficulty: number) {
  return clamp((difficulty - 40) / 60, 0, 1)
}

/** fraction d'adhérence utilisée : 40 → 0,78 ; 85 → 0,945 ; 100+ → 1 */
export function gripUse(difficulty: number) {
  return 0.78 + 0.22 * skillOf(difficulty)
}

/** échelle de vitesse envoyée par la simulation : 40 → 0,86 ; 85 → 0,96 ; 100+ → 1 */
export function paceScale(difficulty: number) {
  return 0.86 + 0.14 * skillOf(difficulty)
}

/** marge pilote des IA : multiple du profil de vitesse μ = 1. Le profil μ = 1 est déjà proche de la limite ;
 *  on ne le multiplie que légèrement, le pilote physique ne tient pas un profil fantaisiste. */
export const physKFor = (base: number) => num('aik', Math.min(1.045, Math.max(1.0, base * 0.98)))

/** erreurs : 40 → fréquentes, 100+ → rares */
export function mistakeScale(difficulty: number) {
  return 1.65 - 1.35 * skillOf(difficulty)
}
