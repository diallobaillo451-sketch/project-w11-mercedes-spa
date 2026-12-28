import { repairWheelNormals, projectSidewalls } from './wheelSurface.ts'
import { treadPattern } from './tyreWearAi.ts'
import { loadPaintDetail, restorePaintDetail } from './paintDetail.ts'
/** Plateau : 19 IA + safety car, livrées réelles à toute distance, roues et suspension visuelles partout,
 *  physique hybride (quaternion) pour les 3–4 voitures autour du joueur.
 *  Les prototypes d'équipe sont chargés en arrière-plan (preload) : la grille est pleine
 *  avant les feux. Ancres Ty consommées si elles sont dans la scène, ignorées sinon. */
import { bindFieldOcclusion, fieldTeams, shadeShell } from './fieldOcclusion.ts'
import { absent, deferHiddenLevel, fieldBudget, rejectBrokenParts } from './fieldLod.ts'
import { capMips, dropTopMip, shrinkUncompressed } from './texCap.ts'
import { urlQ } from '../urlq.ts'
import * as THREE from 'three'
import type { RearGlow } from './rearGlow.ts'
import { gridShadow, CONTACT_WIDTH, CONTACT_LENGTH } from './contactShadow.ts'
import { footprint } from './relief.ts'
import { measureRear, buildRearLights, makeRearLightMats, bindRearLightMats, setRearLights, rainLightState, type RearLightMats } from './rearLightUnit.ts'
import type { RaceSim, Racer } from '../race/sim.ts'
import { disposeTree, loadGLB, type Renderer } from './renderer.ts'
import { carOfTeam, teamAccent } from '../data/drivers.ts'
import { dlog, leger, lite } from '../diag.ts'
import { bindLivery, readableLivery } from './livery.ts'
import { collectAnchors, type Anchor } from './anchors.ts'
import { cloneTyreMaterials, setTyreCompoundColor, tyreCompoundColor } from './tyreColor.ts'
import { bindFieldTyres, updateFieldTyres, type FieldTyre } from './fieldTyres.ts'
import { collectWheels, wheelSteerAngle, type WheelRef } from './wheelRig.ts'
import type { CarSpray } from './carSpray.ts'
import { paintLight, shouldCreateFallbackMarshalBoards } from './signals.ts'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { matRole } from './livery.ts'

type Mat = THREE.MeshStandardMaterial
interface CarView { tw: FieldTyre[]; brk: boolean; r: Racer; obj: THREE.LOD; wheels: WheelRef[]; tyreMaterials: THREE.MeshStandardMaterial[]; tyreCompound: Racer['tyre']['c']; blob: THREE.Mesh; pitch: number; roll: number; spin: number; steerVis: number; hasHi: boolean; drsPivots: THREE.Object3D[]; drsPos: number ; fw: THREE.Object3D[]; rw: THREE.Object3D[]; dmgK: number; rl: RearLightMats; harv: number }
const TEAMS = fieldTeams
/** Distances (m). Les voitures les plus proches de la caméra utilisent le modèle HD (≈ 47 k tris, UV et textures d'origine,
 *  livrée complète) ; ensuite LOD1 (≈ 21 k) puis LOD2 (≈ 6 k). Le LOD1/LOD2 n'a pas d'UV propres : sa livrée est approximée,
 *  donc on le garde pour les voitures éloignées, où l'approximation ne se voit plus. */
const LOD_HI = 36, LOD1 = 120, LOD2 = 450, LOD1_NOHI = 85
/** Modèle SC remplaçable (Mercedes-AMG GT Black Series optimisé, plus tard sous shared/assets/safety_car/). */
export const SAFETY_CAR_LOD = './cars/safetycar_lod1.glb'
export const SAFETY_CAR_HI = './cars/safetycar_hi.glb'
const m4 = new THREE.Matrix4(), qT = new THREE.Quaternion(), eT = new THREE.Euler(), mR = new THREE.Matrix4()
const vx = new THREE.Vector3(), vy = new THREE.Vector3(), vz = new THREE.Vector3()

/** Dégâts visibles des IA : dans chaque maillage de carrosserie, les triangles devant l'essieu AV (nez + aileron AV) et
 *  derrière l'essieu AR au-dessus des roues (aileron AR + dérives) deviennent des sous-maillages « dmg_fw » / « dmg_rw »
 *  (géométrie partagée par tous les clones, visibilité propre à chaque voiture). Même découpe que la voiture du joueur (carRig). */
function splitWings(root: THREE.Object3D) {
  let fl: THREE.Object3D | null = null, rl: THREE.Object3D | null = null
  root.traverse(o => { if (!fl && /^W_FL(\.|$)/.test(o.name)) fl = o; if (!rl && /^W_RL(\.|$)/.test(o.name)) rl = o })
  if (!fl || !rl) return 0
  root.updateMatrixWorld(true)
  const Fw = (fl as THREE.Object3D).getWorldPosition(new THREE.Vector3()), Rw = (rl as THREE.Object3D).getWorldPosition(new THREE.Vector3())
  const ax = Fw.clone().sub(Rw), L = ax.length(); ax.normalize()
  const meshes: THREE.Mesh[] = []
  root.traverse(o => { const m = o as THREE.Mesh
    if (!m.isMesh || !m.geometry.index || /^dmg_|^W_|spin|hub|Tyre|Tire|Rim|Brake|Disc|Caliper|helmet|DRS/i.test(m.name)) return
    let p: THREE.Object3D | null = m.parent; while (p) { if (/^W_/.test(p.name)) return; p = p.parent }
    meshes.push(m) })
  const c = new THREE.Vector3(), v = new THREE.Vector3(); let n = 0
  for (const m of meshes) {
    const g = m.geometry, pos = g.getAttribute('position'), idx = g.index!.array, fr: number[] = [], rr: number[] = [], rest: number[] = []
    for (let t = 0; t < idx.length; t += 3) {
      c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, idx[t + k]))
      c.multiplyScalar(1 / 3).applyMatrix4(m.matrixWorld); const d = v.copy(c).sub(Rw).dot(ax) / L
      ;(d > 1.12 ? fr : d < -0.14 && c.y > Rw.y + 0.33 ? rr : rest).push(idx[t], idx[t + 1], idx[t + 2])
    }
    if (fr.length < 9 && rr.length < 9) continue
    const mk = (ix: number[]) => { const ng = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) ng.setAttribute(k, a); ng.setIndex(ix); ng.computeBoundingSphere(); return ng }
    const add = (ix: number[], name: string) => { if (ix.length < 9) { rest.push(...ix); return } const x = new THREE.Mesh(mk(ix), m.material); x.name = name; x.frustumCulled = m.frustumCulled; m.add(x); n++ }
    add(fr, 'dmg_fw'); add(rr, 'dmg_rw')
    m.geometry = mk(rest)
  }
  return n
}
/** Volet DRS : le nœud « DRS_pivot » (bord de fuite du volet, vérifié sur les 9 voitures) tourne autour de X ; +25° = volet à plat, comme le W11 du joueur. */
const DRS_RAD = 25 * Math.PI / 180
/** DOK-6 · appels de rendu : les pièces FIXES d'un prototype (carrosserie, fond, suspensions, casque…) sont fusionnées par matériau,
 *  dans le repère de la voiture, avant le clonage. Restent à part tout ce qui bouge ou change par voiture : roues (pivots W_*),
 *  DRS, ailerons détachables (dmg_*), feux arrière, pneus, matériaux transparents ou à ordre de rendu forcé, maillages masqués.
 *  Même géométrie, mêmes matériaux → image identique, ≈ 3× moins d'appels par voiture. ?aimerge=0 pour comparer. */
