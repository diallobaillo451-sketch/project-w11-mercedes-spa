import type { TyreKind } from './env.ts'
import type { Compound } from './params.ts'

// Effective engineering estimates, not measured Pirelli curves. Water in mm.
export function filmGrip(kind: TyreKind, water: number) {
  const film = Math.min(1, Math.max(0, water / .6))
  if (kind === 'slick') return 1 - .5 * film * film * (3 - 2 * film)
  // Groove saturation: intermediates lose their advantage in standing water,
  // even before the separate speed/flow dependent aquaplaning term.
  const deep = Math.min(1, Math.max(0, (water - .55) / .75))
  return kind === 'wet' ? .8 - .12 * film : .88 - .14 * film - .155 * deep * deep * (3 - 2 * deep)
}

export function dryBlocks(kind: TyreKind, water: number) {
  if (kind === 'slick') return 0
  const x = Math.max(0, Math.min(1, water / (kind === 'wet' ? .85 : .4)))
  return (kind === 'wet' ? 1 : .48) * (1 - x*x*(3-2*x))
}

// Relative energy to raise the surface by one degree. Carcass inertia separate.
export const skinCapacity: Record<Compound,number> = {
  C1:1.16, C2:1.09, C3:1, C4:.94, C5:.89, I:.88, W:.81
}
