/** DOK-7 · intérieur des garages d'équipe (Spa : les 9 garages hors joueur, coque garages_lod).
 *
 *  Le kit (public/pitcrew/garage_kit.glb, tiré du garage du joueur) est déjà dans le repère « garage_local » de pits.json :
 *  origine au milieu de la façade, +Z vers la voie, profondeur vers -Z, baie de la voiture 1 en +X (6,39 m), voiture 2 en miroir.
 *  Disposition calquée sur un garage F1 (source/docs/RESEARCH_PITSTOP.md) : chandelles et ventilateur de refroidissement à la
 *  voiture, portique d'écrans au-dessus du nez, établis et rack de pneus contre les cloisons, bureau des ingénieurs au milieu
 *  (4 iMac), poste de télémétrie au fond, chariot d'azote, support d'aileron, couvertures chauffantes.
 *
 *  Coût : chaque primitive du kit devient UN InstancedMesh couvrant tous les garages (≈ 30 appels pour 9 garages, au lieu de ≈ 900
 *  en copies), plus une variante miroir pour les objets d'une baie. Ingénieurs : 3 par garage, animés seulement à < 150 m. */
import * as THREE from 'three'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'
import { loadGLB, type Renderer } from './renderer.ts'
import { dlog } from '../diag.ts'
import { urlQ } from '../urlq.ts'

export interface GarageSlot { team: string; pos: number[]; yaw: number; seats?: { pos: number[]; npc_yaw: number; clips?: string[] }[]; kit?: boolean }
/** objets propres à une baie (copiés en miroir dans la baie de la voiture 2) */
const PER_CAR = /car1|tyre_blanket/
/** petits objets (détail visible de près seulement) */
const SMALL = /imac|nitrogen|telemetry|workbench|cooling_fan|front_wing_stand|tyre_blanket|tire_rack/
/** déjà portés par chaque case d'arrêt / inutiles dans un garage d'équipe */
const SKIP = /^(pitbox_light|driver_monitor_arm)/
/** ingénieurs : bureau (2, face aux iMac) et télémétrie (1) — repère garage_local */
const ENG = [{ x: -1.3, z: -5.05, yaw: Math.PI, clip: 'type_laptop' }, { x: 1.3, z: -5.05, yaw: Math.PI, clip: 'look_screen' }, { x: 0.6, z: -12.55, yaw: Math.PI, clip: 'look_screen' }]
const MX = new THREE.Matrix4().makeScale(-1, 1, 1)

function mirrored(g: THREE.BufferGeometry) {
  const m = g.clone(); m.applyMatrix4(MX)
  const idx = m.index
  if (idx) { for (let i = 0; i + 2 < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a) } idx.needsUpdate = true }
  const t = m.getAttribute('tangent') as THREE.BufferAttribute | undefined
  if (t) { for (let i = 0; i < t.count; i++) t.setW(i, -t.getW(i)); t.needsUpdate = true }
  return m
}

/** miroir X d'une géométrie non indexée (Float32) : sommets 2 et 3 de chaque triangle échangés, signe des tangentes inversé */
function mirrorFlat(g: THREE.BufferGeometry) {
  g.applyMatrix4(MX)
  const n = g.getAttribute('position').count
  for (const k of Object.keys(g.attributes)) { const a = g.getAttribute(k) as THREE.BufferAttribute, w = a.itemSize, arr = a.array as Float32Array
    for (let t = 0; t + 2 < n; t += 3) for (let c = 0; c < w; c++) { const i1 = (t + 1) * w + c, i2 = (t + 2) * w + c, v = arr[i1]; arr[i1] = arr[i2]; arr[i2] = v } }
  const tg = g.getAttribute('tangent') as THREE.BufferAttribute | undefined
  if (tg) for (let i = 0; i < tg.count; i++) tg.setW(i, -tg.getW(i))
  return g
}

/** copie non indexée en Float32 (attributs quantifiés « dé-normalisés ») : fusion possible entre pièces d'origines différentes */
function floatGeo(g: THREE.BufferGeometry) {
  const src = g.index ? g.toNonIndexed() : g, out = new THREE.BufferGeometry()
  for (const k of Object.keys(src.attributes)) {
    const a = src.getAttribute(k) as THREE.BufferAttribute, n = a.count, w = a.itemSize, arr = new Float32Array(n * w)
    for (let i = 0; i < n; i++) { arr[i * w] = a.getX(i); if (w > 1) arr[i * w + 1] = a.getY(i); if (w > 2) arr[i * w + 2] = a.getZ(i); if (w > 3) arr[i * w + 3] = a.getW(i) }
    out.setAttribute(k, new THREE.BufferAttribute(arr, w))
  }
  if (src !== g) src.dispose()
  return out
}

