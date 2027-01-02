import * as THREE from 'three'

/** Les LOD n'ont pas de TEXCOORD (ou des UV quantifiées à 65535). On recopie l'UV du sommet HD le plus proche, même matériau. */
/** DOK-10 · pneus gauches des IA : dans les GLB d'équipe, les pneus droits sont ceux qui sont bien rendus (maillage, normales et UV
 *  du flanc justes) alors que les gauches sont construits autrement (normales et UV inverses → flanc noir sans lisibilité).
 *  On remplace donc la géométrie de chaque pneu gauche (FL/RL) par le MIROIR EN X du pneu droit (FR/RR) du même modèle :
 *  sommets, normales et tangentes (x → −x), UV conservés, ordre des triangles inversé pour garder les faces tournées vers l'extérieur.
 *  Même aspect des deux côtés, sur toutes les équipes et tous les LOD qui ont des pneus séparés (LOD0 / LOD1). */
export function mirrorLeftTyres(root: THREE.Object3D) {
  const right = new Map<string, THREE.Mesh>(), left: THREE.Mesh[] = []
  const key = (o: THREE.Object3D) => { const un = (o.userData as { name?: unknown })?.name; const n = typeof un === 'string' ? un : o.name; const m = /^(F|R)([LR])_spin_Tyre/.exec(n); return m ? { axle: m[1], side: m[2] } : null }
  root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; const k = key(m); if (!k) return; if (k.side === 'R') right.set(k.axle, m); else left.push(m) })
  for (const m of left) {
    const k = key(m)!, r = right.get(k.axle)
    if (!r || !r.geometry.index || !r.geometry.attributes.position) continue
    const g = r.geometry, c = new THREE.BufferGeometry()
    for (const name of Object.keys(g.attributes)) {
      const a = g.attributes[name] as THREE.BufferAttribute | THREE.InterleavedBufferAttribute
      if (name === 'position' || name === 'normal' || name === 'tangent') {
        const n = a.count, sz = a.itemSize, f = new Float32Array(n * sz)
        for (let i = 0; i < n; i++) for (let j = 0; j < sz; j++) f[i * sz + j] = (j === 0 ? -1 : 1) * a.getComponent(i, j)
        c.setAttribute(name, new THREE.BufferAttribute(f, sz))
      } else c.setAttribute(name, (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).clone() as unknown as THREE.BufferAttribute : (a as THREE.BufferAttribute).clone())
    }
    const ix = g.index!.clone(), A = ix.array
    for (let i = 0; i + 2 < A.length; i += 3) { const t = A[i + 1]; A[i + 1] = A[i + 2]; A[i + 2] = t }
    c.setIndex(ix); c.computeBoundingBox(); c.computeBoundingSphere()
    m.geometry = c
    // même matériau que le pneu droit (gomme et lettrage identiques)
    m.material = r.material
  }
}
export function transferUVs(hi: THREE.Object3D, lods: THREE.Object3D[]) {
  hi.updateWorldMatrix(true, true)
  const v = new THREE.Vector3()
  const CELL = 0.15
  // One HD lookup per team, shared by both LODs. Direct typed storage avoids
  // expanding a second copy of every coordinate in temporary JS arrays.
  const key = (x: number, y: number, z: number) => (x * 1024 + y) * 1024 + z
  const buckets = new Map<string, { cell: Map<number, number[]>; pos: Float32Array; uv: Float32Array; n: number }>()
  const counts = new Map<string, number>()
  hi.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.geometry.attributes.uv || !m.geometry.attributes.position) return
    const name = (m.material as THREE.Material).name
    if (name) counts.set(name, (counts.get(name) ?? 0) + m.geometry.attributes.position.count)
  })
  for (const [name,n] of counts) buckets.set(name, { cell:new Map(), pos:new Float32Array(n*3), uv:new Float32Array(n*2), n:0 })
  hi.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const pos = m.geometry.getAttribute('position'), uv = m.geometry.getAttribute('uv')
    const b = buckets.get((m.material as THREE.Material).name)
    if (!pos || !uv || !b) return
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(m.matrixWorld)
      const j = b.n++
      v.toArray(b.pos, j * 3)
      b.uv[2*j] = uv.getX(i); b.uv[2*j+1] = uv.getY(i)
      const k = key(Math.floor(b.pos[3*j]/CELL), Math.floor(b.pos[3*j+1]/CELL), Math.floor(b.pos[3*j+2]/CELL))
      const indices = b.cell.get(k)
      if (indices) indices.push(j)
      else b.cell.set(k, [j])
    }
  })
  for (const lod of lods) lod.updateWorldMatrix(true, true)
  for (const lod of lods) lod.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.visible) return
    const pos = m.geometry.getAttribute('position')
    if (!pos) return
    const name = ((m.material as THREE.Material).name) || ''
    const b = buckets.get(name)
    if (!b) return
    const cur = m.geometry.getAttribute('uv')
    let bad = !cur
    if (cur) for (let i = 0; i < cur.count; i += Math.max(1, (cur.count / 24) | 0)) {
      if (Math.abs(cur.getX(i)) > 2 || Math.abs(cur.getY(i)) > 2) { bad = true; break }
    }
    if (!bad) return
    const uv = new Float32Array(pos.count * 2)
    let miss = 0
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(m.matrixWorld)
      const cx = Math.floor(v.x / CELL), cy = Math.floor(v.y / CELL), cz = Math.floor(v.z / CELL)
      let best = 0.4 * 0.4, bu = 0.02, bv = 0.02
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const arr = b.cell.get(key(cx + dx, cy + dy, cz + dz)); if (!arr) continue
        for (const idx of arr) {
          const px = b.pos[idx * 3] - v.x, py = b.pos[idx * 3 + 1] - v.y, pz = b.pos[idx * 3 + 2] - v.z
          const d = px * px + py * py + pz * pz
          if (d < best) { best = d; bu = b.uv[idx * 2]; bv = b.uv[idx * 2 + 1] }
        }
      }
      if (best >= 0.4 * 0.4) miss++
      uv[i * 2] = bu; uv[i * 2 + 1] = bv
    }
    if (miss > pos.count * 0.65) return
    m.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  })
}
