/** Stands de Spa livrés par Ty (shared/assets/spa_pits). Monde déjà placé, sauf le garage joueur qui reçoit la pose de son équipe.
 *  Garage du joueur : PNJ animés (bureau, équipe), portes des tuiles retirées, repère de sortie pour game.garage.
 *  Absent du dépôt : on continue avec pitlane.json. */
import * as THREE from 'three'
import { GarageDress } from './garageDress.ts'
import { mergeStatic } from './mergeStatic.ts'
import { urlQ } from '../urlq.ts'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'
import type { Game } from '../core/game.ts'
import { disposeTree, loadGLB, type Renderer } from './renderer.ts'
import type { FieldView } from './fieldView.ts'
import { dlog } from '../diag.ts'

interface NpcSpot { id: string; kind: string; pos: number[]; yaw: number; clip?: string }
interface PitFile {
  pitlane?: { points_xyzs?: number[][]; entry_s?: number; exit_s?: number }
  pit_exit_lights?: { pos?: number[] }
  player_garage?: { npc_spots?: NpcSpot[] }
  doors?: { action: string; aabb_min: number[]; aabb_max: number[] }[]
  garages?: { team: string; frame?: { pos: number[]; yaw: number }; pit_stop?: { pos: number[]; heading?: number[] }; car_park?: number[][]; lod_node?: string; pitwall?: { seats?: { pos: number[]; npc_yaw: number; clips?: string[] }[] } }[]
}

const mixers: THREE.AnimationMixer[] = []
let spaPitRoot: THREE.Group | null = null, spaPitGeneration = 0
/** PNJ du garage (clips Mixamo) : à appeler à chaque image */
let dress: GarageDress | null = null
export function updateGarageAnims(dt: number, cam?: THREE.Vector3) { for (const m of mixers) m.update(dt); if (dress && cam) dress.update(dt, cam) }
export function resetSpaPits() {
  spaPitGeneration++; spaDoors = []
  for (const m of mixers) { m.stopAllAction(); m.uncacheRoot(m.getRoot()) }
  mixers.length = 0; dress = null
  if (spaPitRoot) { spaPitRoot.removeFromParent(); disposeTree(spaPitRoot); spaPitRoot = null }
}

const doneDoors = new WeakSet<THREE.Object3D>()
/** DOK-7 : garages d'équipe ouverts (pits.json → doors[], action « remove ») ; FIA et réserve restent fermés */
let spaDoors: { min: number[]; max: number[] }[] = []
const doneList = new WeakSet<THREE.Object3D>()
export function openDoorList(root: THREE.Object3D) {
  if (!spaDoors.length) return 0
  const v = new THREE.Vector3(); let removed = 0
  root.updateWorldMatrix(true, true)
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh || doneList.has(m) || !isDoor(o)) return
    doneList.add(m)
    const geo = m.geometry, pos = geo.getAttribute('position'), idx = geo.index
    if (!pos) return
    const n = idx ? idx.count : pos.count, keep: number[] = []
    for (let t = 0; t + 2 < n; t += 3) {
      let cx = 0, cy = 0, cz = 0
      for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m.matrixWorld); cx += v.x / 3; cy += v.y / 3; cz += v.z / 3 }
      if (spaDoors.some(d => cx > d.min[0] - 0.3 && cx < d.max[0] + 0.3 && cy > d.min[1] - 0.3 && cy < d.max[1] + 0.3 && cz > d.min[2] - 0.3 && cz < d.max[2] + 0.3)) { removed++; continue }
      for (let k = 0; k < 3; k++) keep.push(idx ? idx.getX(t + k) : t + k)
    }
    if (keep.length < n) geo.setIndex(keep)
  })
  if (removed) dlog('garages d\'équipe ouverts : ' + removed + ' triangles de porte retirés')
  return removed
}
const isDoor = (o: THREE.Object3D) => { let p: THREE.Object3D | null = o; for (let i = 0; p && i < 3; i++, p = p.parent) if (/box-door/i.test(p.name)) return true; return false }
/** retire les triangles de la porte (mesh box-door__far des tuiles de piste) devant le garage du joueur */
export function openGarageDoors(root: THREE.Object3D, g: { x: number; z: number; yaw: number } | null) {
  if (!g) return 0
  const sn = Math.sin(g.yaw), cs = Math.cos(g.yaw), v = new THREE.Vector3()
  let removed = 0
  root.updateWorldMatrix(true, true)
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh || doneDoors.has(m) || !isDoor(o)) return
    doneDoors.add(m)
    const geo = m.geometry, pos = geo.getAttribute('position'), idx = geo.index
    if (!pos) return
    m.updateWorldMatrix(true, false)
    const n = idx ? idx.count : pos.count
    const keep: number[] = []
    for (let t = 0; t + 2 < n; t += 3) {
      let cx = 0, cz = 0
      for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m.matrixWorld); cx += v.x / 3; cz += v.z / 3 }
      const dx = cx - g.x, dz = cz - g.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs
      if (Math.abs(lx) < 12 && lz > -16 && lz < 5) { removed++; continue }
      for (let k = 0; k < 3; k++) keep.push(idx ? idx.getX(t + k) : t + k)
    }
    if (keep.length < n) geo.setIndex(keep)
  })
  if (removed) dlog('garage joueur : ' + removed + ' triangles de porte retirés')
  return removed
}

