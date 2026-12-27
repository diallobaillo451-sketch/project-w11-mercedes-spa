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

// The B channel of the scanned aggregate is centred on .5. The same
// transfer function drives the compact and full shading paths. Keep large
// changes tied to the rubber grid, not a repeating stripe in world XZ.
export const waterRoughness = /* glsl */ `
float roadWaterRoughness(float mm, float pool, float distanceM) {
  float filmRoughness = mix(.53, .125, smoothstep(.16, 1.15, mm));
  float poolRoughness = mix(.058, .12, smoothstep(10., 90., distanceM));
  return mix(filmRoughness, poolRoughness, pool);
}
float roadPool(float mm, float relief) {
  // Partial filling in ordinary rain (1.5 mm), continuous in a deluge.
  float basin = clamp(relief,0.,1.);
  return smoothstep(.65, 1.6, mm + .67*(basin-.5));
}
float roadDry(float substrate, float stone, float polish, float debris) {
  float dust = clamp(debris,0.,1.);
  float grain = smoothstep(.25,.75,stone);
  float polished = mix(.30,.45,grain);
  float openBed = mix(clamp(substrate,.65,.86),.92,grain*grain);
  float worn = max(smoothstep(.12,.79,polish),.81*(1.-smoothstep(.19,.42,stone)));
  return mix(mix(openBed,polished,worn),.94,dust);
}`
