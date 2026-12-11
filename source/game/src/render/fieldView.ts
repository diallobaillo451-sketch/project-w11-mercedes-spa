/** Plateau : 19 IA + safety car, livrées réelles à toute distance, roues et suspension visuelles partout,
 *  physique hybride (quaternion) pour les 3–4 voitures autour du joueur.
 *  Les prototypes d'équipe sont chargés pendant l'écran de démarrage (preload) : la grille est pleine
 *  avant les feux. Ancres Ty consommées si elles sont dans la scène, ignorées sinon. */
import * as THREE from 'three'
import type { RaceSim, Racer } from '../race/sim.ts'
import { loadGLB, type Renderer } from './renderer.ts'
import { carOfTeam, teamAccent } from '../data/drivers.ts'
import { dlog } from '../diag.ts'
import { bindLivery, readableLivery } from './livery.ts'
import { collectAnchors, type Anchor } from './anchors.ts'
import { cloneTyreMaterials, setTyreCompoundColor } from './tyreColor.ts'
import { installTyreWear, newWearUniforms, tyreDims, type TyreWearUniforms } from './tyreWear.ts'
import { bakeFarGeometry, FarCars } from './farCars.ts'
import { AiBrakeGlow, RearLights, rearLightOn, type RearLightPos } from './aiFx.ts'
import { W11 } from '../physics/params.ts'
import { SURFACE } from '../physics/params.ts'

type Mat = THREE.MeshStandardMaterial
interface WheelRef { spin: THREE.Object3D; steer: THREE.Object3D | null; hub: THREE.Object3D | null; hubY0: number; front: boolean; spin0: number; steer0: number; k: number }
/** wheelXZ : position des 4 roues (FL FR RL RR) dans le repère voiture ; susp : débattement visuel lissé de chaque roue */
interface CarView { r: Racer; obj: THREE.LOD; wheels: WheelRef[]; tyreMaterials: THREE.MeshStandardMaterial[]; tyreCompound: Racer['tyre']['c']; wear: TyreWearUniforms; pitch: number; roll: number; spin: number
  wheelXZ: number[]; susp: number[]; far: boolean; hubY: number; slope: number
  /** 1 si la voiture a un LOD0 (modèle HD) : décale les indices de niveaux */
  l0: number
  /** casques (LOD0/LOD1) : le pilote regarde vers la corde et hoche la tête au freinage */
  helm: THREE.Object3D[]
  /** positions des 3 feux arrière (repère voiture) */
  rl: RearLightPos }
const TEAMS = ['mercedes', 'ferrari', 'redbull', 'mclaren', 'renault', 'alphatauri', 'racingpoint', 'alfaromeo', 'haas', 'williams']
/** au-delà de FAR_M (× zoom) : LOD3 décimé Blender dans le BatchedMesh commun ; au-delà de FAR_MAX : rien (brouillard) */
const FAR_M = 170, FAR_MAX = 2600
/** suivi du sol roue par roue (4 échantillons de piste) pour les voitures 1D à moins de GROUND_M */
const GROUND_M = 140
/** Modèle SC remplaçable (Mercedes-AMG GT Black Series optimisé, plus tard sous shared/assets/safety_car/). */
export const SAFETY_CAR_LOD = './cars/safetycar_lod1.glb'
export const SAFETY_CAR_HI = './cars/safetycar_hi.glb'
let visorM: THREE.MeshStandardMaterial | null = null
const visorMat = () => visorM ??= new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.08, metalness: 0.75, envMapIntensity: 1.4, name: 'ai_visor' })
/** distances de bascule (champ 60°, multipliées par l'échelle du préréglage) : HD → LOD1 → LOD2 */
const L0_M = 16, L1_M = 75
const m4 = new THREE.Matrix4(), qT = new THREE.Quaternion(), eT = new THREE.Euler(), mR = new THREE.Matrix4()
const vx = new THREE.Vector3(), vy = new THREE.Vector3(), vz = new THREE.Vector3(), vF = new THREE.Vector3(), vR = new THREE.Vector3()
const smpG = { h: 0, nx: 0, ny: 1, nz: 0, type: 1, s: 0, d: 0, i: 0 }, hW = [0, 0, 0, 0], hT = [1, 1, 1, 1], mBlob = new THREE.Matrix4(), sparkP = [0, 0, 0], sparkV = [0, 0, 0], ZERO = new THREE.Matrix4().makeScale(0, 0, 0)

/** ombre de contact cuite dans Blender (source/blender/scripts/x3_contact_shadow.py : AO du fond plat, des pneus et des
 *  tunnels sur le sol) ; repli : dégradé radial tant qu'elle n'est pas chargée */
