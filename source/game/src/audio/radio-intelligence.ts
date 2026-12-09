/** Outils déterministes pour les comptes rendus de l'ingénieur : aucune donnée n'est inventée. */
import type { SessionKind } from '../core/session.ts'

export type RadioMode = SessionKind
export type SectorGrade = 'improved' | 'on-target' | 'lost'
export interface SectorReport { sector: number; delta: number; grade: SectorGrade; script: string; text: string }
export interface LapReport { grade: 'personal-best' | 'improved' | 'steady' | 'lost'; script: string; text: string; delta: number | null }

const MODE_LABEL: Record<RadioMode, string> = {
  practice: 'Essais', qualifying: 'Qualification', race: 'Course', timetrial: 'Contre-la-montre',
}
const signed = (seconds: number) => `${seconds > 0 ? '+' : seconds < 0 ? '−' : ''}${Math.abs(seconds).toFixed(2)} s`

/** Compare toujours un secteur à une référence valide du même pilote, jamais au delta global du tour. */
export function assessSector(sector: number, elapsed: number, reference: number, mode: RadioMode): SectorReport | null {
  if (!Number.isInteger(sector) || sector < 1 || sector > 3 || !Number.isFinite(elapsed) || elapsed <= 0 || !Number.isFinite(reference) || reference <= 0) return null
  const delta = elapsed - reference
  const grade: SectorGrade = delta < -0.12 ? 'improved' : delta > 0.25 ? 'lost' : 'on-target'
  const comparison = `${signed(delta)} par rapport à ta meilleure référence`
  const note = grade === 'improved' ? 'Très bon passage, continue.' : grade === 'lost' ? 'On reprend du temps sur la sortie suivante.' : 'Tu restes dans ta référence, rien d’alarmant.'
  return {
    sector, delta, grade,
    script: grade === 'improved' ? 'script_sector_fast' : grade === 'lost' ? 'script_sector_loss' : '',
    text: `${MODE_LABEL[mode]} · secteur ${sector} : ${comparison}. ${note}`,
  }
}

/** Classe un tour par rapport au dernier tour valide, sans confondre une référence personnelle avec le tour précédent. */
export function assessLap(current: number, previousValid: number | null, isPersonalBest: boolean, mode: RadioMode): LapReport | null {
  if (!Number.isFinite(current) || current <= 0) return null
  const label = MODE_LABEL[mode]
  if (isPersonalBest) return { grade: 'personal-best', script: 'script_lap_best', text: `${label} · nouveau meilleur tour personnel : ${current.toFixed(3)} s.`, delta: previousValid == null ? null : current - previousValid }
  if (previousValid == null || !Number.isFinite(previousValid) || previousValid <= 0) return { grade: 'steady', script: 'script_lap_complete', text: `${label} · tour valide en ${current.toFixed(3)} s. On a une première référence.`, delta: null }
  const delta = current - previousValid
  if (delta < -0.25) return { grade: 'improved', script: 'script_lap_improve', text: `${label} · ${signed(delta)} sur le tour valide précédent. Tu progresses.`, delta }
  if (delta > 0.75) return { grade: 'lost', script: 'script_lap_loss', text: `${label} · ${signed(delta)} sur le tour valide précédent. On cherche où le temps est parti.`, delta }
  return { grade: 'steady', script: 'script_lap_complete', text: `${label} · tour régulier, ${signed(delta)} sur le précédent.`, delta }
}

export function wheelLocation(index: number): string | null {
  return ['avant gauche', 'avant droite', 'arrière gauche', 'arrière droite'][index] ?? null
}

/** Consigne rouge prudente, que l'incident vienne de la voiture du joueur ou d'un autre pilote. */
export function redFlagGuidance(causedByOwnDamage: boolean): string {
  return causedByOwnDamage
    ? 'Drapeau rouge après les dégâts sur ta voiture. Ralentis et immobilise-toi dans un endroit sûr. Ne rejoins la voie des stands que si elle est clairement ouverte et sans danger.'
    : 'Drapeau rouge. Ralentis et immobilise-toi en sécurité en suivant les commissaires. Ne rejoins pas la voie des stands tant qu’elle n’est pas clairement ouverte.'
}

export function punctureGuidance(location: string, detached = false): string {
  return detached
    ? `Roue manquante à l’${location}. Ralentis immédiatement et arrête-toi dans un endroit sûr; ne force pas jusqu’au stand.`
    : `Crevaison à l’${location}. Évite les changements brusques; choisis entre un arrêt sûr et un retour très lent si la voiture reste contrôlable.`
}

/** Les réponses décrivent l'intention du pilote; elles ne déclenchent jamais un arrêt ou une manœuvre automatiquement. */
export function acknowledgeChoice(choice: string): string {
  return `Bien reçu : « ${choice} ». Je surveille la voiture; garde le contrôle et confirme seulement si la situation évolue.`
}
