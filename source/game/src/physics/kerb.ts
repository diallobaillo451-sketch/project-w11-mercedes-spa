import type { Wheel } from './vehicle.ts'

/** Track limits count geometry, not contact material. Only discount an
 * unloaded wheel when the rest of the car is supported on dry pavement. */
export function dryKerb(w: readonly Wheel[], outside: number, film: number) {
  if (outside > 2 || film >= .04) return false
  let riding = false
  for (let i = 0; i < 4; i++) {
    const type = w[i].type
    if (type !== 1 && type !== 2) return false
    if (type === 2) riding = true
  }
  return riding
}

/** Retain a spin warning even when the light wheel is airborne. A wheel
 * carrying at least 30% of axle load has full authority. */
export function slipWeight(load: number, other: number) {
  return other > 0 ? Math.max(.25, Math.min(1, load / (.30 * (load + other)))) : 1
}
