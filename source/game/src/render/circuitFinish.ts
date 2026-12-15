import type { MeshStandardMaterial } from 'three'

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
  const cls = m.userData.w11_class
  if (id === 'sepang' && /^Sepang691Mtl_(85|86)$/.test(m.name) && m.transparent) {
    m.depthWrite = false
    m.opacity *= m.name.endsWith('_85') ? .59 : .72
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
