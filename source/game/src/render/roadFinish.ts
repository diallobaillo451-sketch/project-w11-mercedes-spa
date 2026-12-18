import type { CircuitId } from '../core/circuit.ts'

/** Tile frequency in world metres and dry binder roughness. The original albedo
 * and its repair patches supply each track's actual colour. */
const pavement: Record<CircuitId, [number, number]> = {
  spa: [.90, .83], monza: [1.12, .76], barcelona: [1.03, .79], sepang: [.95, .82],
  silverstone: [1.06, .78], marina: [.99, .80], redbull: [1.10, .77], bahrain: [.88, .86],
  hungaroring: [.96, .84], interlagos: [.94, .81], imola: [1.04, .80], albertpark: [1.09, .78],
  nurburgring: [1.13, .82], shanghai: [1.06, .79], yas: [1.08, .80],
  magnycours: [1.02, .78], montreal: [.93, .82],
}
export function roadFinish(id?: string): [number, number] {
  return pavement[id as CircuitId] ?? [1, .82]
}

// Filter distant puddle highlights as their projected footprint shrinks.
export const waterRoughness = /* glsl */ `
float roadWaterRoughness(float mm, float pool, float distanceM) {
  float filmRoughness = mix(.50, .20, smoothstep(.30, 1.80, mm));
  float poolRoughness = mix(.075, .16, smoothstep(12., 90., distanceM));
  return mix(filmRoughness, poolRoughness, pool);
}`