export function contactTex(onLoad?: (t: THREE.Texture) => void) {
  const fb = blobTex()
  new THREE.TextureLoader().load('./fx/car_contact.webp', t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; onLoad?.(t) }, undefined, () => {})
  return fb
}
function blobTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!
  const gr = g.createRadialGradient(32, 32, 4, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
}
function dropTopMip(t: THREE.Texture) {
  const ct = t as THREE.CompressedTexture
  if (!ct.isCompressedTexture || !ct.mipmaps || ct.mipmaps.length < 2) return
  const m0 = ct.mipmaps[0] as { width: number; height: number }; if (m0.width <= 256) return
  ct.mipmaps = ct.mipmaps.slice(1); const m1 = ct.mipmaps[0] as { width: number; height: number }
  ;(ct.image as { width: number; height: number }) = { width: m1.width, height: m1.height } as never; ct.needsUpdate = true
}
function collectWheels(root: THREE.Object3D): WheelRef[] {
  const wheels: WheelRef[] = []
  for (const w of ['FL', 'FR', 'RL', 'RR']) {
    // GLTFLoader retire les « . » des noms (PropertyBinding.sanitizeNodeName) : « W_FL.L1 » devient « W_FLL1 »
    const st = root.getObjectByName('W_' + w) ?? root.getObjectByName('W_' + w + '.L1') ?? root.getObjectByName('W_' + w + 'L1')
    const sp = root.getObjectByName('W_' + w + '_spin') ?? root.getObjectByName('W_' + w + '_spin.L1') ?? root.getObjectByName('W_' + w + '_spinL1')
    const hub = st ?? sp?.parent ?? null
    if (sp) wheels.push({ spin: sp, steer: w[0] === 'F' ? st ?? null : null, hub, hubY0: hub?.position.y ?? 0, front: w[0] === 'F', spin0: sp.rotation.x, steer0: st?.rotation.y ?? 0, k: wheels.length })
  }
  return wheels
}
/** maillages dont la quantification a explosé (un logo de jante à 8 m, lu comme une roue qui flotte) */
function hideExploded(root: THREE.Object3D) {
  const s = new THREE.Vector3()
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const n = ((m.material as THREE.Material)?.name || '') + ' ' + o.name
    if (/paint|carbon|decal|tyre|tire|wing|chassis|generic|body|hub/i.test(n)) return
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
    m.geometry.boundingBox!.getSize(s)
    if (s.x > 3.5 || s.y > 3.5 || s.z > 3.5) m.visible = false
  })
}
/** Les LOD n'ont pas de TEXCOORD (ou des UV quantifiées à 65535). On recopie l'UV du sommet HD le plus proche, même matériau. */
function transferUVs(hi: THREE.Object3D, lod: THREE.Object3D) {
  hi.updateWorldMatrix(true, true)
  const v = new THREE.Vector3()
  const CELL = 0.15
  const key = (x: number, y: number, z: number) => `${Math.floor(x / CELL)}|${Math.floor(y / CELL)}|${Math.floor(z / CELL)}`
  const buckets = new Map<string, { cell: Map<string, number[]>; pos: Float32Array; uv: Float32Array; n: number }>()
  const lists = new Map<string, { px: number[]; pu: number[] }>()
  hi.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const pos = m.geometry.getAttribute('position'), uv = m.geometry.getAttribute('uv')
    if (!pos || !uv) return
    const name = ((m.material as THREE.Material).name) || ''
    if (!name) return
    let L = lists.get(name)
    if (!L) { L = { px: [], pu: [] }; lists.set(name, L) }
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(m.matrixWorld)
      L.px.push(v.x, v.y, v.z); L.pu.push(uv.getX(i), uv.getY(i))
    }
  })
  for (const [name, L] of lists) {
    const n = L.px.length / 3
    const pos = new Float32Array(L.px), uv = new Float32Array(L.pu), cell = new Map<string, number[]>()
    for (let i = 0; i < n; i++) {
      const k = key(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
      const a = cell.get(k); if (a) a.push(i); else cell.set(k, [i])
    }
    buckets.set(name, { cell, pos, uv, n })
  }
  lod.updateWorldMatrix(true, true)
  lod.traverse(o => {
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
        const arr = b.cell.get(`${cx + dx}|${cy + dy}|${cz + dz}`); if (!arr) continue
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
  private scWheels: WheelRef[] = []
  private scSpin = 0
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
  /** feu de sortie : mât à côté de la voie, hors piste, lampe rouge et lampe verte. L'ancre de Ty remplace ce mât. */
  private paintExitLamp(sim: RaceSim) {
    const named = this.anchors.get('anchor_pit_exit_light') ?? this.anchors.get('pit_exit_light')
    if (named) { if (this.pitGantry) this.pitGantry.visible = false; return }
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
    if (this.lamps.size || this.boards) return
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
  private lampState = new Map<number, string>()
  private protos = new Map<string, { l0: THREE.Object3D | null; l1: THREE.Object3D; l2: THREE.Object3D; far: THREE.BufferGeometry | null }>()
  /** LOD3 : toutes les voitures lointaines en un appel de dessin */
  far = new FarCars()
  /** halos des disques de frein IA (un seul appel de rendu) */
  private glow: AiBrakeGlow | null = null
  /** feux arrière FIA des IA (pluie / récupération / limiteur) */
  private rearL: RearLights | null = null
  private wHelmet: number[] = []
  private playerBlob: THREE.Mesh | null = null
  /** ombres de contact du plateau : une InstancedMesh (1 appel) au lieu d'un plan par voiture */
  private blobs: THREE.InstancedMesh | null = null
  private blobMat: THREE.MeshBasicMaterial | null = null
  ready = false
  private ren: Renderer
  private tv3 = new THREE.Vector3()
  private shared = new Set<THREE.Material>()
  stats = { tris1: 0, tris2: 0, texMB: 0 }
  constructor(ren: Renderer) { this.ren = ren; this.root.name = 'field'; ren.scene.add(this.root) }

  /** modèle HD au repos (pas la voiture du joueur, qui a déjà bougé) : sert d'atlas d'UV puis sa géométrie est jetée */
  private async teamHi(team: string): Promise<THREE.Object3D> {
    const url = team === 'mercedes' ? './assets/w11_lh2020_high.glb' : `./cars/${carOfTeam(team)}_hi.glb`
    const g = await loadGLB(url, () => {}, this.ren.ktxAny())
    return g.scene
  }
  private async proto(team: string) {
    const hi = await this.teamHi(team)
    const mats: Mat[] = []
    hi.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      for (const mt of [m.material].flat() as Mat[]) {
        if (mats.includes(mt)) continue
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'] as const) { const t = mt[k]; if (t) dropTopMip(t) }
        readableLivery(mt); mats.push(mt)
      } })
    const id = team === 'mercedes' ? 'mercedes' : carOfTeam(team)
    const [g1, g2] = await Promise.all([loadGLB(`./cars/${id}_lod1.glb`, () => {}), loadGLB(`./cars/${id}_lod2.glb`, () => {})])
    for (const g of [g1, g2]) {
      hideExploded(g.scene)
      transferUVs(hi, g.scene)
      const r = bindLivery(g.scene, mats, this.shared)
      g.scene.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.frustumCulled = true; m.castShadow = false; m.receiveShadow = false })
      if (r.hit === 0) dlog(`livrée ${team} : aucun matériau relié (${r.miss} manqués)`)
    }
    // LOD3 (Blender) : UV du modèle HD, livrée reliée, puis couleurs cuites sur le GPU → géométrie seule
    let far: THREE.BufferGeometry | null = null
    try {
      const g3 = await loadGLB(`./fx/lod3/${id}_lod3.glb`, () => {})
      transferUVs(hi, g3.scene); bindLivery(g3.scene, mats, this.shared)
      far = bakeFarGeometry(this.ren.r, g3.scene)
      g3.scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose() })
    } catch (e) { dlog('LOD3 ' + team + ' : ' + (e as Error).message) }
    // LOD0 = modèle HD de l'équipe (≈ 49 k triangles, textures propres) pour les voitures toutes proches (< ≈ 16 m) :
    // de près les IA ont le même niveau de finition que le modèle de référence. Mercedes : le LOD1 (52 k) est déjà le HD.
    let l0: THREE.Object3D | null = null
    if (id !== 'mercedes') {
      hideExploded(hi); l0 = hi
      hi.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.frustumCulled = true; m.castShadow = false; m.receiveShadow = false })
    } else hi.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose() })
    let seat = [0, 0, 0]
    if (id !== 'mercedes') { try { const meta = await (await fetch(`./cars/${id}.json`)).json() as { seat_gltf?: number[] }; seat = meta.seat_gltf ?? seat } catch { /* casque au défaut */ } }
    const hm = new THREE.MeshStandardMaterial({ color: teamAccent(team), roughness: 0.35, metalness: 0.1 })
    for (const sc of [l0, g1.scene, g2.scene]) {
      if (!sc) continue
      const big = sc !== g2.scene, h = new THREE.Mesh(new THREE.SphereGeometry(0.14, sc === l0 ? 20 : big ? 10 : 6, sc === l0 ? 14 : big ? 8 : 4), hm)
      h.scale.set(1, 0.92, 1.12); h.position.set(seat[0], 0.83 + seat[1], -0.2 + seat[2]); h.name = 'helmet'; h.castShadow = false; sc.add(h)
      // visière fumée (bande avant, vernis brillant) : de près le casque se lit comme un vrai casque, plus comme une boule
      if (big) { const vz = new THREE.Mesh(new THREE.SphereGeometry(0.1435, sc === l0 ? 18 : 10, 4, Math.PI * 1.5 - 0.95, 1.9, 1.08, 0.5), visorMat()); vz.name = 'visor'; h.add(vz) }
    }
    const tri = (o: THREE.Object3D) => { let n = 0; o.traverse(x => { const m = x as THREE.Mesh; if (m.isMesh) n += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 }); return n }
    this.stats.tris1 = Math.max(this.stats.tris1, tri(g1.scene)); this.stats.tris2 = Math.max(this.stats.tris2, tri(g2.scene))
    this.protos.set(team, { l0, l1: g1.scene, l2: g2.scene, far })
  }
  /** pendant l'écran de chargement : toutes les équipes, avant les feux */
  async preload(on?: (done: number, total: number, team: string) => void) {
    const todo = TEAMS.filter(t => !this.protos.has(t))
    for (let i = 0; i < todo.length; i += 2) {
      const batch = todo.slice(i, i + 2)
      await Promise.all(batch.map(t => this.proto(t).catch(e => dlog('IA ' + t + ' : ' + (e as Error).message))))
      on?.(Math.min(todo.length, i + batch.length), todo.length, batch[batch.length - 1])
    }
  }
  /** instances du plateau. Si preload a fini, c'est un clonage. */
  async load(sim: RaceSim) {
    const t0 = performance.now()
    const teams = TEAMS.filter(t => !this.protos.has(t) && sim.cars.some(r => !r.player && r.team === t))
    for (let i = 0; i < teams.length; i += 2) await Promise.all(teams.slice(i, i + 2).map(t => this.proto(t).catch(e => dlog('IA ' + t + ' : ' + (e as Error).message))))
    this.buildViews(sim)
    await this.ensureSC()
    this.ready = true
    const gb = this.gpuBytes()
    dlog(`plateau : ${this.views.length} voitures, ${this.protos.size} équipes en ${Math.round(performance.now() - t0)} ms · LOD1 ${this.stats.tris1 | 0} tris, LOD2 ${this.stats.tris2 | 0} · GPU ≈ ${(gb.tex / 1048576).toFixed(1)} + ${(gb.geo / 1048576).toFixed(1)} Mo`)
  }
  private buildViews(sim: RaceSim) {
    for (const v of this.views) { v.obj.removeFromParent(); for (const m of v.tyreMaterials) m.dispose() }
    this.views = []
    if (!this.blobMat) { const bm = new THREE.MeshBasicMaterial({ map: contactTex(t => { bm.map = t; bm.needsUpdate = true }), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); this.blobMat = bm }
    this.blobs?.removeFromParent(); this.blobs?.dispose()
    const bg = new THREE.PlaneGeometry(2.4, 5.8).rotateX(-Math.PI / 2)
    const n = sim.cars.filter(r => !r.player).length
    this.blobs = new THREE.InstancedMesh(bg, this.blobMat, Math.max(1, n)); this.blobs.name = 'ai_contact_shadows'; this.blobs.renderOrder = 1; this.blobs.frustumCulled = false
    this.blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < n; i++) this.blobs.setMatrixAt(i, ZERO)
    this.root.add(this.blobs)
    // joueur : même ombre de contact cuite (Blender), attachée à la voiture (origine = sol, milieu d'empattement)
    if (!this.playerBlob) { this.playerBlob = new THREE.Mesh(bg.clone(), this.blobMat); this.playerBlob.name = 'player_contact_shadow'; this.playerBlob.position.y = 0.022; this.playerBlob.renderOrder = 1; this.playerBlob.castShadow = false }
    if (this.playerBlob.parent !== this.ren.car) this.ren.car.add(this.playerBlob)
    for (const r of sim.cars) {
      if (r.player) continue
      const p = this.protos.get(r.team); if (!p) continue
      const lod = new THREE.LOD(), h = p.l0?.clone() ?? null, a = p.l1.clone(), b = p.l2.clone()
      // hystérésis 8 % : pas de clignotement de LOD à la frontière
      if (h) lod.addLevel(h, 0)
      lod.addLevel(a, h ? L0_M : 0, 0.08); lod.addLevel(b, L1_M, 0.08); lod.addLevel(new THREE.Object3D(), FAR_M, 0.05)
      lod.matrixAutoUpdate = false; lod.name = 'ai_' + r.id
      const wheels = [...(h ? collectWheels(h) : []), ...collectWheels(a), ...collectWheels(b)]
      // positions des roues (repère voiture) relevées sur le LOD1 au repos
      a.updateMatrixWorld(true); const wheelXZ: number[] = []
      let hubY = 0, nw = 0
      for (const w of collectWheels(a)) { const q = w.spin.getWorldPosition(new THREE.Vector3()); wheelXZ.push(q.x, q.z); hubY += q.y; nw++ }
      hubY = nw ? hubY / nw : 0.33
      // feux arrière : structure anti-crash et dérives d'aileron, relevées sur la boîte englobante du LOD1 (repère voiture)
      const bb = new THREE.Box3().setFromObject(a), rAx = nw === 4 ? (wheelXZ[5] + wheelXZ[7]) / 2 : 1.8
      const rz = Math.min(bb.max.z, rAx + 0.95) + 0.01
      const rl: RearLightPos = { cz: rz, cy: 0.44, ex: Math.min(0.5, (bb.max.x - bb.min.x) * 0.25), ey: Math.min(0.86, bb.max.y - 0.1), ez: rz }
      const helm: THREE.Object3D[] = []; for (const o of h ? [h, a] : [a]) o.traverse(x => { if (x.name === 'helmet') helm.push(x) })
      const tyreMaterials = this.wearTyres(h ? [h, a, b] : [a, b], r)
      this.root.add(lod); this.views.push({ r, obj: lod, wheels, tyreMaterials, tyreCompound: r.tyre.c, wear: (tyreMaterials as unknown as { _wear: TyreWearUniforms })._wear, pitch: 0, roll: 0, spin: 0, wheelXZ, susp: [0, 0, 0, 0], far: false, hubY, slope: 0, l0: h ? 1 : 0, helm, rl })
    }
    const geos = new Map<string, THREE.BufferGeometry>(); for (const [t, p] of this.protos) if (p.far) geos.set(t, p.far)
    this.glow?.mesh.removeFromParent(); this.glow?.mesh.geometry.dispose()
    this.glow = new AiBrakeGlow(Math.max(1, this.views.length)); this.root.add(this.glow.mesh)
    this.rearL?.mesh.removeFromParent(); this.rearL?.mesh.geometry.dispose()
    this.rearL = new RearLights(Math.max(1, this.views.length)); this.root.add(this.rearL.mesh)
    const bm = this.far.build(geos, this.views.map(v => ({ i: v.r.i, team: v.r.team })))
    if (bm) this.root.add(bm)
  }
  /** pneus d'une IA : matériaux propres à la voiture (couleur du composé) + usure visible ; un clone par taille de maillage
   *  (rayon en espace objet différent entre modèles), mêmes uniformes d'usure pour toute la voiture */
  private wearTyres(roots: THREE.Object3D[], r: Racer) {
    const base = cloneTyreMaterials(roots), set = new Set(base), U = newWearUniforms(1, 0.6), out: THREE.MeshStandardMaterial[] = []
    const per = new Map<string, THREE.MeshStandardMaterial>()
    for (const root of roots) root.traverse(o => { const m = o as THREE.Mesh
      if (!m.isMesh || Array.isArray(m.material) || !set.has(m.material as THREE.MeshStandardMaterial)) return
      const d = tyreDims(m), key = (m.material as THREE.Material).uuid + '|' + d.rad.toFixed(3) + '|' + d.halfW.toFixed(3)
      let c = per.get(key)
      if (!c) { c = (m.material as THREE.MeshStandardMaterial).clone(); per.set(key, c); out.push(c); (c.userData as { dims?: unknown }).dims = d }
      m.material = c })
    for (const m of base) if (!out.includes(m)) m.dispose()
    setTyreCompoundColor(out, r.tyre.c)
    for (const c of out) { const d = (c.userData as { dims: { rad: number; halfW: number } }).dims; installTyreWear(c, { ...U, uRad: { value: d.rad }, uHalfW: { value: d.halfW } }) }
    ;(out as unknown as { _wear: TyreWearUniforms })._wear = U
    return out
  }
  /** Remplace le modèle de safety car (GLB affiché + GLB haute définition pour les matériaux). */
  setSafetyCar(lodUrl: string, hiUrl?: string) { this.scLodUrl = lodUrl; this.scHiUrl = hiUrl ?? lodUrl; if (this.sc) { this.sc.removeFromParent(); this.sc = null; this.scLights = []; this.scBar = [] } }
  private async ensureSC() {
    if (this.sc) return
    try {
      const g = await loadGLB(this.scLodUrl, () => {})
      const mats: Mat[] = []
      try {
        const hi = await loadGLB(this.scHiUrl, () => {}, this.ren.ktxAny())
        hi.scene.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; for (const mt of [m.material].flat() as Mat[]) if (!mats.includes(mt)) mats.push(mt); m.geometry.dispose() })
      } catch (e) { dlog('safety car HD : ' + (e as Error).message) }
      if (mats.length) bindLivery(g.scene, mats, this.shared)
      const sc = new THREE.Group(); sc.add(g.scene); sc.matrixAutoUpdate = false; sc.name = 'safety_car'
      g.scene.traverse(o => { if (/safelight|sc_light|^led/i.test(o.name)) this.scLights.push(o) })
      if (!this.scLights.length) {
        const lm = [0xff8a00, 0xffb000].map(c => new THREE.MeshBasicMaterial({ color: c })), lg = new THREE.BoxGeometry(0.42, 0.07, 0.16)
        for (let k = 0; k < 2; k++) { const m = new THREE.Mesh(lg, lm[k]); m.position.set(k ? 0.24 : -0.24, 1.35, -0.4); sc.add(m); this.scBar.push(m) }
      }
      this.scWheels = collectWheels(g.scene)
      sc.visible = false; this.root.add(sc); this.sc = sc
    } catch (e) { dlog('safety car : ' + (e as Error).message) }
  }
  /** panneaux + ancres. Les noms contractuels sont relevés, les alias Spa aussi. */
  async loadLamps(url: string, _sim: RaceSim) {
    try {
      const g = await loadGLB(url, () => {}, this.ren.ktxAny())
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
  /** scène de stands livrée par Ty : on relève les ancres, on ne modifie pas l'art */
  adoptScene(root: THREE.Object3D) { collectAnchors(root, this.anchors); dlog('ancres circuit : ' + this.anchors.size) }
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
  /** vrai en caméra TV / spectateur : toutes les IA gardent le meilleur modèle bien plus loin (le zoom télé les agrandit) et ne sont plus masquées */
  tvBoost = false
  update(sim: RaceSim, dt: number, cam: THREE.Camera) {
    if (!this.ready) return
    const t = performance.now() / 1000
    // niveaux de détail : seuils exprimés pour un champ de 60° ; un champ étroit (zoom TV) agrandit les voitures à l'écran, donc le meilleur modèle reste plus loin
    const zk = Math.max(0.8, Math.min(8, Math.tan(Math.PI / 6) / Math.tan(Math.max(3, Math.min(120, (cam as THREE.PerspectiveCamera).fov || 60)) * Math.PI / 360)))
    const ls = this.ren.q.lodScale ?? 1, d0 = (this.tvBoost ? 40 : L0_M) * zk * ls, d1 = (this.tvBoost ? 150 : L1_M) * zk * ls, d2 = (this.tvBoost ? 700 : FAR_M) * zk * ls, dMax = FAR_MAX * Math.min(2, zk)
    const cp = cam.position, gnd = GROUND_M * Math.min(2, zk)
    const env = sim.vehicle?.env ?? null, rain = env?.rainRate ?? 0
    for (let k = 0; k < this.views.length; k++) {
      const v = this.views[k], r = v.r
      if (v.l0) v.obj.levels[1].distance = d0
      v.obj.levels[1 + v.l0].distance = d1; v.obj.levels[2 + v.l0].distance = d2
      if (v.tyreCompound !== r.tyre.c) { v.tyreCompound = r.tyre.c; setTyreCompoundColor(v.tyreMaterials, v.tyreCompound) }
      const goneAt = (r as Racer & { _goneAt?: number })._goneAt
      const gone = !!(r as Racer & { _gone?: boolean })._gone || (goneAt !== undefined && sim.t > goneAt)
      const hide = r.mode === 'garage' || (!!r.out && r.mode === 'dnf' && r.v < 0.5 && gone)
      v.obj.visible = !hide
      if (hide) { this.far.set(r.i, null); this.blobs?.setMatrixAt(k, ZERO); this.glow?.set(k, null, v.wheelXZ, v.hubY, 0); this.rearL?.set(k, null, v.rl, 0); continue }
      const dist = Math.hypot(r.wx - cp.x, r.wy - cp.y, r.wz - cp.z)
      hT[0] = hT[1] = hT[2] = hT[3] = 1
      const phase = (r as Racer & { pitPhase?: string }).pitPhase ?? ''
      const jacked = phase === 'jack' || phase === 'guns' || phase === 'off' || phase === 'on' || phase === 'drop'
      const veh = r.q ? sim.vehicleOf(r) : null
      let wy = r.wy
      let px = r.wx, pz = r.wz
      if (r.q) {
        qT.set(r.q[0], r.q[1], r.q[2], r.q[3]); m4.makeRotationFromQuaternion(qT)
        // le corps rigide est positionné à son centre de gravité ; le modèle a son origine au sol (milieu d'empattement) :
        // on recule le long de l'axe vertical de la caisse, sinon la voiture flotte à ≈ 0,3 m et les roues ne touchent pas la piste
        const e = m4.elements, cgH = veh?.cg[1] ?? W11.cgHeight
        px -= e[4] * cgH; wy -= e[5] * cgH; pz -= e[6] * cgH
      } else {
        const prev = (r as Racer & { _pv?: number })._pv
        const ax = prev != null ? (r.v - prev) / Math.max(0.016, dt) : 0
        ;(r as Racer & { _pv?: number })._pv = r.v
        const pitchT = Math.max(-0.055, Math.min(0.07, -ax * 0.0032))
        const rollT = Math.max(-0.07, Math.min(0.07, -r.lat * 0.01 - (r.steer ?? 0) * 0.045))
        v.pitch += (pitchT - v.pitch) * Math.min(1, dt * 6)
        v.roll += (rollT - v.roll) * Math.min(1, dt * 6)
        vz.set(-r.hx, 0, -r.hz).normalize(); vx.set(vz.z, 0, -vz.x) // droite (horizontale)
        if (dist < gnd && v.wheelXZ.length === 8 && r.mode !== 'pit') {
          // les 4 roues sur le vrai sol : hauteur de piste sous chaque roue (vibreurs compris, même relief que la physique),
          // plan moyen → assiette et inclinaison de la caisse, écart au plan → débattement de chaque roue
          for (let w = 0; w < 4; w++) {
            const lx = v.wheelXZ[w * 2], lz = v.wheelXZ[w * 2 + 1]
            const px = r.wx + vx.x * lx + vz.x * lz, pz = r.wz + vx.z * lx + vz.z * lz
            sim.track.sample(px, pz, r.idx, smpG)
            const sf = SURFACE[smpG.type]; let h = smpG.h; hT[w] = smpG.type
            if (sf && sf.bump > 0) h += smpG.type === 2 ? sf.bump * Math.max(0, Math.sin(smpG.s * 10.5 + smpG.d * 0.5)) : sf.bump * Math.sin(smpG.s * 3.1 + smpG.d * 2.3) * Math.sin(smpG.s * 1.7 - smpG.d * 4.1)
            hW[w] = h
          }
          const L = Math.max(1, ((v.wheelXZ[5] + v.wheelXZ[7]) - (v.wheelXZ[1] + v.wheelXZ[3])) / 2), T = Math.max(0.5, ((v.wheelXZ[2] + v.wheelXZ[6]) - (v.wheelXZ[0] + v.wheelXZ[4])) / 2)
          const hF = (hW[0] + hW[1]) / 2, hR = (hW[2] + hW[3]) / 2, hL = (hW[0] + hW[2]) / 2, hRt = (hW[1] + hW[3]) / 2
          vF.set(-vz.x * L, hF - hR, -vz.z * L); vR.set(vx.x * T, hRt - hL, vx.z * T); vy.crossVectors(vR, vF).normalize()
          wy = (hF + hR) / 2
          // compression (fond d'Eau Rouge, entrée du Raidillon) : la pente passe de descente à montée → le fond touche, étincelles du patin
          const slope = (hF - hR) / L, kc = (slope - v.slope) / Math.max(0.05, r.v * dt); v.slope = slope
          if (r.v > 52 && kc > 0.0022 && dist < d1 * 2.2) { sparkP[0] = r.wx; sparkP[1] = wy; sparkP[2] = r.wz; sparkV[0] = -vz.x * r.v; sparkV[2] = -vz.z * r.v; this.ren.fx.spark(sparkP, sparkV, Math.min(1.6, (kc - 0.0022) * 500 + 0.3)) }
          else if (r.v > 80 && dist < d1 * 1.6 && Math.random() < dt * 0.6) { sparkP[0] = r.wx; sparkP[1] = wy; sparkP[2] = r.wz; sparkV[0] = -vz.x * r.v; sparkV[2] = -vz.z * r.v; this.ren.fx.spark(sparkP, sparkV, 0.25) }
          const e = (hW[0] - hW[1] - hW[2] + hW[3]) / 4
          for (let w = 0; w < 4; w++) v.susp[w] += (Math.max(-0.05, Math.min(0.05, w === 0 || w === 3 ? e : -e)) - v.susp[w]) * Math.min(1, dt * 25)
        } else { vy.set(r.nx, r.ny, r.nz); for (let w = 0; w < 4; w++) v.susp[w] *= Math.max(0, 1 - dt * 10) }
        vz.addScaledVector(vy, -vz.dot(vy)).normalize(); vx.crossVectors(vy, vz)
        m4.makeBasis(vx, vy, vz)
        eT.set(v.pitch, 0, v.roll); mR.makeRotationFromEuler(eT); m4.multiply(mR)
      }
      // IA en physique complète : débattement réel de chaque roue (compression du ressort, bosses, vibreurs)
      if (veh) for (let w = 0; w < 4; w++) hT[w] = veh.wheels[w]?.contact ? veh.wheels[w].type : 1
      if (veh) for (let w = 0; w < 4; w++) v.susp[w] += (Math.max(-0.06, Math.min(0.06, veh.wheels[w]?.c ?? 0)) - v.susp[w]) * Math.min(1, dt * 30)
      m4.setPosition(px, wy + (jacked ? 0.09 : 0), pz)
      v.obj.matrix.copy(m4); v.obj.matrixWorldNeedsUpdate = true
      // ombre de contact : posée sur le sol (pas soulevée par le cric), invisible à l'arrêt complet dans le garage
      if (this.blobs) { mBlob.copy(m4); mBlob.elements[13] = wy + 0.025; this.blobs.setMatrixAt(k, dist < dMax ? mBlob : ZERO) }
      v.obj.update(cam)
      // LOD3 commun au-delà du LOD2 ; rien au-delà de la portée du brouillard
      const far = dist >= d2 && dist < dMax
      if (far !== v.far || far) { v.far = far; this.far.set(r.i, far ? m4 : null) }
      // disques de frein : température simulée pour toutes les voitures, halo affiché jusqu'au LOD2
      if (this.glow) { const T = this.glow.step(k, r.v, dt); this.glow.set(k, dist < d2 ? m4 : null, v.wheelXZ, v.hubY, T) }
      // feu arrière FIA : pluie, récupération d'énergie, limiteur dans la voie des stands
      if (this.rearL) { const hv = this.rearL.harvest(k, r.v, dt); this.rearL.set(k, dist < d2 ? m4 : null, v.rl, rearLightOn(rain, hv, r.mode === 'pit', t, k * 0.37)) }
      // gerbes d'eau des IA sous la pluie (roues arrière), et terre / gravier quand une roue sort de la piste
      if (dist < d1 * 1.4 && v.wheelXZ.length === 8 && r.v > 8) {
        const wat = env ? env.water[env.idx(r.s, r.d)] : 0
        for (let w = 0; w < 4; w++) {
          const ty = hT[w]
          if (!(wat > 0.08 && w >= 2 && r.v > 12) && ty !== 4 && ty !== 5) continue
          this.tv3.set(v.wheelXZ[w * 2], 0.05, v.wheelXZ[w * 2 + 1]).applyMatrix4(m4); sparkV[0] = r.hx * r.v; sparkV[2] = r.hz * r.v
          if (ty === 4 || ty === 5) this.ren.fx.offroad(this.tv3.x, this.tv3.y, this.tv3.z, sparkV, r.v, ty)
          else this.ren.fx.sprayAt(this.tv3.x, this.tv3.y, this.tv3.z, sparkV, Math.min(1.2, wat * 1.1) * Math.min(1, r.v / 60) * (dist < 30 ? 1 : 0.5))
        }
      }
      // blocage de roue (erreur de pilotage IA) : fumée bleutée des pneus avant
      if (r.err?.kind === 'lock' && r.v > 15 && dist < d1 * 2 && v.wheelXZ.length === 8) for (let w = 0; w < 2; w++) {
        this.tv3.set(v.wheelXZ[w * 2], 0.05, v.wheelXZ[w * 2 + 1]).applyMatrix4(m4); sparkV[0] = r.hx * r.v; sparkV[2] = r.hz * r.v; this.ren.fx.puff(this.tv3.x, this.tv3.y, this.tv3.z, sparkV, 0.8) }
      if (dist >= d2) continue // rien d'autre à animer pour une voiture lointaine
      v.spin -= r.v / 0.33 * dt
      const steer = Math.max(-0.42, Math.min(0.42, r.steer ?? 0))
      const wheelsOff = phase === 'off'
      if (dist < d1) for (const hm of v.helm) { hm.rotation.y += (steer * 0.75 - hm.rotation.y) * Math.min(1, dt * 6); hm.rotation.x = Math.max(-0.12, Math.min(0.12, v.pitch * 2.5)) }
      for (const w of v.wheels) { w.spin.visible = !wheelsOff; w.spin.rotation.x = w.spin0 + v.spin; if (w.steer) w.steer.rotation.y = w.steer0 + steer; if (w.hub) w.hub.position.y = w.hubY0 + v.susp[w.k] }
      // usure visible : même échelle que la physique (falaise ≈ 66 %), grainage sur gomme tendre, cloques sur dure surchauffée
      const U = v.wear
      if (U && dist < d1 * 1.5) {
        const wr = sim.wearOf(r), soft = r.tyre.c === 'S', hard = r.tyre.c === 'H', kk = Math.min(1, dt * 2)
        U.uWear.value += (wr - U.uWear.value) * kk
        U.uGrain.value += ((soft ? 0.7 : 0.35) * Math.max(0, Math.min(1, (wr - 0.25) / 0.4)) - U.uGrain.value) * kk
        U.uBlister.value += ((hard ? 0.8 : 0.4) * Math.max(0, (wr - 0.7) / 0.3) - U.uBlister.value) * kk
        U.uPickup.value += (Math.min(1, wr * 1.4) * (r.manage ? 0.6 : 1) - U.uPickup.value) * kk
        U.uFlat.value = Math.max(U.uFlat.value * (r.tyre.age < 0.05 ? 0 : 1), r.tyre.flat)
      }
    }
    if (this.blobs) this.blobs.instanceMatrix.needsUpdate = true
    this.glow?.commit(); this.rearL?.commit()
    if (this.sc) {
      const S = sim.ctrl.sc, on = S.active && S.mode !== 'park'; this.sc.visible = on
      if (on) {
        // physique complète (control.ts → SafetyCarPhys) : quaternion du corps rigide, sinon repli sur la normale du sol
        if (S.q) { qT.set(S.q[0], S.q[1], S.q[2], S.q[3]); m4.makeRotationFromQuaternion(qT); const e = m4.elements, h = W11.cgHeight; m4.setPosition(S.wx - e[4] * h, S.wy - e[5] * h, S.wz - e[6] * h) }
        else { smpG.i = -1; sim.track.sample(S.wx, S.wz, sim.idxOf(S.s), smpG); vy.set(smpG.nx, smpG.ny, smpG.nz); vz.set(-S.hx, 0, -S.hz); vz.addScaledVector(vy, -vz.dot(vy)).normalize(); vx.crossVectors(vy, vz)
          m4.makeBasis(vx, vy, vz).setPosition(S.wx, smpG.h, S.wz) }
        this.sc.matrix.copy(m4); this.sc.matrixWorldNeedsUpdate = true
        const spin = S.q ? S.spin : (this.scSpin -= S.v / 0.34 * dt)
        for (const w of this.scWheels) { w.spin.rotation.x = w.spin0 + spin; if (w.steer) w.steer.rotation.y = w.steer0 + (S.q ? S.steer : 0); if (w.hub) w.hub.position.y = w.hubY0 + (S.q ? S.susp[w.k] : 0) }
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
  gpuBytes() {
    const geos = new Set<THREE.BufferGeometry>(), src = new Set<unknown>(); let tex = 0, geo = 0
    this.root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
      if (!geos.has(m.geometry)) { geos.add(m.geometry); for (const a of Object.values(m.geometry.attributes)) geo += (a as THREE.BufferAttribute).array?.byteLength ?? 0; geo += m.geometry.index?.array.byteLength ?? 0 }
      for (const mt of [m.material].flat()) { if (this.shared.has(mt)) continue; for (const val of Object.values(mt)) { const tx = val as THREE.Texture; if (!tx?.isTexture || src.has(tx.source)) continue; src.add(tx.source)
        const im = tx.image as { width?: number; height?: number } | undefined; tex += (im?.width ?? 0) * (im?.height ?? 0) * ((tx as THREE.CompressedTexture).isCompressedTexture ? 1 : 4) * 1.33 } } })
    return { tex, geo }
  }
  dispose() {
    const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>(), tx = new Set<THREE.Texture>()
    this.root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; geos.add(m.geometry); for (const mt of [m.material].flat()) if (!this.shared.has(mt)) mats.add(mt) })
    for (const mt of mats) { for (const val of Object.values(mt)) if ((val as THREE.Texture)?.isTexture) tx.add(val as THREE.Texture); mt.dispose() }
    for (const g of geos) g.dispose(); for (const t of tx) t.dispose()
    this.root.removeFromParent(); this.views = []; this.ready = false
  }
}
function paintLight(node: THREE.Object3D | undefined, green: boolean) {
  if (!node) return
  node.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return
    const mt = m.material as Mat
    if (!mt?.emissive) return
    const name = o.name + (mt.name ?? '')
    const isG = /green/i.test(name), isR = /red/i.test(name)
    const on = green ? isG : isR
    if (!isG && !isR) return
    mt.emissive.set(on ? (isG ? 0x20ff60 : 0xff2208) : 0x000000)
    mt.emissiveIntensity = on ? 4 : 0
  })
}