export class GarageDress {
  group = new THREE.Group()
  private mixers: { mx: THREE.AnimationMixer; p: THREE.Vector3; o: THREE.Object3D }[] = []
  private teamMats = new Map<string, THREE.Material>()
  private teamMat(ktx: ReturnType<Renderer['ktxAny']>, src: THREE.Material, team: string) {
    let m = this.teamMats.get(team)
    if (!m) { const mm = src.clone() as THREE.MeshStandardMaterial; m = mm; this.teamMats.set(team, mm)
      void ktx.loadAsync(`./assets/spa_pits/textures/team_${team}.ktx2`).then(t => { const o = (src as THREE.MeshStandardMaterial).map; t.flipY = o?.flipY ?? false; t.colorSpace = THREE.SRGBColorSpace; if (o) { t.wrapS = o.wrapS; t.wrapT = o.wrapT } mm.map = t; mm.needsUpdate = true }).catch(() => {}) }
    return m
  }
  calls = 0
  constructor() { this.group.name = 'garage_dress' }
  static enabled() { return urlQ().get('garagekit') !== '0' }

  async build(ren: Renderer, slots: GarageSlot[], alive: () => boolean) {
    if (!slots.length) return
    const ktx = ren.ktxAny()
    const kit = await loadGLB('./pitcrew/garage_kit.glb', () => {}, ktx)
    if (!alive()) return
    const root = kit.scene; root.updateMatrixWorld(true)
    const F = slots.map(s => new THREE.Matrix4().makeRotationY(s.yaw).setPosition(s.pos[0], s.pos[1], s.pos[2]))
    type B = { geo: THREE.BufferGeometry; mat: THREE.Material; mir: boolean; list: THREE.Matrix4[]; si: number[]; range: number }
    const buckets = new Map<string, B>()
    const push = (key: string, geo: THREE.BufferGeometry, mat: THREE.Material, mir: boolean, m: THREE.Matrix4, si: number, range: number) => {
      let b = buckets.get(key); if (!b) { b = { geo, mat, mir, list: [], si: [], range }; buckets.set(key, b) }
      b.list.push(m); b.si.push(si)
    }
    this.slotP = F.map(f => new THREE.Vector3(0, 1.2, -6).applyMatrix4(f))
    // pièces sans couleurs d'équipe : géométries d'un même matériau fusionnées dans le repère du garage (une primitive instanciée
    // par matériau × miroir × portée au lieu d'une par pièce)
    type P = { mat: THREE.Material; mir: boolean; range: number; geos: THREE.BufferGeometry[] }
    const pieces = new Map<string, P>()
    const addPiece = (mat: THREE.Material, mir: boolean, range: number, g: THREE.BufferGeometry) => {
      const k = mat.uuid + '|' + mir + '|' + range; let q = pieces.get(k); if (!q) { q = { mat, mir, range, geos: [] }; pieces.set(k, q) } q.geos.push(g) }
    root.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return
      let top: THREE.Object3D = o; while (top.parent && top.parent !== root) top = top.parent
      if (SKIP.test(top.name)) return
      const per = PER_CAR.test(top.name), L = m.matrixWorld, range = SMALL.test(top.name) ? 48 : 115
      const mat0 = m.material as THREE.Material, team = mat0.name === 'team_atlas'
      const key = m.geometry.uuid + '|' + mat0.uuid
      if (!team) { addPiece(mat0, false, range, floatGeo(m.geometry).applyMatrix4(L)); if (per) addPiece(mat0, true, range, mirrorFlat(floatGeo(m.geometry).applyMatrix4(L))); return }
      F.forEach((f, si) => {
        if (slots[si].kit === false) return
        // matériau aux couleurs de l'équipe (même atlas que le garage du joueur : textures/team_<id>.ktx2)
        const mat = this.teamMat(ktx, mat0, slots[si].team), k = key + '|' + slots[si].team
        push(k, m.geometry, mat, false, f.clone().multiply(L), si, range)
        if (per) push(k + '|m', m.geometry, mat, true, f.clone().multiply(MX).multiply(L).multiply(MX), si, range)
      })
    })
    const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js')
    const mergeList = (l: THREE.BufferGeometry[]) => {
      if (l.length === 1) return l[0]
      const keys = Object.keys(l[0].attributes).filter(k => l.every(q => q.getAttribute(k) && q.getAttribute(k).itemSize === l[0].getAttribute(k).itemSize))
      for (const q of l) for (const k of Object.keys(q.attributes)) if (!keys.includes(k)) q.deleteAttribute(k)
      const g = mergeGeometries(l, false); for (const q of l) q.dispose(); return g
    }
    const kitSlots = F.map((f, si) => ({ f, si })).filter(q => slots[q.si].kit !== false)
    for (const q of pieces.values()) {
      const geo = mergeList(q.geos); if (!geo || !kitSlots.length) continue
      const im = new THREE.InstancedMesh(geo, q.mat, kitSlots.length), list = kitSlots.map(k => k.f)
      list.forEach((m, i) => im.setMatrixAt(i, m))
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox()
      im.castShadow = false; im.receiveShadow = true; im.matrixAutoUpdate = false
      im.name = 'kit_' + (q.mir ? 'm_' : '') + this.calls
      this.group.add(im); this.calls++
      this.live.push({ im, list, si: kitSlots.map(k => k.si), range: q.range })
    }
    const mirGeo = new Map<THREE.BufferGeometry, THREE.BufferGeometry>()
    const teamSet = new Set(this.teamMats.values()), merged = new Map<THREE.Material, THREE.BufferGeometry[]>()
    for (const b of buckets.values()) {
      let geo = b.geo
      if (b.mir) { let g = mirGeo.get(b.geo); if (!g) { g = mirrored(b.geo); mirGeo.set(b.geo, g) } geo = g }
      // pièces aux couleurs d'équipe : une géométrie fusionnée par équipe (1 appel par garage au lieu d'un par pièce)
      if (teamSet.has(b.mat)) { let l = merged.get(b.mat); if (!l) { l = []; merged.set(b.mat, l); this.teamSlot.set(b.mat, b.si[0]) } for (const m of b.list) l.push(floatGeo(geo).applyMatrix4(m)); continue }
    }
    if (merged.size) {
      for (const [mat, l] of merged) {
        const g = mergeList(l); if (!g) continue
        const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = 'kit_team'; this.group.add(mesh); this.calls++
        this.teamMeshes.push({ mesh, si: this.teamSlot.get(mat) ?? 0 })
      }
    }
    dlog(`garages d'équipe : ${slots.filter(q => q.kit !== false).length} intérieurs, ${this.calls} appels (instanciés)`)
    // ingénieurs
    try {
      const src = await loadGLB('./assets/spa_pits/npc_engineer.glb', () => {}, ktx)
      if (!alive()) return
      const anims = (src as unknown as { animations?: THREE.AnimationClip[] }).animations ?? []
      slots.forEach((s, si) => {
        const tex = ktx.loadAsync(`./assets/spa_pits/npc_tex/npc_engineer_${s.team}_1024.ktx2`).then(t => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; return t as THREE.Texture }).catch(() => null)
        const mats = new Map<THREE.Material, THREE.Material>()
        // muret des stands : trois postes par équipe (directeur, ingénieurs de stratégie), assis face à la piste
        const wall = (s.seats ?? []).slice(0, 2).map((q, k) => ({ x: 0, z: 0, yaw: q.npc_yaw + Math.PI, clip: q.clips?.[k % (q.clips?.length || 1)] ?? 'pitwall_watch', w: q.pos }))
        for (const e of [...(s.kit === false ? [] : ENG.map(q => ({ ...q, w: null as number[] | null }))), ...wall]) {
          const npc = SkeletonUtils.clone(src.scene) as THREE.Object3D
          npc.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = false
            const sm = m.material as THREE.MeshStandardMaterial; let mt = mats.get(sm)
            if (!mt) { mt = sm.clone(); mats.set(sm, mt); void tex.then(t => { if (t) { (mt as THREE.MeshStandardMaterial).map = t; mt!.needsUpdate = true } }) }
            m.material = mt })
          const p = e.w ? new THREE.Vector3(e.w[0], e.w[1], e.w[2]) : new THREE.Vector3(e.x, 0, e.z).applyMatrix4(F[si])
          npc.position.copy(p); npc.rotation.y = e.w ? e.yaw : s.yaw + e.yaw
          this.group.add(npc)
          const clip = THREE.AnimationClip.findByName(anims, e.clip) ?? THREE.AnimationClip.findByName(anims, 'idle')
          if (!clip) continue
          const mx = new THREE.AnimationMixer(npc), act = mx.clipAction(clip)
          act.time = (si * 1.7 + e.x) % clip.duration; act.timeScale = 0.9 + ((si * 7) % 5) * 0.05; act.play(); mx.update(0)
          this.mixers.push({ mx, p, o: npc })
        }
      })
    } catch (e) { dlog('ingénieurs des garages : ' + (e as Error).message) }
  }
  /** garages proches seulement (petits objets < 48 m, mobilier < 115 m) : instances réécrites 4 fois par seconde */
  private live: { im: THREE.InstancedMesh; list: THREE.Matrix4[]; si: number[]; range: number }[] = []
  private teamMeshes: { mesh: THREE.Mesh; si: number }[] = []
  private teamSlot = new Map<THREE.Material, number>()
  private slotP: THREE.Vector3[] = []
  private lodT = 0
  update(dt: number, cam: THREE.Vector3) {
    if ((this.lodT -= dt) <= 0 && this.slotP.length) {
      this.lodT = 0.25
      const d = this.slotP.map(p => p.distanceTo(cam))
      for (const L of this.live) {
        let n = 0
        for (let i = 0; i < L.list.length; i++) if (d[L.si[i]] < L.range) L.im.setMatrixAt(n++, L.list[i])
        if (n !== L.im.count || n) { L.im.count = n; L.im.instanceMatrix.needsUpdate = true }
        L.im.visible = n > 0
      }
      for (const t of this.teamMeshes) t.mesh.visible = d[t.si] < 115
    }
    for (const m of this.mixers) { const d2 = m.p.distanceToSquared(cam); m.o.visible = d2 < 85 * 85; if (d2 < 150 * 150) m.mx.update(dt) }
  }
}

