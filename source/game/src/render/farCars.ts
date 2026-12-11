/** Voitures lointaines (LOD3) : maillage décimé dans Blender (source/blender/scripts/x2_ai_lod3.py, ≈ 900 triangles),
 *  livrée de l'équipe CUITE en couleurs de sommets sur le GPU au chargement (chaque sommet lit la texture de son matériau
 *  HD à son UV, transférée du modèle HD), puis toutes les voitures lointaines du plateau dans UN SEUL BatchedMesh :
 *  1 appel de dessin pour 19 voitures au lieu de 7 à 21 chacune, et plus aucune voiture qui disparaît au-delà de 450 m.
 *  Coût CPU : une matrice par voiture et par image ; GPU : ≈ 17 k triangles au total, une passe sans texture. */
import * as THREE from 'three'
import { matRole } from './livery.ts'

const SKIP = new Set(['decal', 'glass'])
/** couleur linéaire par sommet : rendu « un point par sommet » dans une petite cible, puis lecture (une fois par équipe) */
function bakeVertexColours(r: THREE.WebGLRenderer, uv: Float32Array, mat: THREE.MeshStandardMaterial): Float32Array {
  const n = uv.length / 2, side = Math.max(1, Math.ceil(Math.sqrt(n)))
  const pos = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { const x = i % side, y = (i / side) | 0; pos[i * 3] = (x + 0.5) / side * 2 - 1; pos[i * 3 + 1] = (y + 0.5) / side * 2 - 1 }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  const map = mat.map
  const sm = new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, col: { value: mat.color.clone() }, has: { value: map ? 1 : 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_PointSize = 1.0; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    // la texture sRGB est lue en linéaire ; on stocke √(linéaire) sur 8 bits (précision dans les sombres), mis au carré à la lecture
    fragmentShader: 'uniform sampler2D map; uniform vec3 col; uniform float has; varying vec2 vUv; void main(){ vec3 c = col; if (has > 0.5) c *= texture2D(map, vUv).rgb; gl_FragColor = vec4(sqrt(clamp(c, 0.0, 1.0)), 1.0); }',
    depthTest: false, depthWrite: false,
  })
  const pts = new THREE.Points(g, sm); pts.frustumCulled = false
  const sc = new THREE.Scene(); sc.add(pts)
  const rt = new THREE.WebGLRenderTarget(side, side, { type: THREE.UnsignedByteType, depthBuffer: false })
  const prevRT = r.getRenderTarget(), prevTM = r.toneMapping, prevAC = r.autoClear
  r.toneMapping = THREE.NoToneMapping; r.autoClear = true; r.setRenderTarget(rt); r.setClearColor(0x000000, 1); r.clear()
  r.render(sc, new THREE.Camera())
  const px = new Uint8Array(side * side * 4); r.readRenderTargetPixels(rt, 0, 0, side, side, px)
  r.setRenderTarget(prevRT); r.toneMapping = prevTM; r.autoClear = prevAC
  rt.dispose(); g.dispose(); sm.dispose()
  const out = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = px[i * 4 + k] / 255; out[i * 3 + k] = v * v }
  return out
}
/** une géométrie (position, normale, couleur) dans l'espace de la voiture, livrée cuite. root = LOD3 avec livrée reliée et UV transférées */
export function bakeFarGeometry(r: THREE.WebGLRenderer, root: THREE.Object3D): THREE.BufferGeometry | null {
  root.updateMatrixWorld(true)
  const P: number[] = [], N: number[] = [], C: number[] = [], I: number[] = []
  const v = new THREE.Vector3(), nm = new THREE.Matrix3()
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return
    const mat = m.material as THREE.MeshStandardMaterial
    if (!mat || SKIP.has(matRole(mat.name || '')) || mat.transparent && mat.opacity < 0.9) return
    const g = m.geometry, pos = g.getAttribute('position'), nor = g.getAttribute('normal'), uvA = g.getAttribute('uv')
    if (!pos) return
    const uv = new Float32Array(pos.count * 2); if (uvA) for (let i = 0; i < pos.count; i++) { uv[i * 2] = uvA.getX(i); uv[i * 2 + 1] = uvA.getY(i) }
    const col = bakeVertexColours(r, uv, mat)
    // pièces sombres (pneus, carbone) : un peu relevées pour rester lisibles à 300 m ; lumières : couleur pleine
    const role = matRole(mat.name || ''), lift = role === 'tyre' ? 1.15 : role === 'carbon' ? 1.25 : 1
    nm.getNormalMatrix(m.matrixWorld)
    const base = P.length / 3
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(m.matrixWorld); P.push(v.x, v.y, v.z)
      if (nor) { v.fromBufferAttribute(nor as THREE.BufferAttribute, i).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z) } else N.push(0, 1, 0)
      C.push(Math.min(1, col[i * 3] * lift), Math.min(1, col[i * 3 + 1] * lift), Math.min(1, col[i * 3 + 2] * lift))
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) I.push(base + g.index.getX(i)); else for (let i = 0; i < pos.count; i++) I.push(base + i)
  })
  if (!I.length) return null
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3))
  out.setIndex(P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1))
  out.computeBoundingSphere(); out.computeBoundingBox()
  return out
}
/** toutes les voitures lointaines : un BatchedMesh (géométrie par équipe, instance par voiture) */
export class FarCars {
  mesh: THREE.BatchedMesh | null = null
  private geo = new Map<string, number>(); private inst = new Map<number, number>()
  private hidden = new Set<number>()
  build(geos: Map<string, THREE.BufferGeometry>, cars: { i: number; team: string }[]) {
    this.dispose()
    let nv = 0, ni = 0; for (const g of geos.values()) { nv += g.attributes.position.count; ni += g.index!.count }
    if (!nv) return null
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.2, envMapIntensity: 0.9 })
    const bm = new THREE.BatchedMesh(Math.max(1, cars.length), nv, ni, mat)
    bm.name = 'ai_far_lod3'; bm.castShadow = false; bm.receiveShadow = false; bm.frustumCulled = false
    for (const [team, g] of geos) this.geo.set(team, bm.addGeometry(g))
    for (const c of cars) { const gid = this.geo.get(c.team); if (gid === undefined) continue; const id = bm.addInstance(gid); this.inst.set(c.i, id); bm.setVisibleAt(id, false); this.hidden.add(c.i) }
    this.mesh = bm
    return bm
  }
  /** pose (matrice monde) et visibilité d'une voiture ; sans changement de visibilité, aucun travail */
  set(i: number, m: THREE.Matrix4 | null) {
    const id = this.inst.get(i); if (id === undefined || !this.mesh) return
    if (!m) { if (!this.hidden.has(i)) { this.hidden.add(i); this.mesh.setVisibleAt(id, false) } return }
    if (this.hidden.has(i)) { this.hidden.delete(i); this.mesh.setVisibleAt(id, true) }
    this.mesh.setMatrixAt(id, m)
  }
  has(i: number) { return this.inst.has(i) }
  dispose() { if (this.mesh) { this.mesh.removeFromParent(); this.mesh.dispose(); (this.mesh.material as THREE.Material).dispose() } this.mesh = null; this.geo.clear(); this.inst.clear(); this.hidden.clear() }
}
