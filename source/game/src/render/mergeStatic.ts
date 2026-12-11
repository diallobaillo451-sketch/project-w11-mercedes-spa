/** DOK-7 · fusion des maillages statiques par matériau (aucun changement visible : mêmes matériaux, mêmes sommets, transformations cuites).
 *  Gardés tels quels : maillages animés / skinnés / instanciés, invisibles, multi-matériaux, et ceux que le jeu retrouve par leur nom
 *  (écrans, portes, crics, pistolets, feux, ancres) — `keep` décide. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

function floatAttrs(g: THREE.BufferGeometry, M: THREE.Matrix4) {
  const src = g.index ? g.toNonIndexed() : g, out = new THREE.BufferGeometry()
  for (const k of Object.keys(src.attributes)) {
    const a = src.getAttribute(k) as THREE.BufferAttribute, n = a.count, w = a.itemSize, arr = new Float32Array(n * w)
    for (let i = 0; i < n; i++) { arr[i * w] = a.getX(i); if (w > 1) arr[i * w + 1] = a.getY(i); if (w > 2) arr[i * w + 2] = a.getZ(i); if (w > 3) arr[i * w + 3] = a.getW(i) }
    out.setAttribute(k, new THREE.BufferAttribute(arr, w))
  }
  if (src !== g) src.dispose()
  out.applyMatrix4(M)
  if (M.determinant() < 0) { const p = out.getAttribute('position') as THREE.BufferAttribute   // miroir : on rétablit le sens des faces
    for (const a of Object.values(out.attributes) as THREE.BufferAttribute[]) { const arr = a.array as Float32Array, w = a.itemSize
      for (let t = 0; t + 2 < p.count; t += 3) for (let j = 0; j < w; j++) { const x = arr[(t + 1) * w + j]; arr[(t + 1) * w + j] = arr[(t + 2) * w + j]; arr[(t + 2) * w + j] = x } } }
  return out
}

export function mergeStatic(root: THREE.Object3D, keep: (m: THREE.Mesh) => boolean, minGroup = 2) {
  root.updateWorldMatrix(true, true)
  const inv = root.matrixWorld.clone().invert()
  const groups = new Map<string, THREE.Mesh[]>()
  const visible = (o: THREE.Object3D) => { for (let q: THREE.Object3D | null = o; q && q !== root; q = q.parent) if (!q.visible) return false; return true }
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return
    if (Array.isArray(m.material) || m.morphTargetInfluences || !visible(m) || keep(m)) return
    const g = m.geometry; if (!g.getAttribute('position')) return
    const key = (m.material as THREE.Material).uuid + '|' + Object.keys(g.attributes).sort().map(k => k + g.getAttribute(k).itemSize).join(',') + '|' + m.castShadow + m.receiveShadow + m.renderOrder
    let l = groups.get(key); if (!l) { l = []; groups.set(key, l) } l.push(m)
  })
  let before = 0, after = 0
  for (const l of groups.values()) {
    if (l.length < minGroup) continue
    const parts = l.map(m => floatAttrs(m.geometry, inv.clone().multiply(m.matrixWorld)))
    const g = mergeGeometries(parts, false); for (const p of parts) p.dispose()
    if (!g) continue
    const m0 = l[0], mm = new THREE.Mesh(g, m0.material)
    mm.name = 'merged_' + ((m0.material as THREE.Material).name || 'mat'); mm.castShadow = m0.castShadow; mm.receiveShadow = m0.receiveShadow; mm.renderOrder = m0.renderOrder
    mm.matrixAutoUpdate = false; mm.matrix.identity()
    root.add(mm); mm.updateMatrixWorld(true)
    for (const m of l) m.removeFromParent()
    before += l.length; after++
  }
  return { before, after }
}