// ============================================================================ autres circuits : garages ouverts
/** DOK-7 · circuits sans pits.json : pour chaque équipe dont la façade est trouvée (pitCrew.computeFrames → open), on découpe la porte
 *  du bâtiment du circuit (triangles subdivisés au besoin, la découpe suit le contour à ≈ 0,4 m), on y glisse la coque du garage
 *  d'équipe de Spa (garages_lod, sol, cloisons, plafond, éclairage — fusionnée : 2 appels) et le même aménagement instancié. */
export interface CutSlot { o: { x: number; z: number }; y: number; yaw: number }
let cuts: { x: number; z: number; y: number; c: number; s: number }[] = []
let cutW = 9.1, cutH = 4.4, cutD = 14.2
const doneCut = new WeakSet<THREE.Object3D>()
export const cutLog: string[] = []
export function resetGarageCuts() { cuts = [] }
export function setGarageCuts(slots: CutSlot[], halfW: number, height: number, depth: number) {
  cuts = slots.map(q => ({ x: q.o.x, z: q.o.z, y: q.y, c: Math.cos(q.yaw), s: Math.sin(q.yaw) })); cutW = halfW; cutH = height; cutD = depth
}
/** à appeler sur la piste puis sur chaque tuile liée */
export function cutGarageFronts(root: THREE.Object3D) {
  if (!cuts.length) return 0
  root.updateWorldMatrix(true, true)
  let n = 0
  const box = new THREE.Box3(), p = new THREE.Vector3()
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh || doneCut.has(m) || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return
    const im = m as unknown as THREE.InstancedMesh
    if (im.isInstancedMesh) { doneCut.add(m); const k = cutInstances(im); if (k) { n += k; cutLog.push('inst ' + im.name + ':' + k) } return }
    if (!m.geometry?.getAttribute('position')) return
    doneCut.add(m)
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
    box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld)
    const near = cuts.filter(c => { p.set(c.x, c.y + cutH / 2, c.z); return box.distanceToPoint(p) < cutD + cutW })
    if (!near.length) return
    const r = cutMesh(m, near); if (r) { n += r; cutLog.push(m.name + ':' + r) }
  })
  if (n) dlog(`garages ouverts : ${n} triangles / instances de façade retirés (${cutLog.slice(-6).join(", ")}) · ouverture ±${cutW.toFixed(2)} m × ${cutH.toFixed(2)} m × ${cutD.toFixed(2)} m`)
  return n
}
/** rideaux / portes instanciés : l'instance dont le centre tombe dans l'ouverture est retirée (échelle nulle) */
function cutInstances(im: THREE.InstancedMesh) {
  if (!im.geometry.boundingBox) im.geometry.computeBoundingBox()
  const c0 = im.geometry.boundingBox!.getCenter(new THREE.Vector3()), M = new THREE.Matrix4(), p = new THREE.Vector3(), Z = new THREE.Matrix4().makeScale(0, 0, 0)
  let n = 0
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, M); p.copy(c0).applyMatrix4(M).applyMatrix4(im.matrixWorld)
    for (const c of cuts) {
      const dx = p.x - c.x, dz = p.z - c.z, lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c, ly = p.y - c.y
      if (Math.abs(lx) < cutW && ly > 0 && ly < cutH && lz < 1.4 && lz > -cutD) { im.setMatrixAt(i, Z); n++; break }
    }
  }
  if (n) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere() }
  return n
}
function cutMesh(m: THREE.Mesh, near: typeof cuts) {
  const geo = m.geometry, pos = geo.getAttribute('position'), idx = geo.index
  const names = Object.keys(geo.attributes), attrs = names.map(k => geo.getAttribute(k) as THREE.BufferAttribute)
  if (attrs.some(a => (a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute && !a.getX)) return 0
  const W = m.matrixWorld, v = new THREE.Vector3()
  // repère local de chaque garage : lx (le long de la façade), lz (vers la voie), ly (hauteur)
  const loc = (x: number, y: number, z: number, c: typeof cuts[0]) => { const dx = x - c.x, dz = z - c.z; return [dx * c.c - dz * c.s, y - c.y, dx * c.s + dz * c.c] }
  const inside = (q: number[]) => Math.abs(q[0]) < cutW && q[1] > 0.04 && q[1] < cutH && q[2] < 0.9 && q[2] > -cutD
  type V = { w: number[]; a: number[][] }
  const read = (i: number): V => { v.fromBufferAttribute(pos, i).applyMatrix4(W); return { w: [v.x, v.y, v.z], a: attrs.map(at => { const r = [at.getX(i)]; if (at.itemSize > 1) r.push(at.getY(i)); if (at.itemSize > 2) r.push(at.getZ(i)); if (at.itemSize > 3) r.push(at.getW(i)); return r }) } }
  const mid = (a: V, b: V): V => ({ w: a.w.map((x, k) => (x + b.w[k]) / 2), a: a.a.map((x, k) => x.map((y, j) => (y + b.a[k][j]) / 2)) })
  const groups = geo.groups.length ? geo.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }]
  const out: V[][][] = groups.map(() => [])
  let removed = 0, touched = false
  const emit = (gi: number, t: V[], depth: number) => {
    let hit: typeof cuts[0] | null = null, all = false, anyOverlap = false
    for (const c of near) {
      const q = t.map(x => loc(x.w[0], x.w[1], x.w[2], c))
      const mn = [0, 1, 2].map(k => Math.min(q[0][k], q[1][k], q[2][k])), mx = [0, 1, 2].map(k => Math.max(q[0][k], q[1][k], q[2][k]))
      if (mx[0] < -cutW || mn[0] > cutW || mx[1] < 0.04 || mn[1] > cutH || mn[2] > 0.9 || mx[2] < -cutD) continue
      anyOverlap = true; hit = c
      if (q.every(inside)) { all = true; break }
    }
    if (!anyOverlap) { out[gi].push(t); return }
    touched = true
    if (all) { removed++; return }
    const e = Math.max(...[0, 1, 2].map(k => Math.hypot(...t[k].w.map((x, j) => x - t[(k + 1) % 3].w[j]))))
    if (e < 0.15 || depth > 13) {
      const cw = [0, 1, 2].map(k => (t[0].w[k] + t[1].w[k] + t[2].w[k]) / 3)
      if (hit && inside(loc(cw[0], cw[1], cw[2], hit))) { removed++; return }
      out[gi].push(t); return
    }
    const ab = mid(t[0], t[1]), bc = mid(t[1], t[2]), ca = mid(t[2], t[0])
    emit(gi, [t[0], ab, ca], depth + 1); emit(gi, [ab, t[1], bc], depth + 1); emit(gi, [ca, bc, t[2]], depth + 1); emit(gi, [ab, bc, ca], depth + 1)
  }
  groups.forEach((g, gi) => { for (let t = g.start; t + 2 < g.start + g.count; t += 3) emit(gi, [0, 1, 2].map(k => read(idx ? idx.getX(t + k) : t + k)), 0) })
  if (!touched || !removed) return 0
  const total = out.reduce((a, l) => a + l.length * 3, 0)
  const ng = new THREE.BufferGeometry()
  names.forEach((k, ai) => {
    const src = attrs[ai], arr = new Float32Array(total * src.itemSize); let o = 0
    for (const l of out) for (const t of l) for (const vv of t) for (const x of vv.a[ai]) arr[o++] = x
    ng.setAttribute(k, new THREE.BufferAttribute(arr, src.itemSize))
  })
  let st = 0; out.forEach((l, gi) => { ng.addGroup(st, l.length * 3, groups[gi].materialIndex ?? 0); st += l.length * 3 })
  if (!geo.groups.length) ng.clearGroups()
  ng.computeBoundingBox(); ng.computeBoundingSphere()
  m.geometry = ng
  return removed
}

