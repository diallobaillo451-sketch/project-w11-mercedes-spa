/** Anti-roll torque redistributes existing axle load. Respect both unilateral
 * contact and the suspension solver's per-wheel force limit. */
export const WHEEL_LOAD_LIMIT = 26000
export function rollTransfer(left: number, right: number, demand: number) {
  return Math.max(-left, right - WHEEL_LOAD_LIMIT, Math.min(right, WHEEL_LOAD_LIMIT - left, demand))
}

/** Exact first-order relaxation over one constant-velocity substep. */
export function relaxSlip(angle: number, target: number, speed: number, dt: number, length: number) {
  return target + (angle - target) * Math.exp(-dt * Math.max(Math.abs(speed), 3) / length)
}
