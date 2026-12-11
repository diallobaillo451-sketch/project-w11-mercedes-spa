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

export interface GarageSlot { team: string; pos: number[]; yaw: number }
/** objets propres à une baie (copiés en miroir dans la baie de la voiture 2) */
const PER_CAR = /car1|tyre_blanket/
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

export class GarageDress {
  group = new THREE.Group()
  private mixers: { mx: THREE.AnimationMixer; p: THREE.Vector3 }[] = []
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
    type B = { geo: THREE.BufferGeometry; mat: THREE.Material; mir: boolean; list: THREE.Matrix4[] }
    const buckets = new Map<string, B>()
    const push = (key: string, geo: THREE.BufferGeometry, mat: THREE.Material, mir: boolean, m: THREE.Matrix4) => {
      let b = buckets.get(key); if (!b) { b = { geo, mat, mir, list: [] }; buckets.set(key, b) }
      b.list.push(m)
    }
    root.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return
      let top: THREE.Object3D = o; while (top.parent && top.parent !== root) top = top.parent
      if (SKIP.test(top.name)) return
      const per = PER_CAR.test(top.name), L = m.matrixWorld
      const key = m.geometry.uuid + '|' + (m.material as THREE.Material).uuid
      for (const f of F) {
        push(key, m.geometry, m.material as THREE.Material, false, f.clone().multiply(L))
        if (per) push(key + '|m', m.geometry, m.material as THREE.Material, true, f.clone().multiply(MX).multiply(L).multiply(MX))
      }
    })
    const mirGeo = new Map<THREE.BufferGeometry, THREE.BufferGeometry>()
    for (const b of buckets.values()) {
      let geo = b.geo
      if (b.mir) { let g = mirGeo.get(b.geo); if (!g) { g = mirrored(b.geo); mirGeo.set(b.geo, g) } geo = g }
      const im = new THREE.InstancedMesh(geo, b.mat, b.list.length)
      b.list.forEach((m, i) => im.setMatrixAt(i, m))
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox()
      im.castShadow = false; im.receiveShadow = true; im.matrixAutoUpdate = false
      im.name = 'kit_' + (b.mir ? 'm_' : '') + this.calls
      this.group.add(im); this.calls++
    }
    dlog(`garages d'équipe : ${slots.length} intérieurs, ${this.calls} appels (instanciés)`)
    // ingénieurs
    try {
      const src = await loadGLB('./assets/spa_pits/npc_engineer.glb', () => {}, ktx)
      if (!alive()) return
      const anims = (src as unknown as { animations?: THREE.AnimationClip[] }).animations ?? []
      slots.forEach((s, si) => {
        const tex = ktx.loadAsync(`./assets/spa_pits/npc_tex/npc_engineer_${s.team}_1024.ktx2`).then(t => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; return t as THREE.Texture }).catch(() => null)
        const mats = new Map<THREE.Material, THREE.Material>()
        for (const e of ENG) {
          const npc = SkeletonUtils.clone(src.scene) as THREE.Object3D
          npc.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = false
            const sm = m.material as THREE.MeshStandardMaterial; let mt = mats.get(sm)
            if (!mt) { mt = sm.clone(); mats.set(sm, mt); void tex.then(t => { if (t) { (mt as THREE.MeshStandardMaterial).map = t; mt!.needsUpdate = true } }) }
            m.material = mt })
          const p = new THREE.Vector3(e.x, 0, e.z).applyMatrix4(F[si])
          npc.position.copy(p); npc.rotation.y = s.yaw + e.yaw
          this.group.add(npc)
          const clip = THREE.AnimationClip.findByName(anims, e.clip) ?? THREE.AnimationClip.findByName(anims, 'idle')
          if (!clip) continue
          const mx = new THREE.AnimationMixer(npc), act = mx.clipAction(clip)
          act.time = (si * 1.7 + e.x) % clip.duration; act.timeScale = 0.9 + ((si * 7) % 5) * 0.05; act.play(); mx.update(0)
          this.mixers.push({ mx, p })
        }
      })
    } catch (e) { dlog('ingénieurs des garages : ' + (e as Error).message) }
  }
  update(dt: number, cam: THREE.Vector3) {
    for (const m of this.mixers) if (m.p.distanceToSquared(cam) < 150 * 150) m.mx.update(dt)
  }
}