/** coques des garages (garages_lod de Spa) fusionnées, posées sur les repères des autres circuits */
export async function garageShells(ren: Renderer, slots: GarageSlot[]) {
  const g = await loadGLB('./assets/spa_pits/garages_lod.glb', () => {}, ren.ktxAny())
  const root = g.scene; root.updateMatrixWorld(true)
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>()
  let size: THREE.Box3 | null = null
  const v = new THREE.Vector3()
  for (const s of slots) {
    const node = root.getObjectByName('garage_lod_' + s.team) ?? root.getObjectByName('garage_lod_mercedes'); if (!node) continue
    const frame = node.parent && /_frame$/.test(node.parent.name) ? node.parent : node
    const inv = frame.matrixWorld.clone().invert()
    const F = new THREE.Matrix4().makeRotationY(s.yaw).setPosition(s.pos[0], s.pos[1], s.pos[2])
    node.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return
      const L = inv.clone().multiply(m.matrixWorld)
      const gl = floatGeo(m.geometry).applyMatrix4(L)   // Float32 d'abord : les positions quantifiées (int16 normalisés) seraient écrêtées à ±1
      // mobilier factice (cubes) retiré, comme à Spa ; le kit instancié le remplace
      const pa = gl.getAttribute('position'), lights = /lights/.test(m.name + (m.parent?.name ?? '')), keep: number[] = []
      for (let t = 0; t + 2 < pa.count; t += 3) { let x = 0, y = 0, z = 0; for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pa, t + k); x += v.x / 3; y += v.y / 3; z += v.z / 3 }
        if (!lights && Math.abs(x) < 8.6 && z > -13.2 && z < -0.8 && y > 0.08 && y < 1.9) continue
        if (!lights && z > -0.6) continue   // façade de la coque (bandeau, piliers) : celle du circuit reste, son bandeau d'équipe aussi
        keep.push(t, t + 1, t + 2) }
      gl.setIndex(keep)
      gl.computeBoundingBox(); if (!size) size = gl.boundingBox!.clone(); else size.union(gl.boundingBox!)
      gl.applyMatrix4(F)
      const mat = m.material as THREE.Material
      let l = parts.get(mat); if (!l) { l = []; parts.set(mat, l) } l.push(gl)
    })
  }
  const grp = new THREE.Group(); grp.name = 'garage_shells'
  const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js')
  for (const [mat, l] of parts) {
    // attributs communs seulement (mergeGeometries les exige identiques)
    const keys = Object.keys(l[0].attributes).filter(k => l.every(q => q.getAttribute(k)))
    for (const q of l) for (const k of Object.keys(q.attributes)) if (!keys.includes(k)) q.deleteAttribute(k)
    const mg = mergeGeometries(l, false); if (!mg) continue
    const mesh = new THREE.Mesh(mg, mat); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; grp.add(mesh)
  }
  return { grp, size: size as THREE.Box3 | null }
}
