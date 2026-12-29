import type { MeshStandardMaterial } from 'three'
import { finishTyreDecal } from './pavement.ts'

// Artistic daylight balance. The night presets and the sun direction from the sky stay authoritative.
export function daylight(id: string) {
  switch (id) {
    case 'sepang': case 'interlagos': return { sun: 3.04, fill: .28, tint: 0xfff3e5 }
    case 'nurburgring': case 'spa': case 'silverstone': return { sun: 3.12, fill: .24, tint: 0xfff6eb }
    case 'barcelona': case 'hungaroring': case 'monza': return { sun: 3.3, fill: .17, tint: 0xffeed9 }
    default: return { sun: 3.2, fill: .19, tint: 0xfff2e3 }
  }
}

/** Authoring fixes independent of the detail shaders, including Performance.
 * Sepang stacks the asphalt, a translucent racing line and a black skid decal.
 * Only the opaque base should receive projected marbles and track wetness. */
export function finishGround(m: MeshStandardMaterial, id: string) {
  if (m.userData.surface47) return
  m.userData.surface47 = true
  finishTyreDecal(m,id)
  const cls = m.userData.w11_class
  if (id === 'sepang' && /^Sepang691Mtl_(85|86)$/.test(m.name) && m.transparent) {
    m.depthWrite = false
    m.opacity *= m.name.endsWith('_85') ? .59 : .72
    m.userData.decal67 = true
    m.roughness = .86
    m.metalness = 0
    return
  }
  if (m.transparent || m.metalnessMap || m.roughnessMap) return
  if (id === 'sepang' && m.name === 'Sepang691Mtl_22') {
    m.color.multiplyScalar(.47)
    m.roughness = .82
    m.metalness = 0
  }
  if (cls === 'kerb' || cls === 'grass' || cls === 'gravel') {
    m.metalness = 0
    m.roughness = Math.max(m.roughness, cls === 'kerb' ? .66 : .84)
  }
  if (cls === 'trees' && m.map && m.alphaTest && !m.userData.tree) {
    m.roughness = .93
    m.metalness = 0
    m.color.r *= .94
    m.color.b *= 1.08
  }
}

import type { Circuit, CircuitId } from '../core/circuit.ts'

// Reference exposure, diffuse sky scale, saturation and contrast. Artistic
// calibration in the existing lighting rig. Night venues own their lamp levels.
const daylightLook: Record<Exclude<CircuitId,'yas'|'marina'>, [number,number,number,number]> = {
  spa: [.86,.69,1.015,1.035], monza:[.835,.63,1.01,1.055], barcelona:[.82,.64,.99,1.045],
  sepang:[.865,.68,1.015,1.04], silverstone:[.86,.68,1.01,1.035], redbull:[.845,.65,1.0,1.045],
  bahrain:[.815,.62,.985,1.05], hungaroring:[.83,.64,1.01,1.05], interlagos:[.85,.68,1.01,1.04],
  imola:[.84,.65,1.01,1.055], albertpark:[.84,.67,1.,1.04], nurburgring:[.86,.69,1.,1.035],
  shanghai:[.86,.675,.99,1.035], magnycours:[.85,.66,1.,1.045], montreal:[.85,.68,1.01,1.04],
}
export function resolveLook(circuit: Circuit, params: URLSearchParams) {
  const { id, night } = circuit
  const sky = daylight(id)
  const [exp,envH,sat,con] = id === 'yas' || id === 'marina' || params.get('finish') === '0'
    ? [.85,.65,1,1.06] : daylightLook[id]
  const number = (key: string, fallback: number) => {
    const raw = params.get(key)
    return raw && Number.isFinite(+raw) && +raw >= 0 ? +raw : fallback
  }
  return {
    tm: params.get('tm') ?? 'aces',
    exp: number('exp',night?.exp ?? exp * 1.11),
    envH: number('envH',night?.env ?? envH),
    env: number('env',.30),
    sat: number('sat',night?.sat ?? sat),
    con: number('con',night?.con ?? con),
    sun: number('sun',night?.moon ?? sky.sun * 1.23),
    hemi: number('hemi',night?.hemi ?? sky.fill),
    tint: night?.moonColor ?? sky.tint,
  }
}