const KEEP_SUB = /^(W_(FL|FR|RL|RR)|DRS_pivot|dmg_fw|dmg_rw|rear_light)/
function mergeStatic(root: THREE.Object3D, aggressive = false) {
  const keep = aggressive ? /^rear_light/ : KEEP_SUB
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert(), skip = new Set<THREE.Object3D>()
  root.traverse(o => { const un = (o.userData as { name?: unknown })?.name; if (o !== root && (keep.test(o.name) || (typeof un === 'string' && keep.test(un)))) o.traverse(c => skip.add(c)) })
  const groups = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>()
  const vis = (o: THREE.Object3D) => { for (let q: THREE.Object3D | null = o; q && q !== root; q = q.parent) if (!q.visible) return false; return true }
  const m4 = new THREE.Matrix4()
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh || m.children.length || skip.has(m) || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material) || !vis(m) || m.renderOrder !== 0) return
    const mat = m.material as THREE.Material, g = m.geometry
    if (!mat || mat.transparent || (!aggressive && (matRole(mat.name || '') === 'tyre' || /tyre|tire|pneu/i.test(m.name))) || /rear_light|2020_light/.test(mat.name || '')) return
    if (Object.keys(g.morphAttributes).length || g.groups.length > 1 || !g.attributes.position) return
    m4.multiplyMatrices(inv, m.matrixWorld); const flip = m4.determinant() < 0
    if (flip && !g.index) return
    const sig = Object.keys(g.attributes).sort().map(k => { const a = g.attributes[k] as THREE.BufferAttribute; if (k === 'position' || k === 'normal' || k === 'tangent') return k + a.itemSize + 'f'; return k + a.itemSize + (a.normalized ? 'n' : '') + ((a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as unknown as THREE.InterleavedBufferAttribute).data.array.constructor.name : a.array.constructor.name) }).join(',')
    const key = mat.uuid + '|' + sig + '|' + (g.index ? 'i' : 'n') + (flip ? 'f' : '')
    let e = groups.get(key); if (!e) { e = { mat, geos: [], meshes: [] }; groups.set(key, e) }
    const c = new THREE.BufferGeometry()
    for (const k of Object.keys(g.attributes)) {
      const a = g.attributes[k] as THREE.BufferAttribute | THREE.InterleavedBufferAttribute
      if (k === 'position' || k === 'normal' || k === 'tangent') {   // quantifiés (KHR_mesh_quantization) → flottants avant la transformation
        const n = a.count, sz = a.itemSize, f = new Float32Array(n * sz)
        for (let i = 0; i < n; i++) for (let j = 0; j < sz; j++) f[i * sz + j] = a.getComponent(i, j)
        c.setAttribute(k, new THREE.BufferAttribute(f, sz))
      } else c.setAttribute(k, (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).clone() as unknown as THREE.BufferAttribute : (a as THREE.BufferAttribute).clone())
    }
    if (g.index) { const ix = g.index.clone(); if (flip) { const A = ix.array; for (let i = 0; i + 2 < A.length; i += 3) { const t = A[i + 1]; A[i + 1] = A[i + 2]; A[i + 2] = t } } c.setIndex(ix) }
    c.applyMatrix4(m4); e.geos.push(c); e.meshes.push(m)
  })
  let before = 0, after = 0
  for (const e of groups.values()) {
    before += e.meshes.length
    if (e.meshes.length < 2) { after += e.meshes.length; continue }
    const geo = mergeGeometries(e.geos, false)
    if (!geo) { after += e.meshes.length; continue }
    const mm = new THREE.Mesh(geo, e.mat); mm.name = 'merged_' + (e.mat.name || 'mat'); mm.castShadow = false; mm.receiveShadow = false; mm.frustumCulled = true
    root.add(mm); after++
    for (const m of e.meshes) m.removeFromParent()
  }
  return { before, after }
}
function collectDrs(root: THREE.Object3D): THREE.Object3D[] { const out: THREE.Object3D[] = []; root.traverse(n => { if (n.name.startsWith('DRS_pivot')) out.push(n) }); return out }
/** Les LOD n'ont pas de TEXCOORD (ou des UV quantifiées à 65535). On recopie l'UV du sommet HD le plus proche, même matériau. */
/** DOK-10 · pneus gauches des IA : dans les GLB d'équipe, les pneus droits sont ceux qui sont bien rendus (maillage, normales et UV
 *  du flanc justes) alors que les gauches sont construits autrement (normales et UV inverses → flanc noir sans lisibilité).
 *  On remplace donc la géométrie de chaque pneu gauche (FL/RL) par le MIROIR EN X du pneu droit (FR/RR) du même modèle :
 *  sommets, normales et tangentes (x → −x), UV conservés, ordre des triangles inversé pour garder les faces tournées vers l'extérieur.
 *  Même aspect des deux côtés, sur toutes les équipes et tous les LOD qui ont des pneus séparés (LOD0 / LOD1). */
