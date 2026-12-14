/** Réglages de performance des IA, à un seul endroit.
 *  Surcharge de test dans l'URL : ?aispread=0.5&aiboost=1.02&aik=1.09 */
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null
const env = ((globalThis as any).process?.env ?? {}) as Record<string, string | undefined>   // essais Node : AIK=…
const num = (k: string, d: number) => { const v = q?.has(k) ? Number(q.get(k)) : Number(env[k.toUpperCase()] ?? NaN); return Number.isFinite(v) && v > 0 ? v : d }
/** part des écarts réels 2020 entre équipes / pilotes conservée (1 = écarts réels, 0 = plateau identique) */
export const AI_SPREAD = num('aispread', 0.4)
/** plateau plus rapide que les temps réels 2020 : temps de tour cible ÷ AI_BOOST_T */
export const AI_BOOST_T = num('aiboost', 1.05)
/** marge pilote des IA : multiple du profil de vitesse μ = 1 */
export const physKFor = (base: number) => num('aik', base)
/** part des écarts réels de VOITURE entre équipes conservée (puissance en ligne droite, reprise) : 1 = voitures 2020 réelles (Haas / Williams ≈ 2 s au tour de Mercedes),
 *  0 = voitures identiques. Réglage « tous de vrais pilotes de F1, durs à battre, écarts serrés » demandé par Baillo : 0,4 ; ?aiteam=1 pour comparer */
export const AI_TEAM_SPREAD = num('aiteam', 1)
