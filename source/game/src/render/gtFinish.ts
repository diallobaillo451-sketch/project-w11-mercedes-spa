import { Vector3, type Mesh, type Object3D, type MeshPhysicalMaterial } from 'three'

/** The original 296 has reversed winding on all 77 indexed primitives.
 * DoubleSide then flips their smooth normals a second time on the visible
 * face. Sample the sign first, so corrected exports and shared indices are safe. */
export function orientGT(root: Object3D) {
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3()
  let repaired = 0
  root.traverse(obj => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    const {index, attributes: {position, normal}} = mesh.geometry
    if (!index || !position || !normal) return
    const ix = index.array
    let votes = 0, samples = 0
    const step = 3 * Math.max(1, Math.floor(ix.length / 144))
    for (let i=0; i+2<ix.length; i+=step) {
      a.fromBufferAttribute(position,ix[i])
      b.fromBufferAttribute(position,ix[i+1]).sub(a)
      c.fromBufferAttribute(position,ix[i+2]).sub(a)
      const d = b.cross(c).normalize().dot(n.fromBufferAttribute(normal,ix[i]))
      if (Math.abs(d) < .2) continue
      votes += Math.sign(d)
      samples++
    }
    if (votes >= -.5 * samples) return
    for (let i=0; i+2<ix.length; i+=3) {
      const tmp = ix[i+1]; ix[i+1] = ix[i+2]; ix[i+2] = tmp
    }
    index.needsUpdate = true
    repaired++
  })
  return repaired
}

/** 296 GT3, vecarz export. Called after the shared paint and tyre passes.
 * Keep the original atlas, normal mapping, wet clearcoat and race number. */
export function gtFinish(m: MeshPhysicalMaterial) {
  switch (m.name) {
    case 'gt296_PAINT': {
      m.metalness = .095
      m.roughness = .32
      m.envMapIntensity = .76
      if (m.isMeshPhysicalMaterial) {
        m.clearcoatRoughness = .068
        m.specularIntensity = .62
      }
      if (m.userData.w11Paint) {
        m.userData.w11Paint.r = m.roughness
        m.userData.w11Paint.cr = m.clearcoatRoughness
      }
      break
    }
    case 'mat_36': // centre-lock cover
      m.color.multiplyScalar(.14)
      m.metalness = .56
      m.roughness = .43
      break
    case 'gt296_glass':
      m.metalness = 0
      m.roughness = .095
      m.color.setHex(0x243b43)
      m.opacity = .21
      m.depthWrite = false
      if (m.isMeshPhysicalMaterial) { m.clearcoat = .38; m.clearcoatRoughness = .082 }
      break
    case 'gt296_wheel_rim':
      m.color.multiplyScalar(.32)
      m.roughness = .36
      m.metalness = .64
      break
    case 'gt296_carbon':
      m.roughness = .46
      if (m.isMeshPhysicalMaterial) { m.clearcoat = .25; m.clearcoatRoughness = .23 }
      break
    case 'gt296_brake_disc':
      m.metalness = .57
      m.roughness = .48
      break
    case 'gt296_padding':
      m.color.setHex(0x26282a)
      m.metalness = 0
      m.roughness = .88
      break
    case 'Plastic_grey_material':
      m.color.multiplyScalar(.32)
      m.metalness = .08
      m.roughness = .66
      break
    case 'mat_47': // LCD covers
      m.color.setHex(0x11151b)
      m.roughness = .48
      break
    case 'mat_224': // instrument surround / cockpit
    case 'mat_225': // wheel
    case 'mat_227': // interior shell
    case 'mat_214':
    case 'mat_215':
    case 'mat_216':
      m.color.multiplyScalar(m.name === 'mat_224' ? .26 : .48)
      m.envMapIntensity = .31
      m.roughness = .74
      m.metalness = 0
      break
  }
}
