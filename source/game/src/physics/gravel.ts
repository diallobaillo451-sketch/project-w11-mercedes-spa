/** Resistance of loose gravel against the ground-plane contact velocity.
 * Returns N/(m/s), so subtracting k * (vx, vy) always dissipates energy.
 * Smoothly combine the existing low-speed slope (50 N per m/s) with the
 * load limit. Sink/radius is a dimensionless estimate, not tyre telemetry. */
export function gravelDrag(vx: number, vy: number, load: number, sink: number, radius: number, rr: number) {
  if (load <= 0) return 0
  const speed = Math.hypot(vx, vy)
  const limit = load * (rr * (1 + speed / 35) + sink / radius)
  return limit > 0 ? 50 * limit / Math.hypot(limit, 50 * speed) : 0
}