function mirrorLeftTyres(root: THREE.Object3D) {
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
function transferUVs(hi: THREE.Object3D, lods: THREE.Object3D[]) {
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

export class FieldView {
  root = new THREE.Group()
  views: CarView[] = []
  sc: THREE.Object3D | null = null
  private marshalBoardFallback = true
  private pitExitLampFallback = true
  private scLights: THREE.Object3D[] = []
  private scBar: THREE.Mesh[] = []
  scLodUrl = SAFETY_CAR_LOD
  scHiUrl = SAFETY_CAR_HI
  lamps = new Map<number, Record<string, THREE.Mesh>>()
  anchors: Map<string, Anchor> = new Map()
  private jack0 = new Map<string, number>()
  private pitGantry: THREE.Group | null = null
  private pitRed: THREE.MeshStandardMaterial | null = null
  private pitGreen: THREE.MeshStandardMaterial | null = null
  private boards: { n: number; mat: THREE.MeshStandardMaterial }[] | null = null
  setMarshalBoardFallback(enabled: boolean) { this.marshalBoardFallback = enabled }
  setPitExitLampFallback(enabled: boolean) { this.pitExitLampFallback = enabled }
  /** feu de sortie : mât à côté de la voie, hors piste, lampe rouge et lampe verte. L'ancre de Ty remplace ce mât. */
  private paintExitLamp(sim: RaceSim) {
    const named = this.anchors.get('anchor_pit_exit_light') ?? this.anchors.get('pit_exit_light')
    if (named) { if (this.pitGantry) this.pitGantry.visible = false; return }
    if (!this.pitExitLampFallback) { if (this.pitGantry) this.pitGantry.visible = false; return }
    const pit = sim.pit; if (!pit) return
    if (!this.pitGantry) {
      const dark = new THREE.MeshStandardMaterial({ color: 0x2c3136, roughness: 0.55, metalness: 0.35 })
      const g = new THREE.Group(); g.name = 'pit_exit_light_fallback'
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.08, 8), dark); base.position.y = 0.04
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.15, 8), dark); pole.position.y = 1.6
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 2.15), dark); arm.position.set(0, 3.12, 0.95)
      const house = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.18), dark); house.position.set(0, 3.0, 1.95)
      this.pitRed = new THREE.MeshStandardMaterial({ color: 0x3a0000, emissive: 0xff1c08, emissiveIntensity: 2.6, toneMapped: false })
      this.pitGreen = new THREE.MeshStandardMaterial({ color: 0x003010, emissive: 0x000000, emissiveIntensity: 0, toneMapped: false })
      const red = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.05), this.pitRed); red.position.set(0, 3.12, 2.06); red.name = 'pit_exit_red'
      const green = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.05), this.pitGreen); green.position.set(0, 2.88, 2.06); green.name = 'pit_exit_green'
      g.add(base, pole, arm, house, red, green)
      this.root.add(g); this.pitGantry = g
    }
    let i = Math.min(pit.iExit, pit.n - 1)
    while (i > 1 && Math.abs(pit.d[i]) < 8) i--
    const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 1, s: 0, d: 0, i: 0 }
    sim.track.sample(pit.x[i], pit.z[i], Math.floor(pit.s[i] / sim.track.ds), smp)
    const pathH = smp.h
    const c = sim.track.centre(smp.s)
    let dx = pit.x[i] - c.x, dz = pit.z[i] - c.z, len = Math.hypot(dx, dz) || 1
    dx /= len; dz /= len
    const x = pit.x[i] + dx * 3.8, z = pit.z[i] + dz * 3.8
    sim.track.sample(x, z, smp.i, smp)
    const h = Math.abs(smp.h - pathH) > 1.5 ? pathH : smp.h
    this.pitGantry.visible = true
    this.pitGantry.position.set(x, h, z)
    this.pitGantry.rotation.y = Math.atan2(-dx, -dz)
    const on = sim.ctrl.pitExitGreen()
    if (this.pitRed && this.pitGreen) {
      this.pitRed.emissive.set(on ? 0x000000 : 0xff1c08); this.pitRed.emissiveIntensity = on ? 0 : 2.8
      this.pitGreen.emissive.set(on ? 0x18ff62 : 0x000000); this.pitGreen.emissiveIntensity = on ? 2.8 : 0
    }
  }
  /** panneaux de repli si le GLB des commissaires n'est pas là : un feu par poste, hors piste */
  private ensureBoards(sim: RaceSim) {
    if (!shouldCreateFallbackMarshalBoards(this.marshalBoardFallback, this.lamps.size, !!this.boards)) return
    this.boards = []
    const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 1, s: 0, d: 0, i: 0 }
    const poleM = new THREE.MeshStandardMaterial({ color: 0x242424, roughness: 0.7 })
    for (const p of sim.ctrl.posts) {
      const c = sim.track.centre(p.s)
      const edge = (p.side < 0 ? sim.track.WL[c.i] : sim.track.WR[c.i]) + 1.1
      const x = c.x - c.tz * p.side * edge, z = c.z + c.tx * p.side * edge
      sim.track.sample(x, z, c.i, smp)
      const mat = new THREE.MeshStandardMaterial({ color: 0x101010, emissive: 0x000000, emissiveIntensity: 0, roughness: 0.45, toneMapped: false })
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.7, 6), poleM); pole.position.y = 0.85
      const face = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 0.06), mat); face.position.y = 2.05; face.name = 'marshal_board'
      const g = new THREE.Group(); g.add(pole, face); g.position.set(x, smp.h, z); g.lookAt(c.x, smp.h + 1.6, c.z)
      this.root.add(g); this.boards.push({ n: p.n, mat })
    }
  }
  /** voitures IA visibles et en mouvement → émetteurs d’embruns, selon la pose, la vitesse et l’eau sous la voiture */
  pushSpray(spray: CarSpray, env: { water: ArrayLike<number>; idx(s: number, d: number): number }) {
    if (!this.ready || !this.root.visible) return
    for (const v of this.views) {
      const r = v.r
      if (!v.obj.visible || r.v < 0.5) continue   // le feu de pluie reste allumé à l'arrêt (règle FIA) ; les gerbes ne partent qu'au-delà de 12 m/s
      // pose rendue du modèle (origine au sol, cap réel de la caisse, glissades comprises) : feu collé à la LED, pas au cap de la trajectoire
      const M = v.obj.matrixWorld.elements, hl = Math.hypot(M[8], M[10]); if (hl < 1e-6) continue
      spray.push(r.i, M[12], M[13], M[14], -M[8] / hl, -M[10] / hl, r.v, env.water[env.idx(r.s, r.d)] ?? 0)
    }
  }
  private lampState = new Map<number, string>()
  private protoRL: RearLightMats | null = null
  // circuits-fix : casques des pilotes IA = vrai casque de la W11 (coque + bandeau de visière, 11 k triangles) avec la livrée du pilote
  // (drivers/<id>/helmet.ktx2 : couleurs, logos d'équipe et sponsors), sur le niveau de détail le plus fin seulement ; au-delà, sphère teintée.
  private helmetGeo: { shell: THREE.BufferGeometry; visor: THREE.BufferGeometry; visorMat: THREE.Material; ref: THREE.MeshStandardMaterial } | null | undefined
  private helmetMats = new Map<string, THREE.MeshStandardMaterial>()
  private helmetGeometry() {
    if (this.helmetGeo !== undefined) return this.helmetGeo
    const src = (this.ren as unknown as { helmetSource?: () => THREE.Object3D | null }).helmetSource?.()
    if (!src) return null
    src.updateMatrixWorld(true)
    const inv = src.matrixWorld.clone().invert(), M = new THREE.Matrix4()
    const flat = (m: THREE.Mesh) => { const g = m.geometry, c = new THREE.BufferGeometry()
      for (const k of ['position', 'normal', 'uv']) { const a = g.getAttribute(k); if (!a) return null
        const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j)
        c.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)) }
      if (g.index) c.setIndex(Array.from(g.index.array as ArrayLike<number>))
      M.multiplyMatrices(inv, m.matrixWorld); c.applyMatrix4(M); return c }
    let base: THREE.Mesh | null = null, strip: THREE.Mesh | null = null, vis: THREE.Mesh | null = null
    src.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return; const n = (m.material as THREE.Material).name
      if (n === 'Helmet_Base') base = m; else if (n === 'Helmet_Visor_Strip') strip = m; else if (n === 'Helmet_Visor') vis = m })
    const B = base as THREE.Mesh | null, S = strip as THREE.Mesh | null, V = vis as THREE.Mesh | null
    if (!B || !V) { dlog('casques IA : maillages du casque W11 introuvables'); return this.helmetGeo = null }
    const parts = [flat(B), S ? flat(S) : null].filter((g): g is THREE.BufferGeometry => !!g)
    const shell = parts.length > 1 ? mergeGeometries(parts, false) ?? parts[0] : parts[0], visor = flat(V)
    if (!shell || !visor) return this.helmetGeo = null
    shell.computeBoundingBox(); const c = shell.boundingBox!.getCenter(new THREE.Vector3())
    shell.translate(-c.x, -c.y, -c.z); visor.translate(-c.x, -c.y, -c.z); shell.computeBoundingSphere(); visor.computeBoundingSphere()
    const sz = shell.boundingBox!.getSize(new THREE.Vector3())
    dlog(`casques IA : coque ${shell.getAttribute('position').count} sommets, visière ${visor.getAttribute('position').count}, taille ${sz.x.toFixed(2)}×${sz.y.toFixed(2)}×${sz.z.toFixed(2)} m`)
    return this.helmetGeo = { shell, visor, visorMat: V.material as THREE.Material, ref: B.material as THREE.MeshStandardMaterial }
  }
  private helmetMat(id: string, team: string) {
    let m = this.helmetMats.get(id); if (m) return m
    const H = this.helmetGeo!
    m = new THREE.MeshStandardMaterial({ color: teamAccent(team), roughness: Math.max(0.3, H.ref.roughness ?? 0.35), metalness: Math.min(0.2, H.ref.metalness ?? 0.1) })
    m.name = 'ai_helmet_' + id; this.helmetMats.set(id, m)
    const load = (this.ren as unknown as { loadDriverTex?: (u: string) => Promise<THREE.Texture> }).loadDriverTex
    if (load && id !== 'ham') load(`./drivers/${id}/helmet.ktx2`).then(t => { { const cap = this.ren.mobile || this.ren.q.name === 'low' ? 512 : this.ren.q.name === 'medium' ? 1024 : 4096; for (let k = 0; k < 4; k++) dropTopMip(t, cap) }   // v37 : casques 2048 → 512 px sur téléphone (19 × 2,8 Mo → 19 × 0,2 Mo de mémoire GPU)
      t.flipY = H.ref.map?.flipY ?? false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; m!.map = t; m!.color.set(0xffffff); m!.needsUpdate = true })
      .catch(e => dlog(`casque ${id} : ${(e as Error).message}`))
    return m
  }
  /** remplace la sphère « helmet » du niveau le plus fin par le vrai casque, à la même place */
  private attachHelmet(top: THREE.Object3D, r: Racer) {
    if (urlQ().get('aihelmet') === '0' || r.id === 'ham' || (this.ren.mobile && leger() && urlQ().get('aihelmet') !== '1')) return   // v38 : téléphone → sphère teintée (19 textures de casque en moins au départ)
    const H = this.helmetGeometry(); if (!H) return
    const sp = top.getObjectByName('helmet') as THREE.Mesh | undefined; if (!sp) return
    const g = new THREE.Group(); g.name = 'helmet_hd'; g.position.copy(sp.position)
    const a = new THREE.Mesh(H.shell, this.helmetMat(r.id, r.team)), b = new THREE.Mesh(H.visor, H.visorMat)
    for (const m of [a, b]) { m.castShadow = false; m.receiveShadow = false; m.frustumCulled = true; g.add(m) }
    sp.visible = false; sp.parent!.add(g)
  }
  private protos = new Map<string, { l0: THREE.Object3D | null; l1: THREE.Object3D; l2: THREE.Object3D }>()
  private camPos = new THREE.Vector3()
  private rank: { v: CarView; d: number; score: number; onScreen: boolean; promoted: boolean }[] = []
  private denseGrid = false
  private frustum = new THREE.Frustum()
  private clip = new THREE.Matrix4()
  private bounds = new THREE.Sphere(new THREE.Vector3(), 3.25)
  /** En mode TV, garde les modèles détaillés plus loin pour compenser le zoom de caméra. */
  tvBoost = false
  /** v37 : niveau de délestage du plateau imposé par la qualité adaptative (0 normal, 1, 2 = plancher 30 i/s) */
  perf = 0
  private reveal = 99; private revealT = 0; private hidden = new Set<CarView>()
  /** piste mouillée (0..1) et nuit (0..1) : état des feux de pluie, posés par le renderer */
  wet = 0; nightK = 0
  ready = false
  private ren: Renderer
  private circuitToken = 0
  private shared = new Set<THREE.Material>()
  stats = { tris0: 0, tris1: 0, tris2: 0, texMB: 0 }
  constructor(ren: Renderer) { this.ren = ren; this.root.name = 'field'; ren.scene.add(this.root) }
  // Prototypes outlive a circuit. Save only their circuit-independent shader
  // chain, so a new track never samples a disposed panorama or the old grade.
  private unbindLights=new Map<Mat,()=>void>()
  private lightTeam(mat:Mat) {
    if(this.unbindLights.has(mat) || matRole(mat.name)==='tyre')return
    const compile=mat.onBeforeCompile,key=mat.customProgramCacheKey
    this.unbindLights.set(mat,()=>{
      mat.onBeforeCompile=compile
      mat.customProgramCacheKey=key
      delete mat.userData.route57
      delete mat.userData.irradiance58
      mat.needsUpdate=true
    })
    this.ren.lightRival(mat)
  }
  rebindRenderer(ren: Renderer) {
    for(const reset of this.unbindLights.values())reset()
    this.unbindLights.clear()
    this.ren=ren
    ren.scene.add(this.root)
  }

  /** modèle HD au repos (pas la voiture du joueur, qui a déjà bougé) : sert d'atlas d'UV puis sa géométrie est jetée */
  private async teamHi(team: string) {
    // v43 : W11 de l'IA = variante KTX2 (textures compressées GPU, 1 octet/pixel). La variante WebP se décode en RGBA8 non compressé :
    // 4 × 2048² + 17 × 1024² + … ≈ 128 Mo de mémoire GPU, plus autant de copies CPU, pour UNE seule voiture IA (la 2e Mercedes) au moment
    // où la grille devient visible = pic mémoire du départ de course (onglet iPhone tué). ?aiw11=webp pour comparer.
    const kt = this.ren.ktxAny()
    const url = team === 'mercedes' ? (kt && urlQ().get('aiw11') !== 'webp' ? './assets/w11_lh2020_high_ktx2.glb' : './assets/w11_lh2020_high.glb') : `./cars/${carOfTeam(team)}_hi.glb`
    const g = await loadGLB(url, () => {}, kt)
    return g
  }
  private paintDetail:Promise<ArrayBuffer|null>|null=null
  private async proto(team: string) {
    if(team!=='mercedes' && urlQ().get('paintLOD')!=='0')this.paintDetail??=loadPaintDetail()
    const source = await this.teamHi(team), hi=source.scene
    repairWheelNormals(hi)
    mirrorLeftTyres(hi)
    // résolution des textures d'équipe : Basse = comme avant (−1 mip), Moyenne = 512 px conservés, Haute/Ultra = pleine résolution.
    // Mercedes (modèle W11 à 59 textures) garde −1 mip partout : la mémoire GPU reste sous contrôle.
    const tier = this.ren.q.name, mob = this.ren.mobile
    // W11 IA (59 textures) : plafond de résolution réel (avant : « −1 mip » sans effet sur les textures non compressées). 512 px sur téléphone / Basse.
    const keepM = leger() ? 256 : mob || tier === 'low' ? 512 : tier === 'medium' ? 1024 : 2048
    const keep = team === 'mercedes' ? keepM : tier === 'low' || (mob && leger()) ? 256 : tier === 'medium' ? 1024 : 8192
    // One compressed body atlas shared between both drivers and every LOD.
    // Preserve the print at short range. Keep all recovery and tyre budgets.
    let preservePaint = team !== 'mercedes' && (mob || tier === 'low') &&
      !this.ren.memTier && !leger() && urlQ().get('paintHD') !== '0'
    const mats: Mat[] = [], shrinks: Promise<void>[] = []
    const prepared = new Set<THREE.Texture>()
    const an = Math.min(this.ren.r.capabilities.getMaxAnisotropy(), this.ren.q.anisotropy, mob ? 4 : 8)
    hi.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      for (const mt of [m.material].flat() as Mat[]) {
        if (mats.includes(mt)) continue
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'] as const) {
          const t = mt[k]
          if (!t || prepared.has(t)) continue
          prepared.add(t)
          // Match the player's WebKit safeguard. Sharpen compressed livery atlases at grazing angles.
          if (k === 'map' && (t as THREE.CompressedTexture).isCompressedTexture) t.anisotropy = an
          if (team === 'mercedes') {
            capMips(t, keepM)
            shrinks.push(shrinkUncompressed(t, keepM))
          } else {
            // Keep the Performance mip cut for small maps, then enforce a hard
            // ceiling on large atlases even when recovery mode is off.
            const compressed = t as THREE.CompressedTexture
            const paint = preservePaint && k === 'map' && matRole(mt.name) === 'paint' &&
              compressed.isCompressedTexture && compressed.mipmaps.length > 1 &&
              compressed.mipmaps.some(m => m.width === 1024 && m.height <= 1024 && m.data.byteLength <= 1024 * 1024)
            if (paint) {
              capMips(t, 1024)
              preservePaint = false
            } else {
              dropTopMip(t, keep, true)
              if (mob) capMips(t, 512)
            }
            if (leger() && (mob || tier === 'low')) shrinks.push(shrinkUncompressed(t, 256))
          }
        }
        readableLivery(mt); mats.push(mt)
      } })
    await Promise.all(shrinks)
    const id = team === 'mercedes' ? 'mercedes' : carOfTeam(team)
    const [g1, g2] = await Promise.all([loadGLB(`./cars/${id}_lod1.glb`, () => {}), loadGLB(`./cars/${id}_lod2.glb`, () => {})])
    for (const g of [g1, g2]) {
      repairWheelNormals(g.scene)
      mirrorLeftTyres(g.scene)
      rejectBrokenParts(g.scene)
    }
    const [field,paint]=await Promise.all([this.ren.fieldBake,this.paintDetail])
    if(field) {
      if(team!=='mercedes')bindFieldOcclusion(source,team,0,field)
      bindFieldOcclusion(g1,team,1,field)
    }
    if(paint)restorePaintDetail(hi,g1.scene,team,paint)
    transferUVs(hi, [g1.scene, g2.scene])
    projectSidewalls(g1.scene)
    for (const g of [g1, g2]) {
      const r = bindLivery(g.scene, mats, this.shared)
      g.scene.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.frustumCulled = true; m.castShadow = false; m.receiveShadow = false })
      if (r.hit === 0) dlog(`livrée ${team} : aucun matériau relié (${r.miss} manqués)`)
    }
    // Le modèle HD est CONSERVÉ pour les voitures d'équipe (géométrie ≈ 1,5 Mo par équipe) : il sert aux voitures proches.
    // Mercedes : le W11 du joueur (232 k tris) est trop lourd pour l'IA → on jette sa géométrie comme avant et on garde son LOD1 (52 k tris).
    let l0: THREE.Object3D | null = null
    // v38 : téléphone → aucun modèle HD pour l'IA (comme Mercedes) : géométrie HD jetée (≈ 30 Mo de tampons pour 10 équipes, envoyés
    // au GPU au départ de course = pic mémoire → contexte WebGL perdu sur iPhone, journal utilisateur v37 Silverstone)
    const noHi = team === 'mercedes' || (this.ren.mobile && lite() && urlQ().get('aihi') !== '1')
    if (noHi) hi.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose() })
    else { l0 = hi; hi.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.frustumCulled = true; m.castShadow = false; m.receiveShadow = false }) }
    if(field) {
      if(l0)shadeShell(l0)
      shadeShell(g1.scene)
    }
    for(const mat of mats)this.lightTeam(mat)
    let seat = [0, 0, 0]
    if (id !== 'mercedes') { try { const meta = await (await fetch(`./cars/${id}.json`)).json() as { seat_gltf?: number[] }; seat = meta.seat_gltf ?? seat } catch { /* casque au défaut */ } }
    const hm = new THREE.MeshStandardMaterial({ color: teamAccent(team), roughness: 0.35, metalness: 0.1 })
    for (const root of [l0, g1.scene]) if (root) splitWings(root)   // LOD2 (au-delà de 120 m) : pas de découpe
    for (const [root, seg] of [[l0, 16], [g1.scene, 10], [g2.scene, 6]] as [THREE.Object3D | null, number][]) {
      if (!root) continue
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.14, seg, Math.max(4, seg - 2)), hm)
      h.scale.set(1, 0.92, 1.12); h.position.set(seat[0], 0.83 + seat[1], -0.2 + seat[2]); h.name = 'helmet'; h.castShadow = false; root.add(h)
    }
    // feux arrière modélisés (identiques sur toutes les voitures) : mesurés sur le modèle le plus fin, ajoutés à chaque LOD
    // AVANT le clonage → présents à toutes les distances ; matériaux remplacés par voiture dans buildViews
    { const A = measureRear(l0 ?? g1.scene), pm = this.protoRL ??= makeRearLightMats()
      for (const [root, lite] of [[l0, false], [g1.scene, false], [g2.scene, true]] as [THREE.Object3D | null, boolean][]) { if (!root) continue
        root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && ([m.material].flat() as THREE.Material[]).some(x => x?.name === '2020_light')) m.visible = false })
        root.add(buildRearLights(A, pm, lite)) }
      dlog(`feux ${team} : centre z ${A.cz.toFixed(2)} y ${A.cy.toFixed(2)} · dérives x ±${A.ex.toFixed(2)} y ${A.ey.toFixed(2)} z ${A.ez.toFixed(2)} h ${A.eh.toFixed(2)}`) }
    const tri = (o: THREE.Object3D) => { let n = 0; o.traverse(x => { const m = x as THREE.Mesh; if (m.isMesh) n += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 }); return n }
    if (l0) this.stats.tris0 = Math.max(this.stats.tris0, tri(l0)); this.stats.tris1 = Math.max(this.stats.tris1, tri(g1.scene)); this.stats.tris2 = Math.max(this.stats.tris2, tri(g2.scene))
    if (urlQ().get('aimerge') !== '0') {
      // v37 : téléphone → LOD2 fusionné à fond (roues, pneus et DRS compris : plus de rotation visible au-delà du budget LOD1) ≈ 13 → 5 appels par voiture
      const st = [l0, g1.scene, g2.scene].map((r, k) => r ? mergeStatic(r, k === 2 && this.ren.mobile && urlQ().get('lod2merge') !== '0') : null)
      dlog(`fusion ${team} : ` + st.map(x => x ? x.before + '→' + x.after : '-').join(' · ') + ' maillages fixes')
    }
    this.protos.set(team, { l0, l1: g1.scene, l2: g2.scene })
  }
  /** En arrière-plan : toutes les équipes, avant les feux */
  async preload(on?: (done: number, total: number, team: string) => void) {
    const todo = TEAMS.filter(t => !this.protos.has(t))
    const batchSize = this.ren.mobile ? 1 : 2
    for (let i = 0; i < todo.length; i += batchSize) {
      const batch = todo.slice(i, i + batchSize)
      await Promise.all(batch.map(t => this.proto(t).catch(e => dlog('IA ' + t + ' : ' + (e as Error).message))))
      on?.(Math.min(todo.length, i + batch.length), todo.length, batch[batch.length - 1])
    }
    await this.warmShaders()
  }
  /** v37 : programmes du plateau compilés PENDANT le chargement (écran de démarrage) et non plus au clic « course » :
   *  les clones partagent les paramètres de shader des prototypes → cache de programmes three.js. Mesuré : ≈ 10 s de
   *  compilation au départ sur iPhone (pas de KHR_parallel_shader_compile sur WebKit). */
  private async warmShaders() {
    const R = this.ren as unknown as { r: THREE.WebGLRenderer; cams?: { cam: THREE.Camera }; scene: THREE.Scene }
    if (!R.cams || urlQ().get('warm') === '0') return
    const t0 = performance.now(), g = new THREE.Group(); g.name = 'warm'
    for (const p of this.protos.values()) for (const o of [p.l0, p.l1, p.l2]) if (o) g.add(o.clone())
    g.position.set(0, -1e4, 0); g.visible = true; R.scene.add(g)
    try { if (R.r.extensions.has('KHR_parallel_shader_compile')) await R.r.compileAsync(g, R.cams.cam, R.scene); else R.r.compile(g, R.cams.cam, R.scene) } catch { /* rendu normal */ }
    g.removeFromParent()
    dlog(`plateau : shaders précompilés au chargement en ${Math.round(performance.now() - t0)} ms`)
  }
  /** instances du plateau. Si preload a fini, c'est un clonage. */
  async load(sim: RaceSim) {
    const token = this.circuitToken
    const t0 = performance.now()
    const teams = TEAMS.filter(t => !this.protos.has(t) && sim.cars.some(r => !r.player && r.team === t))
    const batchSize = this.ren.mobile ? 1 : 2
    for (let i = 0; i < teams.length; i += batchSize) await Promise.all(teams.slice(i, i + batchSize).map(t => this.proto(t).catch(e => dlog('IA ' + t + ' : ' + (e as Error).message))))
    if (token !== this.circuitToken) return
    // When switching circuits the renderer was rebound before its lights loaded.
    for(const p of this.protos.values()){
      for(const root of [p.l0,p.l1,p.l2])root?.traverse(o=>{
        const mesh=o as THREE.Mesh
        if(mesh.isMesh)for(const m of [mesh.material].flat() as Mat[])if(m.isMeshStandardMaterial)this.lightTeam(m)
      })
    }
    const tP = performance.now()
    this.buildViews(sim)
    const tB = performance.now()
    // v37 : la safety car (≈ 23 s sous charge sur téléphone, mesuré) ne bloque plus le départ : chargée en arrière-plan, elle
    // n'est utile qu'au premier déploiement (setSC attend this.sc)
    void this.ensureSC(token)
    const tS = performance.now()
    if (token !== this.circuitToken) return
    // v31 : shaders du plateau compilés hors image (sinon pic de compilation de toutes les variantes au premier rendu de la course)
    // v37 : sans KHR_parallel_shader_compile (WebKit/iPhone), compileAsync ne fait que sonder les programmes par setTimeout entre deux
    // images (13 s mesurées au départ, image du jeu ≈ 2 s sous SwiftShader) → compilation synchrone directe, programmes déjà en cache (warmShaders)
    try { const R = this.ren as unknown as { r: THREE.WebGLRenderer; cams?: { cam: THREE.Camera }; scene: THREE.Scene }
      if (R.cams) { if (R.r.extensions.has('KHR_parallel_shader_compile')) await R.r.compileAsync(this.root, R.cams.cam, R.scene); else R.r.compile(this.root, R.cams.cam, R.scene) } } catch { /* rendu normal */ }
    if (token !== this.circuitToken) return
    this.ready = true
    dlog(`plateau : modèles ${Math.round(tP - t0)} ms · instances ${Math.round(tB - tP)} ms · safety car ${Math.round(tS - tB)} ms · shaders ${Math.round(performance.now() - tS)} ms`)
    const gb = this.gpuBytes()
    dlog(`plateau : ${this.views.length} voitures, ${this.protos.size} équipes en ${Math.round(performance.now() - t0)} ms · HD ${this.stats.tris0 | 0} tris, LOD1 ${this.stats.tris1 | 0} tris, LOD2 ${this.stats.tris2 | 0} · GPU ≈ ${(gb.tex / 1048576).toFixed(1)} + ${(gb.geo / 1048576).toFixed(1)} Mo`)
  }
  /** Vide les instances et accessoires du circuit précédent sans détruire les prototypes d’IA déjà en mémoire. */
  resetCircuit() {
    this.circuitToken++
    const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>(), tx = new Set<THREE.Texture>()
    const instances = new Set<THREE.Object3D>()
    for (const v of this.views) {
      instances.add(v.obj); instances.add(v.blob)
      v.obj.removeFromParent(); v.blob.removeFromParent(); geos.add(v.blob.geometry)
      for (const m of v.tyreMaterials) mats.add(m)
      for(const wheel of v.tw)for(const m of wheel.rims??[])mats.add(m)
      for (const m of [v.blob.material].flat()) { mats.add(m); for (const val of Object.values(m)) if ((val as THREE.Texture)?.isTexture) tx.add(val as THREE.Texture) }
    }
    for (const m of mats) m.dispose(); for (const g of geos) g.dispose(); for (const t of tx) t.dispose()
    for (const child of [...this.root.children]) { this.root.remove(child); if (!instances.has(child)) disposeTree(child) }
    this.rank.length = 0; this.hidden.clear(); this.denseGrid = false
    this.views = []; this.ready = false; this.sc = null; this.scLights = []; this.scBar = []
    this.lamps.clear(); this.anchors.clear(); this.jack0.clear(); this.pitGantry = null; this.pitRed = null; this.pitGreen = null; this.boards = null; this.lampState.clear()
    // The circuit owns these settings across restarts of the same session.
  }
  private buildViews(sim: RaceSim) {
    this.reveal = this.ren.mobile && lite() && urlQ().get('reveal') !== '0' ? 2 : 99; this.revealT = 0
    // All blobs share a plane, with one contact texture per team.
    this.views[0]?.blob.geometry.dispose()
    for (const mat of new Set(this.views.map(v=>v.blob.material as THREE.MeshBasicMaterial))) {
      mat.map?.dispose()
      mat.dispose()
    }
    for (const v of this.views) { v.obj.removeFromParent(); v.blob.removeFromParent(); for(const wheel of v.tw)for(const m of wheel.rims??[])m.dispose(); for (const m of v.tyreMaterials) m.dispose() }
    this.rank.length = 0; this.hidden.clear(); this.denseGrid = false
    this.views = []
    const shadows=new Map<string,THREE.MeshBasicMaterial>()
    const bg = new THREE.PlaneGeometry(CONTACT_WIDTH, CONTACT_LENGTH).rotateX(-Math.PI / 2)
    for (const r of sim.cars) {
      if (r.player) continue
      // équipe dont le modèle n'a pas pu se charger : on prend le modèle d'une autre équipe plutôt qu'une voiture invisible
      const p = this.protos.get(r.team) ?? this.protos.get('mercedes') ?? [...this.protos.values()][0]
      if (!p) { dlog('IA ' + r.id + ' : aucun modèle disponible'); continue }
      if (!this.protos.has(r.team)) dlog(`IA ${r.id} : modèle ${r.team} absent, modèle de remplacement`)
      // niveaux : [HD] → LOD1 → LOD2 → rien. Géométries et matériaux sont partagés entre les clones (aucune copie GPU).
      const lod = new THREE.LOD(), h = p.l0 ? p.l0.clone() : null, a = p.l1.clone(), b = p.l2.clone()
      if (h) { lod.addLevel(h, 0); lod.addLevel(a, LOD_HI); lod.addLevel(b, LOD1) } else { lod.addLevel(a, 0); lod.addLevel(b, LOD1_NOHI) }
      lod.addLevel(new THREE.Object3D(), LOD2)
      // Single LOD decision per frame, shared by main view and mirror passes.
      lod.autoUpdate = false
      lod.matrixAutoUpdate = false; lod.name = 'ai_' + r.id; lod.userData.team60=r.team
      const parts = h ? [h, a, b] : [a, b]
      for (const part of parts) {
        if (part.updateMatrixWorld === THREE.Object3D.prototype.updateMatrixWorld)
          part.updateMatrixWorld = deferHiddenLevel
      }
      const wheels = parts.flatMap(collectWheels), drsPivots = parts.flatMap(collectDrs)
      const tyreMaterials = cloneTyreMaterials(parts)
      const fw: THREE.Object3D[] = [], rw: THREE.Object3D[] = []
      for (const q of parts) q.traverse(o => { if (o.name === 'dmg_fw') fw.push(o); else if (o.name === 'dmg_rw' || o.name === 'rear_light_endplates') rw.push(o) })
      const rl = makeRearLightMats(); for (const q of parts) bindRearLightMats(q, rl)
      const top = h ?? a
      const tw = urlQ().get('tyre2') === '0' ? [] : bindFieldTyres(top, tyreMaterials, this.ren.q.name === 'low' ? 0 : 1, h ? a : undefined)
      setTyreCompoundColor(tyreMaterials, r.tyre.c)
      for(const m of tyreMaterials)this.ren.lightRival(m)
      for (const t of tw) { t.u.uPaintC.value.set(tyreCompoundColor(r.tyre.c)); t.u.uPattern.value = treadPattern(r.tyre.c) }
      const team=this.ren.footprintData?r.team:'fallback'
      let bm=shadows.get(team)
      if(!bm){
        bm=gridShadow(this.ren.sunDir,this.ren.sun,!!this.ren.circuit.night,footprint(this.ren.footprintData,team)??undefined)
        shadows.set(team,bm)
      }
      const blob = new THREE.Mesh(bg, bm); blob.matrixAutoUpdate = false; blob.renderOrder = 1
      this.attachHelmet(top, r)
      this.root.add(lod, blob); this.views.push({ tw, brk: false, r, obj: lod, wheels, tyreMaterials, tyreCompound: r.tyre.c, blob, pitch: 0, roll: 0, spin: 0, steerVis: 0, hasHi: !!h, drsPivots, drsPos: 0, fw, rw, dmgK: -1, rl, harv: 0 })
    }
    for (const v of this.views) this.rank.push({ v, d:0, score:0, onScreen:false, promoted:false })
  }
  /** Remplace le modèle de safety car (GLB affiché + GLB haute définition pour les matériaux). */
  setSafetyCar(lodUrl: string, hiUrl?: string) { this.scLodUrl = lodUrl; this.scHiUrl = hiUrl ?? lodUrl; if (this.sc) { this.sc.removeFromParent(); this.sc = null; this.scLights = []; this.scBar = [] } }
  private scBusy = false
  private async ensureSC(token = this.circuitToken) {
    if (this.sc || this.scBusy) return
    this.scBusy = true
    try {
      const g = await loadGLB(this.scLodUrl, () => {})
      if (token !== this.circuitToken) { disposeTree(g.scene); return }
      const mats: Mat[] = []
      try {
        const hi = await loadGLB(this.scHiUrl, () => {}, this.ren.ktxAny())
        if (token !== this.circuitToken) { disposeTree(hi.scene); disposeTree(g.scene); return }
        hi.scene.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; for (const mt of [m.material].flat() as Mat[]) if (!mats.includes(mt)) mats.push(mt); m.geometry.dispose() })
      } catch (e) { dlog('safety car HD : ' + (e as Error).message) }
      if (mats.length) bindLivery(g.scene, mats, this.shared)
      if (token !== this.circuitToken) { disposeTree(g.scene); return }
      const sc = new THREE.Group(); sc.add(g.scene); sc.matrixAutoUpdate = false; sc.name = 'safety_car'
      g.scene.traverse(o => { if (/safelight|sc_light|^led/i.test(o.name)) this.scLights.push(o) })
      if (!this.scLights.length) {
        const lm = [0xff8a00, 0xffb000].map(c => new THREE.MeshBasicMaterial({ color: c })), lg = new THREE.BoxGeometry(0.42, 0.07, 0.16)
        for (let k = 0; k < 2; k++) { const m = new THREE.Mesh(lg, lm[k]); m.position.set(k ? 0.24 : -0.24, 1.35, -0.4); sc.add(m); this.scBar.push(m) }
      }
      sc.visible = false; this.root.add(sc); this.sc = sc
    } catch (e) { dlog('safety car : ' + (e as Error).message) }
    finally { this.scBusy = false }
  }
  /** panneaux + ancres. Les noms contractuels sont relevés, les alias Spa aussi. */
  async loadLamps(url: string, _sim: RaceSim) {
    try {
      const token = this.circuitToken
      const g = await loadGLB(url, () => {}, this.ren.ktxAny())
      if (token !== this.circuitToken) { disposeTree(g.scene); return }
      g.scene.traverse(o => { const m = /^marshal_(\d+)_(yellow|blue|red|green)$/.exec(o.name); if (!m) return
        const n = Number(m[1]), rec = this.lamps.get(n) ?? {}
        const mesh = (o as THREE.Mesh).isMesh ? o as THREE.Mesh : o.getObjectByProperty('isMesh', true) as THREE.Mesh
        if (!mesh) return
        o.visible = false; rec[m[2]] = o as THREE.Mesh; this.lamps.set(n, rec)
      })
      this.root.add(g.scene)
      collectAnchors(g.scene, this.anchors)
      dlog('panneaux commissaires : ' + this.lamps.size + ' postes · ancres ' + this.anchors.size)
    } catch (e) { dlog('panneaux commissaires : ' + (e as Error).message) }
  }
  /** scène du circuit : on relève les ancres mesurées; les signaux de rôle ambigu restent non pilotés. */
  adoptScene(root: THREE.Object3D) {
    collectAnchors(root, this.anchors)
    dlog('ancres circuit : ' + this.anchors.size)
  }
  private setLamp(n: number, col: string, on: boolean) {
    const rec = this.lamps.get(n); if (!rec) return
    for (const [k, o] of Object.entries(rec)) {
      const vis = on && k === col; o.visible = vis
      if (!vis) continue
      const mesh = (o as THREE.Mesh).isMesh ? o as THREE.Mesh : o.getObjectByProperty('isMesh', true) as THREE.Mesh
      const mt = mesh?.material as Mat
      if (!mt?.emissive) continue
      const ex = (mt.userData ?? {}) as { w11_on_color?: number[]; w11_on_intensity?: number }
      const c = ex.w11_on_color ?? ({ yellow: [1, 0.8, 0], blue: [0.1, 0.3, 1], red: [1, 0.05, 0.02], green: [0.1, 1, 0.2] } as Record<string, number[]>)[k]
      mt.emissive.setRGB(c[0], c[1], c[2]); mt.emissiveIntensity = ex.w11_on_intensity ?? 6
    }
  }
  update(sim: RaceSim, dt: number, cam: THREE.Camera) {
    if (!this.ready) return
    const t = performance.now() / 1000
    // budget HD : seules les voitures les plus proches de la caméra (et à moins de LOD_HI m) passent en haute définition
    cam.getWorldPosition(this.camPos)
    const fov = Math.max(3, Math.min(120, (cam as THREE.PerspectiveCamera).fov || 60))
    const zoom = this.tvBoost ? Math.max(0.8, Math.min(8, Math.tan(Math.PI / 6) / Math.tan(fov * Math.PI / 360))) : 1
    // Réserver les places détaillées aux voitures visibles. Les rétros gardent le modèle distant.
    const rank = this.rank
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
    let visible = 0
    for (const entry of rank) {
      const r = entry.v.r
      this.bounds.center.set(r.wx, r.wy + .55, r.wz)
      entry.d = this.camPos.distanceTo(this.bounds.center) / zoom
      entry.onScreen = !absent(r, sim.t) && this.frustum.intersectsSphere(this.bounds)
      if (entry.onScreen && entry.d < LOD1) visible++
      // Un concurrent doit se rapprocher de 12 % pour déloger un modèle déjà détaillé.
      entry.score = entry.d * (entry.promoted ? .88 : 1) + (entry.onScreen ? 0 : 1e5)
    }
    rank.sort((a,b) => a.score - b.score)
    this.denseGrid = visible >= (this.denseGrid ? 8 : 10)
    const budget = fieldBudget(this.ren.q.name, this.ren.mobile, this.perf, this.tvBoost, this.denseGrid)
    const far = budget.far * zoom
    let nh = 0, n1 = 0
    // v38 : téléphone → plateau révélé progressivement (2 voitures toutes les 120 ms, les plus proches d'abord) : envois GPU étalés sur ~1 s
    if (this.reveal < rank.length) { this.revealT += dt; if (this.revealT > 0.12) { this.revealT = 0; this.reveal += 2 } }
    this.hidden.clear(); for (let i = this.reveal; i < rank.length; i++) this.hidden.add(rank[i].v)
    for (const entry of rank) {
      const { v, d, onScreen } = entry
      const L = v.obj.levels
      const eligible = onScreen && !this.hidden.has(v)
      const midRange = v.hasHi ? LOD1 : LOD1_NOHI
      const hi = eligible && v.hasHi && nh < budget.high && d < LOD_HI * (v.obj.getCurrentLevel() === 0 && entry.promoted ? 1 : .92)
      const mid = eligible && !hi && n1 < budget.mid && d < midRange * (entry.promoted ? 1 : .92)
      if (hi) nh++
      if (mid) n1++
      entry.promoted = hi || mid
      if (v.hasHi) L[1].distance = hi ? LOD_HI * zoom : 0
      L[L.length - 2].distance = entry.promoted ? midRange * zoom : 0
      L[L.length - 1].distance = far
      L[L.length - 1].hysteresis = .06
    }
    for (const v of this.views) {
      const r = v.r
      if (v.tyreCompound !== r.tyre.c) { v.tyreCompound = r.tyre.c; setTyreCompoundColor(v.tyreMaterials, v.tyreCompound); for (const t of v.tw) { t.u.uPaintC.value.set(tyreCompoundColor(r.tyre.c)); t.u.uPattern.value = treadPattern(r.tyre.c) } }
      { const pv = (r as Racer & { _bv?: number })._bv; v.brk = pv != null && (pv - r.v) / Math.max(0.016, dt) > 3; (r as Racer & { _bv?: number })._bv = r.v } // décélération > 3 m/s² = freinage (feux plus vifs)
      { // feu de pluie : fixe sur piste mouillée, clignote en récupération (décélération) et au limiteur des stands
        const pv2 = (r as Racer & { _hv?: number })._hv, dec = pv2 != null ? (pv2 - r.v) / Math.max(0.016, dt) : 0; (r as Racer & { _hv?: number })._hv = r.v
        v.harv = dec > 2.5 && r.v > 25 ? 0.4 : Math.max(0, v.harv - dt)
        const lim = r.mode === 'pit'
        v.obj.userData.rain75 = rainLightState(this.wet > 0.15, v.harv > 0, lim && r.v > 1, t, (r.i % 7) * 0.13)
        setRearLights(v.rl,v.obj.userData.rain75,this.nightK) }
      v.obj.visible = !absent(r, sim.t) && !this.hidden.has(v)
      v.blob.visible = v.obj.visible
      if (!v.obj.visible) continue
      { const k = (r.dmg.fw > 0.6 ? 1 : 0) + (r.dmg.rw > 0.6 ? 2 : 0)   // aileron arraché : la pièce disparaît (les débris tombent sur la piste)
        if (k !== v.dmgK) { v.dmgK = k; for (const o of v.fw) o.visible = !(k & 1); for (const o of v.rw) o.visible = !(k & 2) } }
      const phase = (r as Racer & { pitPhase?: string }).pitPhase ?? ''
      const jacked = phase === 'jack' || phase === 'guns' || phase === 'off' || phase === 'on' || phase === 'drop'
      if (r.q) {
        qT.set(r.q[0], r.q[1], r.q[2], r.q[3]).normalize(); m4.makeRotationFromQuaternion(qT)
      } else {
        const prev = (r as Racer & { _pv?: number })._pv
        const ax = prev != null ? (r.v - prev) / Math.max(0.016, dt) : 0
        ;(r as Racer & { _pv?: number })._pv = r.v
        const pitchT = Math.max(-0.055, Math.min(0.07, -ax * 0.0032))
        const rollT = Math.max(-0.07, Math.min(0.07, -r.lat * 0.01 - (r.steer ?? 0) * 0.045))
        v.pitch += (pitchT - v.pitch) * Math.min(1, dt * 6)
        v.roll += (rollT - v.roll) * Math.min(1, dt * 6)
        vy.set(r.nx, r.ny, r.nz).normalize(); vz.set(-r.hx, 0, -r.hz); vz.addScaledVector(vy, -vz.dot(vy)).normalize(); vx.crossVectors(vy, vz)
        m4.makeBasis(vx, vy, vz)
        eT.set(v.pitch, 0, v.roll); mR.makeRotationFromEuler(eT); m4.multiply(mR)
      }
      m4.setPosition(r.wx, r.wy + (jacked ? 0.09 : 0), r.wz)
      v.obj.matrix.copy(m4); v.obj.matrixWorldNeedsUpdate = true
      // Keep projected contact on the banked road when the body pitches,
      // rolls or rises on the jacks. Preserve yaw from the actual pose.
      vy.set(r.nx,r.ny,r.nz)
      if (vy.lengthSq() > .5) {
        vy.normalize()
        vz.setFromMatrixColumn(m4,2)
        vx.crossVectors(vy,vz).normalize()
        vz.crossVectors(vx,vy)
        v.blob.matrix.makeBasis(vx,vy,vz)
      } else v.blob.matrix.copy(m4)
      v.blob.matrix.setPosition(r.wx,r.wy+.021,r.wz)
      v.blob.matrixWorldNeedsUpdate=true
      v.obj.updateWorldMatrix(true, false)
      v.obj.update(cam)
      v.blob.visible = v.obj.getCurrentLevel() < v.obj.levels.length - 1
      v.spin -= r.v / 0.33 * dt
      if (v.tw.length && v.obj.getCurrentLevel() <= (v.hasHi ? 1 : 0)) {
        const car = sim.hybridOn && sim.drives(r) ? sim.vehicleOf(r) : null
        updateFieldTyres(v.tw, car, sim.wearOf(r), r.tyre.flat, r.v, v.spin, jacked, dt)
      }
      v.steerVis += (wheelSteerAngle(r) - v.steerVis) * Math.min(1, dt * 14)
      if (!v.blob.visible) continue
      const steer = v.steerVis
      const wheelsOff = phase === 'off'
      for (const w of v.wheels) { w.spin.visible = !wheelsOff; w.spin.rotation.x = w.spin0 + v.spin; if (w.steer) w.steer.rotation.y = w.steer0 + steer }
      // DRS : ouvert quand il est accordé ET que la voiture est dans une zone ; ouverture / fermeture ≈ 0,12 s
      const drsT = r.drs && sim.inZone(r.s) ? 1 : 0
      if (v.drsPos !== drsT && v.drsPivots.length) { v.drsPos += Math.sign(drsT - v.drsPos) * Math.min(Math.abs(drsT - v.drsPos), dt * 8); const a = v.drsPos * DRS_RAD; for (const pv of v.drsPivots) pv.rotation.x = a }
    }
    if (this.sc) {
      const S = sim.ctrl.sc, on = S.active && S.mode !== 'park'; this.sc.visible = on
      if (on) {
        vy.set(0, 1, 0); vz.set(-S.hx, 0, -S.hz).normalize(); vx.crossVectors(vy, vz)
        m4.makeBasis(vx, vy, vz).setPosition(S.wx, S.wy, S.wz); this.sc.matrix.copy(m4); this.sc.matrixWorldNeedsUpdate = true
        const ph = Math.floor(t * 4) % 2
        if (this.scBar.length) { this.scBar[0].visible = S.lights && ph === 0; this.scBar[1].visible = S.lights && ph === 1 }
        for (let i = 0; i < this.scLights.length; i++) this.scLights[i].visible = !!S.lights && (i % 2 === ph)
      }
    }
    for (const p of sim.ctrl.posts) {
      const pan = p.panel
      const blink = pan === 'double' ? Math.floor(t * 4) % 2 === 0 : pan === 'sc' || pan === 'vsc' ? Math.floor(t * 2) % 2 === 0 : true
      const col = pan === 'yellow' || pan === 'double' || pan === 'sc' || pan === 'vsc' ? 'yellow' : pan === 'blue' ? 'blue' : pan === 'red' ? 'red' : pan === 'green' ? 'green' : ''
      const key = col + (blink ? 1 : 0)
      if (this.lampState.get(p.n) !== key) { this.lampState.set(p.n, key); this.setLamp(p.n, col, !!col && blink) }
    }
    paintLight(this.anchors.get('anchor_pit_exit_light')?.node ?? this.anchors.get('pit_exit_light')?.node, sim.ctrl.pitExitGreen())
    paintLight(this.anchors.get('anchor_pit_box_light')?.node, sim.ctrl.boxLight === 'green')
    this.paintExitLamp(sim)
    this.ensureBoards(sim)
    if (this.boards) {
      const blink = Math.floor(t * 4) % 2 === 0
      const col: Record<string, number> = { yellow: 0xffcc00, double: 0xffaa00, blue: 0x1e6bff, red: 0xff2208, green: 0x20ff60, sc: 0xffcc00, vsc: 0xffcc00 }
      for (const b of this.boards) {
        const p = sim.ctrl.posts.find(q => q.n === b.n)
        const pan = p?.panel ?? 'off'
        const on = pan !== 'off' && pan !== 'chequered' && (pan !== 'double' || blink)
        b.mat.emissive.setHex(on ? (col[pan] ?? 0xffcc00) : 0x000000)
        b.mat.emissiveIntensity = on ? 3.4 : 0
      }
    }
    // crics : rotation procédurale autour du pivot (clips Blender lus tels quels s'ils existent, jamais une vidéo générée)
    const up = sim.player.pitPhase === 'jack' || sim.player.pitPhase === 'guns' || sim.player.pitPhase === 'off' || sim.player.pitPhase === 'on' || sim.player.pitPhase === 'drop'
    for (const name of ['anchor_jack_front', 'anchor_jack_rear']) {
      const n = this.anchors.get(name)?.node; if (!n) continue
      if (this.jack0.get(name) === undefined) this.jack0.set(name, n.rotation.x)
      const base = this.jack0.get(name)!
      const target = base + (up ? (name.endsWith('rear') ? -0.16 : 0.16) : 0)
      n.rotation.x += (target - n.rotation.x) * Math.min(1, dt * 8)
    }
  }
  /** feux arrière des IA sous la pluie (emplacements 1..19 de RearGlow ; 0 = joueur, géré par le renderer) */
  glows(rg: RearGlow, cam: THREE.Vector3, wet: number) {
    let k = 1
    for (const v of this.views) {
      const r = v.r; if (!v.obj.visible || r.v < 2) continue
      const M = v.obj.matrixWorld.elements, h = Math.hypot(M[8], M[10]) || 1, fx = -M[8] / h, fz = -M[10] / h   // cap réel de la caisse rendue
      rg.set(k++, M[12] - fx * 2.62, M[13] + 0.03, M[14] - fz * 2.62, fx, fz, wet * (0.45 + (v.brk ? 1.1 : 0)), cam)
    }
    rg.hideFrom(k)
  }
  gpuBytes() {
    const geos = new Set<THREE.BufferGeometry>(), src = new Set<unknown>(); let tex = 0, geo = 0
    this.root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      if (!geos.has(m.geometry)) { geos.add(m.geometry); for (const a of Object.values(m.geometry.attributes)) geo += (a as THREE.BufferAttribute).array?.byteLength ?? 0; geo += m.geometry.index?.array.byteLength ?? 0 }
      for (const mt of [m.material].flat()) { if (this.shared.has(mt)) continue; for (const val of Object.values(mt)) { const tx = val as THREE.Texture; if (!tx?.isTexture || src.has(tx.source)) continue; src.add(tx.source)
        const im = tx.image as { width?: number; height?: number } | undefined; tex += (im?.width ?? 0) * (im?.height ?? 0) * ((tx as THREE.CompressedTexture).isCompressedTexture ? 1 : 4) * 1.33 } } })
    return { tex, geo }
  }
  dispose() {
    this.root.removeFromParent(); disposeTree(this.root)
    for (const p of this.protos.values()) { if (p.l0) disposeTree(p.l0); disposeTree(p.l1); disposeTree(p.l2) }
    this.unbindLights.clear(); this.protos.clear(); this.shared.clear(); this.rank.length = 0; this.hidden.clear()
    this.views = []; this.ready = false
  }
}
