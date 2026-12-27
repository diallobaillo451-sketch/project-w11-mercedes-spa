import * as THREE from 'three'

// Three visits even hidden children during the scene matrix pass. Only the
// selected chassis needs world transforms. Keep the whole tree attached for
// materials, wheel animation, mirrors and disposal. Do not patch Three itself.
export function deferHiddenLevel(this: THREE.Object3D, force?: boolean) {
  if (!this.visible || this.parent?.visible === false) {
    this.matrixWorldNeedsUpdate = true
    return
  }
  THREE.Object3D.prototype.updateMatrixWorld.call(this, force)
}

// Bounds after decoding quantised positions and applying the full node hierarchy.
// The longest measured LOD is 5.70 m. A single DETAIL mesh can span both wings.
export function rejectBrokenParts(root: THREE.Object3D) {
  root.updateWorldMatrix(true, true)
  const inv = root.matrixWorld.clone().invert(), transform = new THREE.Matrix4()
  const box = new THREE.Box3(), size = new THREE.Vector3()
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
    box.copy(m.geometry.boundingBox!).applyMatrix4(transform.multiplyMatrices(inv, m.matrixWorld))
    box.getSize(size)
    if (!Number.isFinite(size.x + size.y + size.z) || size.x > 3.2 || size.y > 2.5 || size.z > 6.6 ||
        box.min.z > 4 || box.max.z < -4 || box.min.x > 1.8 || box.max.x < -1.8 || box.min.y > 2 || box.max.y < -1) m.visible = false
  })
}

const hd: Record<string,number> = { low:2, medium:4, high:6, ultra:8 }
const normal: Record<string,number> = { low:3, medium:6, high:10, ultra:19 }

export function fieldBudget(profile:string, mobile:boolean, stress:number, tv:boolean, denseGrid:boolean) {
  const high = hd[profile] ?? 2, mid = normal[profile] ?? 3
  const dense = mobile && denseGrid
  return {
    high: stress >= 2 ? 0 : stress === 1 ? 1 : tv && !mobile ? 19 : high,
    mid: stress >= 2 ? 1 : stress === 1 ? Math.min(2, mid) :
      dense ? Math.min(2,mid) : mobile ? Math.min(mid,4) : tv ? 19 : mid,
    far: stress >= 2 ? 260 : mobile ? 340 : 450,
  }
}

export function absent(r: { mode:string; out?:string | null; v:number; _gone?:boolean; _goneAt?:number }, time:number) {
  return r.mode === 'garage' || (!!r.out && r.mode === 'dnf' && r.v < .5 &&
    (!!r._gone || (r._goneAt !== undefined && time > r._goneAt)))
}