/** DOK-7 : les garages simplifiés portent des cubes « mobilier » plats ; le kit instancié les remplace → on retire leurs triangles
 *  (repère garage_local : intérieur |x| < 8,6 m, z ∈ ]-13,2 ; -0,8[, hauteur 0,08–1,9 m ; sol, cloisons et fond restent) */
function clearLodInteriors(lod: THREE.Object3D, garages: NonNullable<PitFile['garages']>) {
  lod.updateWorldMatrix(true, true)
  const v = new THREE.Vector3(); let removed = 0
  for (const g of garages) {
    const node = lod.getObjectByName(g.lod_node || 'garage_lod_' + g.team); if (!node || !g.frame) continue
    const [px, py, pz] = g.frame.pos, cy = Math.cos(g.frame.yaw), sy = Math.sin(g.frame.yaw)
    node.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh || /lights/.test(m.name) || /lights/.test(m.parent?.name ?? '')) return
      const geo = m.geometry, pos = geo.getAttribute('position'), idx = geo.index; if (!pos) return
      const n = idx ? idx.count : pos.count, keep: number[] = []
      for (let t = 0; t + 2 < n; t += 3) {
        let x = 0, y = 0, z = 0
        for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m.matrixWorld); x += v.x / 3; y += v.y / 3; z += v.z / 3 }
        const dx = x - px, dz = z - pz, lx = dx * cy - dz * sy, lz = dx * sy + dz * cy, ly = y - py
        if (Math.abs(lx) < 8.6 && lz > -13.2 && lz < -0.8 && ly > 0.08 && ly < 1.9) { removed++; continue }
        for (let k = 0; k < 3; k++) keep.push(idx ? idx.getX(t + k) : t + k)
      }
      if (keep.length < n) { const g2 = geo.clone(); g2.setIndex(keep); m.geometry = g2 }
    })
  }
  dlog('garages simplifiés : ' + removed + ' triangles de mobilier factice retirés')
}

