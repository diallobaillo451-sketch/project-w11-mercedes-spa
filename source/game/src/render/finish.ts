import type { MeshStandardMaterial } from 'three'

/** Art direction only. Scale in metres, dry patches and mowing contrast in [0,1].
 * Kept independent of the physics grid and the original per-track colours. */
const landscapes: Record<string, [number, number, number]> = {
  spa: [13, .12, .48], monza: [10, .22, .62], imola: [11, .26, .55],
  nurburgring: [14, .14, .38], silverstone: [16, .19, .8], montreal: [12, .17, .46],
  redbull: [17, .14, .65], magnycours: [11, .28, .59], barcelona: [9, .55, .4],
  hungaroring: [10, .48, .32], albertpark: [13, .34, .6], shanghai: [12, .27, .54],
  interlagos: [9, .24, .38], sepang: [8, .15, .41], marina: [7, .12, .8],
  yas: [8, .22, .92], bahrain: [7, .35, .76],
}
export function landscape(id = '') { return landscapes[id] ?? [12, .25, .5] }

// Interpolated value noise. World coordinates keep streamed tiles continuous.
export const patina = /* glsl */ `
float w11hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float w11patch(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(w11hash(i), w11hash(i + vec2(1,0)), f.x),
             mix(w11hash(i + vec2(0,1)), w11hash(i + 1.0), f.x), f.y);
}`

/** Whitelist only unambiguous construction materials. Preserve packed PBR,
 * transparent fencing, signage and merged atlases. */
export function finishStructure(m: MeshStandardMaterial) {
  if (!m.isMeshStandardMaterial || m.userData.finish || m.transparent || m.alphaTest ||
      m.roughnessMap || m.metalnessMap || m.userData.detail || m.userData.asph) return
  const name = m.name.toLowerCase().replace(/\.\d+$/, '')
  if (/^(grails?|grail_tess|guardrailmat|galvanized)$/.test(name)) {
    m.metalness = .78
    m.roughness = .43
    m.userData.finish = 'steel'
  } else if (/^(concrete|concrete-barrie-raw|hotelconcrete)$/.test(name)) {
    m.metalness = 0
    m.roughness = .88
    m.userData.finish = 'concrete'
  } else if (/^(tyres?wall|tyrewalld1|tyre-wall)$/.test(name)) {
    m.metalness = 0
    m.roughness = .79
    m.userData.finish = 'rubber'
  }
}
