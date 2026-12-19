/** Réglages de performance des IA, à un seul endroit.
 *  Le paramètre aik permet uniquement de réduire le plafond du profil. */
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null
const env = ((globalThis as any).process?.env ?? {}) as Record<string, string | undefined>   // essais Node : AIK=…
const num = (k: string, d: number) => { const v = q?.has(k) ? Number(q.get(k)) : Number(env[k.toUpperCase()] ?? NaN); return Number.isFinite(v) && v > 0 ? v : d }
// Difficulty controls the driver. Never give the planner extra adhesion or power.
export const AI_SPREAD = 1
export const AI_BOOST_T = 1
export const physKFor = (base: number) => Math.min(1, num('aik', base))
export const AI_TEAM_SPREAD = 1