export async function loadSpaPits(game: Game, ren: Renderer, fview: FieldView, team: string) {
  const generation = ++spaPitGeneration
  const res = await fetch('./assets/spa_pits/pits.json')
  if (generation !== spaPitGeneration || !res.ok || !game.pit) return
  const pits = await res.json() as PitFile
  spaDoors = (pits.doors ?? []).filter(d => d.action === 'remove').map(d => ({ min: d.aabb_min, max: d.aabb_max }))
  openDoorList(ren.scene)
  const ktx = ren.ktxAny()
  const root = new THREE.Group(); root.name = 'spa_pits'; spaPitRoot = root; ren.scene.add(root)
  const add = async (url: string) => {
    try { const g = await loadGLB(url, () => {}, ktx); if (generation !== spaPitGeneration) { disposeTree(g.scene); return null }; root.add(g.scene); return g.scene }
    catch (e) { dlog('stands ' + url + ' : ' + (e as Error).message); return null }
  }
  const [lod, lights, stands] = await Promise.all([
    add('./assets/spa_pits/garages_lod.glb'),
    add('./assets/spa_pits/pit_exit_lights.glb'),
    add('./assets/spa_pits/pitwall_stands.glb'),
  ])
  if (generation !== spaPitGeneration) return
  if (lights) fview.adoptScene(lights)
  const mine = pits.garages?.find(g => g.team === team) ?? pits.garages?.[0]
  if (lod && GarageDress.enabled()) clearLodInteriors(lod, pits.garages ?? [])
  // DOK-7 : intérieurs des garages d'équipe (kit instancié + ingénieurs), sans attendre le garage du joueur
  if (GarageDress.enabled()) { const d = new GarageDress(); dress = d; root.add(d.group)
    const slots = (pits.garages ?? []).filter(g => g.frame).map(g => ({ team: g.team, pos: g.frame!.pos, yaw: g.frame!.yaw, seats: g.pitwall?.seats, kit: g !== mine }))
    void d.build(ren, slots, () => generation === spaPitGeneration).catch(e => dlog('garages d\'équipe : ' + (e as Error).message)) }
  const garage = await add('./assets/spa_pits/garage_player.glb')
  if (generation !== spaPitGeneration) return
  if (garage && mine?.frame) {
    garage.position.set(mine.frame.pos[0], mine.frame.pos[1], mine.frame.pos[2])
    garage.rotation.y = mine.frame.yaw
    fview.adoptScene(garage)
    const hide = lod?.getObjectByName(mine.lod_node || 'garage_lod_' + mine.team)
    if (hide) hide.visible = false
    // DOK-7 : crics et pistolets ne sont plus posés à l'avance sur la case (les mécaniciens les apportent) ; panneau des positions retiré
    for (const n of ['jack_front', 'jack_rear', 'timing_tower', 'pitbox_stop']) { const o = garage.getObjectByName(n); if (o) o.visible = false }
    garage.traverse(o => { if (/^wheelgun_car[12]_/.test(o.name)) o.visible = false })
    // repère du garage pour la sortie de la voiture et la caméra intérieure (local : +Z vers la voie, +X vers l'entrée de la voie)
    const car1 = mine.car_park?.[0]
    if (car1 && mine.pit_stop) {
      const fr = mine.frame, sn = Math.sin(fr.yaw), cs = Math.cos(fr.yaw)
      const h = mine.pit_stop.heading ?? [-cs, 0, sn]
      const cam = [fr.pos[0] + 3.0 * cs - 11.6 * sn, fr.pos[1] + 1.7, fr.pos[2] - 3.0 * sn - 11.6 * cs]
      game.garage = { x: fr.pos[0], y: fr.pos[1], z: fr.pos[2], yaw: fr.yaw, park: car1, stop: mine.pit_stop.pos, lane: [h[0], h[2]], cam }
      ren.cams.gPos.set(cam[0], cam[1], cam[2])
      dlog('garage joueur : sortie et caméra intérieure prêtes (' + mine.team + ')')
    }
    openGarageDoors(ren.scene, game.garage)
    // équipe et bureau d'ingénieurs animés (les postes de l'arrêt au stand — cric, pneus — restent vides)
    const skip = /^(mech_jack|mech_tyre|crew_front_|eng_timing)/   // DOK-7 : plus personne devant les garages sans raison
    const spots = (pits.player_garage?.npc_spots ?? []).filter(s => !skip.test(s.id))
    for (const kind of ['engineer', 'mechanic']) {
      const list = spots.filter(s => s.kind === kind)
      if (!list.length) continue
      try {
        const src = await loadGLB(`./assets/spa_pits/npc_${kind}.glb`, () => {}, ktx)
        if (generation !== spaPitGeneration) { disposeTree(src.scene); return }
        const anims = (src as unknown as { animations?: THREE.AnimationClip[] }).animations ?? []
        for (const s of list) {
          const npc = SkeletonUtils.clone(src.scene) as THREE.Object3D
          npc.position.set(s.pos[0], s.pos[1], s.pos[2]); npc.rotation.y = s.yaw
          garage.add(npc)
          const clip = THREE.AnimationClip.findByName(anims, s.clip ?? 'idle') ?? THREE.AnimationClip.findByName(anims, 'idle')
          if (!clip) continue
          const mx = new THREE.AnimationMixer(npc), act = mx.clipAction(clip)
          act.time = Math.random() * clip.duration; act.play(); mixers.push(mx)
        }
      } catch (e) { dlog('PNJ garage ' + kind + ' : ' + (e as Error).message) }
    }
  }
  const pts = pits.pitlane?.points_xyzs
  if (pts && pts.length > 8) {
    const xz = (i: number) => ({ x: pts[i][0], z: pts[i][2] })
    const nearS = (s: number) => pts.reduce((b, p, i) => Math.abs(p[3] - s) < Math.abs(pts[b][3] - s) ? i : b, 0)
    const light = pits.pit_exit_lights?.pos
    game.adoptPitAnchors({
      pitlane_path: { x: pts.map(p => p[0]), z: pts.map(p => p[2]) },
      pit_entry: xz(0),
      pit_speed_start: xz(nearS(6790)),
      pit_speed_end: xz(nearS(200)),
      pit_exit: xz(pts.length - 1),
      pit_exit_light: light ? { x: light[0], z: light[2] } : undefined,
    })
    for (const g of pits.garages ?? []) if (g.pit_stop) game.pit!.setTeamBox(g.team, g.pit_stop.pos[0], g.pit_stop.pos[2])
  }
  // DOK-7 · appels de rendu : maillages statiques fusionnés par matériau (garages simplifiés, perchoirs, garage du joueur)
  if (urlQ().get('pitmerge') !== '0') {
    const KEEP = /screen|door|jack|wheelgun|timing|pitbox|anchor|light|lamp|shutter|monitor|gantry_car|blanket/i
    const keep = (m: THREE.Mesh) => { for (let q: THREE.Object3D | null = m; q; q = q.parent) { if (KEEP.test(q.name)) return true; if (q.name === 'spa_pits') break } return KEEP.test((m.material as THREE.Material).name) }
    let b = 0, a = 0
    for (const r of [lod, stands, garage]) { if (!r) continue; const k = mergeStatic(r, keep); b += k.before; a += k.after }
    dlog(`stands Spa : ${b} maillages statiques fusionnés en ${a}`)
  }
  // DOK-7 : plus de mécanicien planté sur chaque case d'arrêt ; les équipes sortent du garage à chaque arrêt (render/pitCrew.ts)
  dlog('stands Spa : ' + (pts?.length ?? 0) + ' pts de voie, garage ' + (mine?.team ?? '—'))
}
