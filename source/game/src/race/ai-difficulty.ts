/** Shared difficulty tuning for opponent driving. Difficulty is fixed for the session; there is no rubberbanding. */
export interface AIDifficultyTuning {
  value: number
  level: number
  racecraft: number
  pace: number
  overtakeMargin: number
  attackDuration: number
  mistakeMultiplier: number
  strategyAggression: number
  strategyMargin: number
}

const MIN_DIFFICULTY = 40
const MAX_DIFFICULTY = 110

/** Convert the menu's 40–110 difficulty into consistent driving traits. */
// mémo : appelée plusieurs fois par voiture et par pas physique ; le résultat ne dépend que de la difficulté (objet figé, lecture seule)
let memoRaw = NaN, memoVal: AIDifficultyTuning | null = null
export function aiDifficultyTuning(rawDifficulty: number): AIDifficultyTuning {
  if (rawDifficulty === memoRaw && memoVal) return memoVal
  memoRaw = rawDifficulty; return (memoVal = Object.freeze(aiDifficultyTuningRaw(rawDifficulty)))
}
function aiDifficultyTuningRaw(rawDifficulty: number): AIDifficultyTuning {
  const value = Math.max(MIN_DIFFICULTY, Math.min(MAX_DIFFICULTY,
    Number.isFinite(rawDifficulty) ? rawDifficulty : 110))
  const level = Math.min(1, (value - MIN_DIFFICULTY) / (100 - MIN_DIFFICULTY))
  const pro = Math.max(0, (value - 100) / 10)
  return {
    value,
    level,
    racecraft: Math.max(0,(value-70)/40),
    pace: 0.94 + 0.09 * (1 - (1 - level) ** 1.65),
    overtakeMargin: 1.25 - 1.12 * level - .08 * pro,
    attackDuration: 1.2 + 0.6 * level + .25 * pro,
    mistakeMultiplier: 1.12 - 0.57 * level - .12 * pro,
    strategyAggression: 0.71 + 0.24 * level,
    strategyMargin: 2.3 - 1.5 * level,
  }
}
