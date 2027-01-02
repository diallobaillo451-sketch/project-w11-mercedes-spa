/** Commissaires de piste animés (drapeaux agités) — 20 cabines × 2 emplacements (marshals.json → booths[].marshal_spots).
 *  Le modèle npc_marshal.glb (9 100 triangles, squelette + drapeaux skinnés, 10 clips) était livré mais jamais instancié : seuls les panneaux
 *  lumineux étaient pilotés. Chaque commissaire lit l'état de SON poste (race/control.ts : Post.flag / Post.panel) et joue le clip qui va avec :
 *    jaune → flag_wave_yellow (drapeau jaune agité) · double jaune / voiture de sécurité → flag_double_yellow (deux drapeaux)
 *    bleu → flag_blue · rouge → flag_red · vert → flag_idle (drapeau vert) · damier → clap · sinon idle / idle_var / look_screen.
 *  Budget : seuls les commissaires proches sont animés (≤ nearD), ceux au-delà de farD sont masqués ; ombres non projetées ;
 *  un seul modèle chargé, cloné avec SkeletonUtils. Désactivable : ?marshals=0. */
import * as THREE from 'three'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { disposeTree, loadGLB } from './renderer.ts'
import { dlog } from '../diag.ts'
import type { Post } from '../race/control.ts'

interface Spot { pos: number[]; yaw: number }
interface Booth { id: number; s: number; marshal_spots?: Spot[] }
interface MarshalsJson { file_marshal_npc?: string; booths?: Booth[] }
interface M { root: THREE.Object3D; mx: THREE.AnimationMixer; s: number; post: Post | null; key: string; cur: THREE.AnimationAction | null; next: number; parts: Map<string, THREE.Object3D>; seed: number }

const CLIP: Record<string, { clip: string; show: string[] }> = {
  yellow: { clip: 'flag_wave_yellow', show: ['flag_R_yellow', 'flagstick_R'] },
  double: { clip: 'flag_double_yellow', show: ['flag_R_yellow', 'flag_L_yellow', 'flagstick_R', 'flagstick_L'] },
  blue: { clip: 'flag_blue', show: ['flag_R_blue', 'flagstick_R'] },
  red: { clip: 'flag_red', show: ['flag_R_red', 'flagstick_R'] },
  green: { clip: 'flag_wave_yellow', show: ['flag_R_green', 'flagstick_R'] },
  clap: { clip: 'clap', show: [] },
}
const ALL_FLAGS = ['flag_R_yellow', 'flag_R_blue', 'flag_R_red', 'flag_R_green', 'flag_R_white', 'flag_L_yellow', 'flagstick_L', 'flagstick_R']

export class MarshalCrew {
  readonly group = new THREE.Group()
  private crew: M[] = []; private anims: THREE.AnimationClip[] = []; private scale = 1; private cheer = false
  private generation = 0
  private posts?: Post[]
  nearD = 110; farD = 260
  /** debug / tests : impose un état de drapeau à tous les commissaires ('yellow', 'double', 'blue', 'red', 'green', 'off') */
  force: string | null = null
  constructor(scene: THREE.Object3D) { this.group.name = 'marshals'; scene.add(this.group) }
  setCheer(on: boolean) { this.cheer = on }

  async load(json: unknown, jsonUrl: string, ktx: KTX2Loader | null, farD = 260) {
    const generation = ++this.generation
    const J = json as MarshalsJson, booths = J.booths ?? []
    if (!booths.length) return
    this.farD = farD; this.nearD = Math.min(110, farD * 0.45)
    const dir = jsonUrl.replace(/[^/]*$/, ''), src = await loadGLB(dir + (J.file_marshal_npc ?? 'npc_marshal.glb'), () => {}, ktx)
    if (generation !== this.generation) { disposeTree(src.scene); return }
    this.anims = (src as unknown as { animations?: THREE.AnimationClip[] }).animations ?? []
    let k = 0
    for (const b of booths) for (const sp of b.marshal_spots ?? []) {
      const root = SkeletonUtils.clone(src.scene) as THREE.Object3D
      root.position.set(sp.pos[0], sp.pos[1], sp.pos[2]); root.rotation.y = sp.yaw; root.visible = false
      root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; m.frustumCulled = false } })
      const parts = new Map<string, THREE.Object3D>(); for (const n of ALL_FLAGS) { const o = root.getObjectByName(n); if (o) parts.set(n, o) }
      const mx = new THREE.AnimationMixer(root)
      this.group.add(root); this.crew.push({ root, mx, s: b.s, post: null, key: '', cur: null, next: 0, parts, seed: (k++ * 0.6180339) % 1 })
    }
    dlog('commissaires animés : ' + this.crew.length + ' (' + this.anims.length + ' clips)')
  }

  /** posts : sim.ctrl.posts ; scale de s : marshals.json est exprimé pour 6998,256 m, les postes sont mis à l'échelle du circuit */
  update(posts: Post[], dt: number, cam: THREE.Vector3, lapLength: number) {
    if (!this.crew.length) return
    if(this.posts!==posts){this.posts=posts;for(const m of this.crew)m.post=null}
    this.scale = lapLength / 6998.256
    const far2 = this.farD * this.farD, near2 = this.nearD * this.nearD
    for (const m of this.crew) {
      const p = m.root.position, dx = p.x - cam.x, dz = p.z - cam.z, d2 = dx * dx + dz * dz
      const vis = d2 < far2; if (m.root.visible !== vis) m.root.visible = vis
      if (!vis) continue
      if (!m.post && posts.length) { let g = 1e9; for (const q of posts) { let d = Math.abs(q.s - m.s * this.scale); d = Math.min(d, lapLength - d); if (d < g) { g = d; m.post = q } } }
      const st = this.force ?? (this.cheer ? 'clap' : (m.post ? (m.post.flag !== 'off' ? m.post.flag : m.post.panel) : 'off'))
      const key = st === 'sc' || st === 'vsc' ? 'double' : st === 'chequered' ? 'clap' : st
      const now = performance.now() / 1000
      if (key !== m.key || (key === 'off' && now > m.next)) {
        m.key = key
        const def = CLIP[key]
        const name = def ? def.clip : (Math.sin(now * 0.37 + m.seed * 40) > 0.62 ? 'look_screen' : (m.seed + Math.floor(now / 11)) % 2 > 0.5 ? 'idle_var' : 'idle')
        const clip = THREE.AnimationClip.findByName(this.anims, name) ?? THREE.AnimationClip.findByName(this.anims, 'idle')
        if (clip) {
          const act = m.mx.clipAction(clip); act.reset().setEffectiveWeight(1).play(); act.time = (m.seed * clip.duration) % clip.duration
          if (m.cur && m.cur !== act) m.cur.crossFadeTo(act, 0.4, false)
          m.cur = act
        }
        m.next = now + 7 + m.seed * 9
        const show = new Set(def?.show ?? []); for (const [n, o] of m.parts) o.visible = show.has(n)
      }
      if (d2 < near2 || key!=='off') m.mx.update(dt)
    }
  }
  dispose() {
    this.generation++
    for (const m of this.crew) { m.mx.stopAllAction(); m.mx.uncacheRoot(m.root) }
    this.group.removeFromParent(); disposeTree(this.group)
    this.crew = []; this.anims = []
  }
}
