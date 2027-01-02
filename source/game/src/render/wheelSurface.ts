import * as THREE from 'three'

const commonWheel = /^(alfaromeo|ferrari|haas|mclaren|racingpoint|redbull|renault|williams)_(Tyre|wheel_hub)$/i

/** Some exports mirror the right wheel's normals but keep outward winding.
 * Use area-weighted face votes per vertex: the distant mesh contains BOTH
 * sides. Preserve the authored smoothing groups and the brake geometry. */
export function repairWheelNormals(root: THREE.Object3D) {
  const seen = new Set<THREE.BufferGeometry>()
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone(), n = a.clone()
  let corrected = 0
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh || Array.isArray(m.material) || !commonWheel.test(m.material.name)) return
    const g = m.geometry, ix = g.index, {position, normal} = g.attributes
    if (!ix || !normal || seen.has(g)) return
    seen.add(g)
    const votes = new Float32Array(normal.count)
    for (let i=0; i<ix.count; i+=3) {
      a.fromBufferAttribute(position,ix.getX(i))
      b.fromBufferAttribute(position,ix.getX(i+1)).sub(a)
      c.fromBufferAttribute(position,ix.getX(i+2)).sub(a)
      b.cross(c)
      for (let j=i; j<i+3; j++) {
        const k=ix.getX(j)
        votes[k]+=b.dot(n.fromBufferAttribute(normal,k))
      }
    }
    for (let i=0; i<votes.length; i++) if (votes[i]<-1e-10) {
      normal.setXYZ(i,-normal.getX(i),-normal.getY(i),-normal.getZ(i))
      corrected++
    }
    normal.needsUpdate=true
  })
  return corrected
}

/** The outside decal is a planar projection in the original shared wheel
 * atlas. Reconstruct it after simplification, without stretching the band
 * across UV islands at the shoulder or remapping the inner wall. */
export function projectSidewalls(root:THREE.Object3D) {
  root.traverse(o=>{
    const mesh=o as THREE.Mesh
    if (!mesh.isMesh || Array.isArray(mesh.material) || !commonWheel.test(mesh.material.name)
      || !/^[FR][LR]_spin_Tyre/.test(mesh.name)) return
    const {position:p,uv}=mesh.geometry.attributes
    if (!uv) return
    const side=mesh.name[1]==='L' ? -1 : 1
    for (let i=0; i<p.count; i++) {
      const y=p.getY(i), z=p.getZ(i), radius=Math.hypot(y,z)
      if (p.getX(i)*side>.11 && radius<.285) uv.setXY(i,.5+z*1.755,.5-y*1.755)
    }
    uv.needsUpdate=true
  })
}
