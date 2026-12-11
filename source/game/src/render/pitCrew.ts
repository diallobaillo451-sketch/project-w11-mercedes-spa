/** DOK-7 · arrêts aux stands réalistes, pour TOUTES les voitures (joueur et IA), sur tous les circuits qui ont une voie des stands.
 *
 *  Déroulé, calqué sur un arrêt F1 réel (source/docs/RESEARCH_PITSTOP.md) :
 *   1. la voiture entre dans la voie → son équipe (18 mécaniciens) SORT du garage avec son matériel (crics, pistolets, roues
 *      neuves) : chacun part de son poste d'attente au fond du garage (pitPlan.HOME) et marche jusqu'à son poste autour de la case ;
 *      rien n'apparaît sur la case, aucun cric n'y est posé à l'avance ;
 *   2. à poste, attente (clips pc_ready_*) ; le cric arrière attend sur le côté et ne se place derrière la voiture qu'à son arrivée ;
 *   3. voiture arrêtée : clips pc_work_* lus à l'échelle de l'arrêt (t_ref = progression × 2,2 s, pitPlan) — levage avant/arrière,
 *      pistolets, roue usée retirée (la roue du modèle passe dans les mains du mécanicien, sans saut), roue neuve posée, stabilisateurs ;
 *      changement d'aileron avant : les voitures restent levées pendant que les deux mécaniciens de l'aileron travaillent (≈ 7 s de plus) ;
 *   4. voiture repartie : retour au garage, roues usées à la main (ramassées au sol), crics et pistolets rapportés ; puis l'équipe
 *      reste au fond du garage et n'est masquée qu'hors de vue.
 *  Plusieurs arrêts simultanés : une équipe par box, jusqu'à MAX_CREWS en même temps (au-delà, les plus lointains ne sont pas animés).
 *  Coût : rien tant qu'aucune voiture ne s'arrête ; une équipe = 18 maillages skinnés + accessoires, animée seulement à < 160 m.
 *  ?pitcrew=0 pour revenir aux arrêts sans mécaniciens. */
import * as THREE from 'three'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'
import { loadGLB, type Renderer } from './renderer.ts'
import type { RaceSim, Racer } from '../race/sim.ts'
import type { Pitlane } from '../track/pitlane.ts'
import { ROLES, HOME, stationOf, waitingOf, liftAt, T0, EV, makePath, sampleAt, angDiff, toWorld, yawTo, DEFAULT_GEOM, type Role, type CarFrame, type CarGeom, type Path, type V2 } from './pitPlan.ts'
import { collectWheels } from './wheelRig.ts'
import { dlog } from '../diag.ts'
import { urlQ } from '../urlq.ts'

type Key = number[]                                    // [t, x, y, z, qx, qy, qz, qw] dans le repère du mécanicien
type PropTracks = Record<string, Record<string, Key[]>>
const WALK_SPEED = 1.45, MAX_CREWS = 4, ANIM_D = 160, SHOW_D = 320
/** rôles retenus : la sucette (« board ») a disparu en F1 au profit des feux du portique — ils sont dans le garage du joueur */
const CREW_ROLES = ROLES.filter(r => r.kind !== 'board')
const WALK_CLIP: Record<string, string> = { gun: 'pc_walk_gun', on: 'pc_walk_wheel', jackF: 'pc_walk_jackF', jackR: 'pc_walk_jackR', wing: 'pc_walk_gun', off: 'walk', stab: 'walk' }
const PROP_OF: Record<string, string> = { gun: 'gun', wing: 'gun', on: 'wheel', off: 'wheel', jackF: 'jackF', jackR: 'jackR' }
/** ordre de sortie (s) : crics et pistolets d'abord, comme dans la voie des stands */
const DELAY: Record<string, number> = { jackF: 0, jackR: 0.2, gun: 0.4, on: 0.9, off: 0.6, stab: 1.2, wing: 1.0 }

/** repère du garage : origine au milieu de la façade, ex vers l'entrée de la voie, ez vers la voie (base éventuellement miroir) */
export interface GFrame { team: string; o: V2; y: number; ex: V2; ez: V2; stop: CarFrame; stopY: number; boxP: number; park?: V2[]; open?: boolean }
const gToW = (g: GFrame, x: number, z: number): V2 => ({ x: g.o.x + g.ex.x * x + g.ez.x * z, z: g.o.z + g.ex.z * x + g.ez.z * z })
const gYaw = (g: GFrame, yaw: number) => { const dx = Math.sin(yaw), dz = Math.cos(yaw); return Math.atan2(g.ex.x * dx + g.ez.x * dz, g.ex.z * dx + g.ez.z * dz) }

/** levage et roues du modèle pour chaque voiture servie (lus par fieldView et par la boucle du joueur) */
const liftOf = new WeakMap<Racer, number>(), wheelsOffOf = new WeakMap<Racer, number>()
export function crewLift(r: Racer): number | undefined { return liftOf.get(r) }
/** masque de roues retirées (bit 0 = FL … bit 3 = RR), undefined si aucun mécanicien ne sert la voiture */
export function crewWheelsOff(r: Racer): number | undefined { return wheelsOffOf.get(r) }
/** essais / qualifs : voiture poussée dans son garage par les mécaniciens, puis garée nez vers la voie, puis sortie (pose monde) */
export interface CarPose { x: number; y: number; z: number; hx: number; hz: number; v: number }
const poseOf = new WeakMap<Racer, CarPose>()
export function crewCarPose(r: Racer): CarPose | undefined { return poseOf.get(r) }
interface Push { r: Racer; g: GFrame; c: Crew | null; bay: number; ext?: CrewCtx['entry']; st: 'meet' | 'grab' | 'push' | 'park' | 'out'; path: Path; s: number; v: number; t: number; mem: Mem[]; spots: { u: number; v: number; clip: string }[] }
/** prises : deux mécaniciens aux pneus avant (ils poussent), deux aux pneus arrière (ils guident) — repère voiture u avant, v gauche */
const PUSH_SPOTS = [{ u: 2.2, v: 1.2, clip: 'jack_push' }, { u: 2.2, v: -1.2, clip: 'jack_push' }, { u: -1.75, v: 1.3, clip: 'walk' }, { u: -1.75, v: -1.3, clip: 'walk' }]
const PUSH_V = 0.95, OUT_V = 3.2

export interface CrewCtx { playerCar: THREE.Object3D | null; views: { r: Racer; obj: THREE.Object3D; wheels: { spin: THREE.Object3D }[] }[]; player: { stopT: number; total: number; committed: boolean; served: boolean; lift: { lift: number } } | null
  /** joueur poussé dans son garage (Game.garageEntry) */
  entry?: { pts: number[][]; s: number; v: number; go: boolean; fx: number; fz: number } | null }
interface Mem {
  role: Role; root: THREE.Object3D; mx: THREE.AnimationMixer; acts: Map<string, THREE.AnimationAction>; cur: string
  prop: THREE.Object3D | null; propOff: THREE.Matrix4 | null; track: Key[] | null
  x: number; z: number; yaw: number; y: number; path: Path | null; s: number; st: 'home' | 'out' | 'ready' | 'work' | 'pick' | 'back'
  wait: number; t: number; tgtYaw: number; slide: { x: number; z: number; t: number } | null
}
interface Crew { team: string; g: GFrame; mem: Mem[]; group: THREE.Group; car: Racer | null; st: 'idle' | 'out' | 'work' | 'back'; geom: CarGeom; frame: CarFrame
  wheels: THREE.Object3D[]; tRef: number; wing: boolean; extra: number; servedT: number; seen: number; jackAngle: number }

export class PitCrews {
  group = new THREE.Group()
  private src: THREE.Object3D | null = null
  private clips = new Map<string, THREE.AnimationClip>()
  private tracks: PropTracks = {}
  private props = new Map<string, THREE.Object3D>()
  private frames = new Map<string, GFrame>()
  private crews = new Map<string, Crew>()
  private pushes = new Map<Racer, Push>()
  private texCache = new Map<string, Promise<THREE.Texture | null>>()
  private ready = false
  private m4 = new THREE.Matrix4(); private m4b = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private s1 = new THREE.Vector3(1, 1, 1)
  private ren: Renderer
  constructor(ren: Renderer) { this.ren = ren; this.group.name = 'pit_crews' }
  static enabled() { return urlQ().get('pitcrew') !== '0' }

  async load() {
    const ktx = this.ren.ktxAny()
    const [mech, clipsG, propsG, tracks] = await Promise.all([
      loadGLB('./assets/spa_pits/npc_mechanic.glb', () => {}, ktx),
      loadGLB('./pitcrew/pc_clips.glb', () => {}),
      loadGLB('./pitcrew/pit_crew_props.glb', () => {}, ktx),
      fetch('./pitcrew/pc_props.json').then(r => r.json() as Promise<PropTracks>),
    ])
    this.src = mech.scene
    this.src.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; m.frustumCulled = true } })
    for (const c of [...(mech.animations ?? []), ...(clipsG.animations ?? [])]) this.clips.set(c.name, c)
    this.tracks = tracks
    for (const name of ['jack_front', 'jack_rear', 'wheelgun_car1_1']) {
      const n = propsG.scene.getObjectByName(name); if (!n) continue
      n.removeFromParent(); n.position.set(0, 0, 0); n.quaternion.identity(); n.updateMatrix()
      n.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.receiveShadow = false } })
      // conteneur : placeProp réécrit la matrice de l'accessoire, l'échelle propre du nœud (pistolet : 0,2) doit rester en dessous
      const holder = new THREE.Group(); holder.name = 'prop_' + name; holder.add(n)
      this.props.set(name === 'jack_front' ? 'jackF' : name === 'jack_rear' ? 'jackR' : 'gun', holder)
    }
    this.ready = true
    dlog(`mécaniciens : ${this.clips.size} clips, ${this.props.size} accessoires`)
  }

  /** repères des garages : un par équipe, au droit de la case d'arrêt réelle (RaceSim.boxOf, voie de travail à 2,7 m) */
  setFrames(list: GFrame[]) { this.frames.clear(); for (const f of list) this.frames.set(f.team, f) }
  frameOf(team: string) { return this.frames.get(team) ?? null }

  private texFor(team: string) {
    let p = this.texCache.get(team)
    if (!p) {
      p = this.ren.ktxAny().loadAsync(`./assets/spa_pits/npc_tex/npc_mechanic_${team}_1024.ktx2`).then(t => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; return t as THREE.Texture }).catch(() => null)
      this.texCache.set(team, p)
    }
    return p
  }

  private makeCrew(team: string, g: GFrame): Crew {
    const group = new THREE.Group(); group.name = 'crew_' + team; this.group.add(group)
    const mats = new Map<THREE.Material, THREE.Material>()
    const mem: Mem[] = []
    for (const role of CREW_ROLES) {
      const root = SkeletonUtils.clone(this.src!) as THREE.Object3D
      root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
        const src = m.material as THREE.MeshStandardMaterial; let mt = mats.get(src)
        if (!mt) { mt = src.clone(); mats.set(src, mt); void this.texFor(team).then(t => { if (t) { (mt as THREE.MeshStandardMaterial).map = t; mt!.needsUpdate = true } }) }
        m.material = mt })
      root.matrixAutoUpdate = false; root.visible = false
      group.add(root)
      const mx = new THREE.AnimationMixer(root)
      let prop: THREE.Object3D | null = null
      const pk = PROP_OF[role.kind]
      if (pk && pk !== 'wheel') { const p = this.props.get(pk); if (p) { prop = p.clone(true); prop.matrixAutoUpdate = false; prop.visible = false; group.add(prop) } }
      mem.push({ role, root, mx, acts: new Map(), cur: '', prop, propOff: null, track: null, x: 0, z: 0, yaw: 0, y: g.y, path: null, s: 0, st: 'home', wait: 0, t: 0, tgtYaw: 0, slide: null })
    }
    const crew: Crew = { team, g, mem, group, car: null, st: 'idle', geom: DEFAULT_GEOM, frame: g.stop, wheels: [], tRef: 0, wing: false, extra: 0, servedT: 0, seen: 0, jackAngle: 0 }
    this.crews.set(team, crew)
    return crew
  }

  private play(m: Mem, name: string, loop = true, fade = 0.18) {
    if (m.cur === name) return m.acts.get(name) ?? null
    const clip = this.clips.get(name); if (!clip) return null
    let a = m.acts.get(name)
    if (!a) { a = m.mx.clipAction(clip); m.acts.set(name, a) }
    a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop
    const prev = m.cur ? m.acts.get(m.cur) : null
    a.play(); if (prev && fade > 0) a.crossFadeFrom(prev, fade, false); else if (prev) prev.stop()
    m.cur = name
    const pk = PROP_OF[m.role.kind]
    m.track = pk ? this.tracks[name]?.[pk] ?? null : null
    return a
  }

  /** pose d'un accessoire suivant la trajectoire du clip, à l'instant t du clip */
  private propLocal(track: Key[], t: number, out: THREE.Matrix4) {
    let i = 1; while (i < track.length - 1 && track[i][0] < t) i++
    const a = track[i - 1], b = track[i], f = Math.max(0, Math.min(1, (t - a[0]) / Math.max(1e-4, b[0] - a[0])))
    this.v.set(a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f)
    const qa = new THREE.Quaternion(a[4], a[5], a[6], a[7]), qb = new THREE.Quaternion(b[4], b[5], b[6], b[7])
    this.q.slerpQuaternions(qa, qb, f)
    return out.compose(this.v, this.q, this.s1)
  }

  private rootMatrix(m: Mem, out: THREE.Matrix4) { this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, m.yaw); this.v.set(m.x, m.y, m.z); return out.compose(this.v, this.q, this.s1) }

  /** voiture → repère (position du milieu de l'empattement, cap) et matrices des 4 roues dans le monde */
  private carPose(r: Racer, playerCar: THREE.Object3D | null, views: { r: Racer; obj: THREE.Object3D; wheels: { spin: THREE.Object3D }[] }[]) {
    const v = r.player ? null : views.find(q => q.r === r) ?? null
    const wheels: THREE.Object3D[] = r.player ? (playerCar ? collectWheels(playerCar).map(w => w.spin) : []) : (v ? v.wheels.slice(0, 4).map(w => w.spin) : [])
    return { v, wheels }
  }
  private wheelWorld(w: THREE.Object3D, carObj: THREE.Object3D | null, out: THREE.Matrix4) {
    if (!carObj) { w.updateWorldMatrix(true, false); return out.copy(w.matrixWorld) }
    // IA : niveau de LOD peut-être masqué → on recompose roue → caisse à la main
    out.identity(); let o: THREE.Object3D | null = w
    while (o && o !== carObj) { o.updateMatrix(); out.premultiply(o.matrix); o = o.parent }
    return out.premultiply(carObj.matrix)
  }

  /** à appeler à chaque image, après la simulation */
  update(sim: RaceSim | null, dt: number, cam: THREE.Camera, ctx: CrewCtx) {
    if (!this.ready || !sim || !sim.pit) return
    this.playerCar = ctx.playerCar; this.playerLift = ctx.player?.lift ?? null
    const camP = cam.position
    // 1) qui vient s'arrêter ?
    const want = new Map<string, Racer>()
    for (const r of sim.cars) {
      if (r.out) continue
      let coming = false
      if (r.player) coming = sim.kind === 'race' && !!ctx.player && (ctx.player.committed || ctx.player.stopT > 0) && !ctx.player.served   // essais / qualifs : l'équipe pousse la voiture au garage (updatePushes)
      else coming = r.mode === 'pit' && r.boxP > 0 && !(sim.kind !== 'race' && r.prevMode === 'garage' && this.frames.get(r.team)?.park)
      if (!coming) continue
      const cur = want.get(r.team)
      if (!cur || (r.boxP - r.pitP) < (cur.boxP - cur.pitP)) want.set(r.team, r)
    }
    for (const [team, r] of want) {
      const g = this.frames.get(team); if (!g) continue
      let c = this.crews.get(team)
      if (c && c.st !== 'idle' && c.car && c.car !== r) continue
      if (!c) { if ([...this.crews.values()].filter(k => k.st !== 'idle').length >= MAX_CREWS) continue; c = this.makeCrew(team, g) }
      if (c.st === 'idle' || (c.st === 'back' && c.car !== r)) this.dispatch(c, r, ctx)
    }
    // 1 bis) essais / qualifs : voitures rentrées au garage (poussées par les mécaniciens)
    if (sim.kind !== 'race') this.updatePushes(sim, dt, camP, ctx)
    // 2) chaque équipe active
    for (const c of this.crews.values()) {
      if (c.st === 'idle') continue
      const d = Math.hypot(c.g.o.x - camP.x, c.g.o.z - camP.z)
      this.step(c, sim, dt, ctx, d)
      c.group.visible = d < SHOW_D
    }
  }

  // ---------------------------------------------------------------- essais / qualifs : retour au garage
  private updatePushes(sim: RaceSim, dt: number, camP: THREE.Vector3, ctx: CrewCtx) {
    // joueur : la voiture arrêtée devant le garage, quatre mécaniciens viennent la pousser (Game.garageEntry)
    const pl = sim.cars.find(r => r.player)
    if (pl && ctx.entry && !this.pushes.has(pl)) {
      const g = this.frames.get(pl.team)
      if (g) {
        const c = this.crews.get(pl.team) ?? this.makeCrew(pl.team, g)
        const E = ctx.entry, path = makePath(E.pts.map(q => ({ x: q[0], z: q[1] })), 0)
        const P: Push = { r: pl, g, c, bay: 0, ext: E, st: 'meet', path, s: 0, v: 0, t: 0, mem: c.mem.filter(m => m.role.kind === 'off').slice(0, 4), spots: PUSH_SPOTS }
        const f0: CarFrame = { x: E.pts[0][0], z: E.pts[0][1], fx: E.fx, fz: E.fz }
        P.mem.forEach((m, i) => {
          const h = HOME[m.role.id] ?? { x: 0, z: -2, yaw: 0 }, w = gToW(g, h.x, h.z)
          m.x = w.x; m.z = w.z; m.y = g.y; m.yaw = gYaw(g, h.yaw); m.root.visible = true; m.st = 'out'; m.slide = null
          const sp = this.spotW(f0, P.spots[i]), wait = { x: sp.x - g.ez.x * 1.2, z: sp.z - g.ez.z * 1.2 }, door = gToW(g, h.x, 0.8)
          m.path = makePath([{ x: m.x, z: m.z }, door, wait], 2); m.s = 0; m.wait = 0.25 * i
        })
        P.st = 'grab'; this.pushes.set(pl, P)
        dlog('essais : les mécaniciens poussent la voiture du joueur dans son garage')
      }
    }
    for (const r of sim.cars) {
      if (r.player || r.out || this.pushes.has(r)) continue
      const g = this.frames.get(r.team); if (!g?.park) continue
      const parked = r.mode === 'garage'   // déjà au garage (début de séance) : garée à sa place, visible
      if (!parked && (r.mode !== 'pit' || r.prevMode !== 'garage' || !(r.boxP > 0) || r.boxP - r.pitP > 90)) continue
      const mates = sim.cars.filter(k => k.team === r.team).sort((a, b) => a.i - b.i)
      const bay = Math.max(0, mates.indexOf(r)) % 2
      if ([...this.pushes.values()].some(p => p.g === g && p.bay === bay)) continue
      const c = parked ? null : this.crews.get(r.team) ?? this.makeCrew(r.team, g)
      const kind = bay === 0 ? 'off' : 'on'
      const mem = c ? c.mem.filter(m => m.role.kind === kind).slice(0, 4) : []
      // trajet de la caisse : de la case (voie de travail) au fond de la baie, en marche arrière, nez vers la voie à l'arrivée
      const P0 = { x: g.stop.x, z: g.stop.z }, P3 = g.park[bay]
      const f = { x: g.stop.fx, z: g.stop.fz }, L1 = 3.2, L2 = 4.6
      const P1 = { x: P0.x - f.x * L1, z: P0.z - f.z * L1 }, P2 = { x: P3.x + g.ez.x * L2, z: P3.z + g.ez.z * L2 }
      const pts: V2[] = []
      for (let i = 0; i <= 40; i++) { const t = i / 40, a = (1 - t) ** 3, b = 3 * (1 - t) ** 2 * t, cc = 3 * (1 - t) * t * t, d = t ** 3; pts.push({ x: a * P0.x + b * P1.x + cc * P2.x + d * P3.x, z: a * P0.z + b * P1.z + cc * P2.z + d * P3.z }) }
      const P: Push = { r, g, c, bay, st: 'meet', path: makePath(pts, 0), s: 0, v: 0, t: 0, mem, spots: PUSH_SPOTS }
      if (parked) { P.st = 'park'; P.s = P.path.len; P.mem = []; this.pushes.set(r, P); continue }
      // les quatre sortent du garage et attendent à 1,6 m de la case, côté garage (la voiture ne leur passe pas dessus)
      mem.forEach((m, i) => {
        const h = HOME[m.role.id] ?? { x: 0, z: -2, yaw: 0 }, w = gToW(g, h.x, h.z)
        m.x = w.x; m.z = w.z; m.y = g.y; m.yaw = gYaw(g, h.yaw); m.root.visible = true; m.st = 'out'; m.slide = null
        const sp = this.spotW(g.stop, P.spots[i]), wait = { x: sp.x - g.ez.x * 1.6, z: sp.z - g.ez.z * 1.6 }, door = gToW(g, h.x, 0.8)
        m.path = makePath([{ x: m.x, z: m.z }, door, wait], 2); m.s = 0; m.wait = 0.3 * i
        if (m.prop) m.prop.visible = false
      })
      this.pushes.set(r, P)
      dlog(`essais : ${r.code ?? r.team} rentre, ${mem.length} mécaniciens vont pousser la voiture au garage`)
    }
    for (const [r, P] of this.pushes) {
      const g = P.g
      if (P.ext) {
        const E = ctx.entry
        if (P.st === 'grab' || P.st === 'push') {
          if (!E || E !== P.ext) { P.st = 'park'; P.s = P.path.len; this.sendHome(P) }
          else {
            if (P.st === 'grab') { P.t += dt; if (P.t > 1.2 && P.mem.every(m => !m.path)) { P.st = 'push'; E.go = true } }
            P.s = E.s; P.v = E.v
          }
        }
        const car: CarFrame = E && E === P.ext ? (() => { const ps = sampleAt(P.path, P.s); return { x: ps.x, z: ps.z, fx: E.fx, fz: E.fz } })() : this.carAt(P)
        const camD = Math.hypot(g.o.x - camP.x, g.o.z - camP.z)
        for (let i = 0; i < P.mem.length; i++) this.stepPusher(P, P.mem[i], i, car, dt, camD)
        if (P.st === 'park' && P.mem.every(m => m.st === 'home')) this.pushes.delete(r)
        continue
      }
      if (r.out || r.mode === 'dnf') { this.endPush(P); continue }
      const car = this.carAt(P)
      if (P.st === 'meet' && r.mode === 'pit' && r.boxP > 0 && r.pitP >= r.boxP - 0.01) { P.st = 'grab'; P.t = 0 }
      if (P.st === 'meet' && r.mode === 'garage') { P.st = 'grab'; P.t = 0 }
      if (P.st === 'grab') { P.t += dt; if (P.t > 1.6 && P.mem.every(m => !m.path)) { P.st = 'push'; P.t = 0 } }
      if (P.st === 'push') {
        P.v = Math.min(PUSH_V, P.v + dt * 0.6, Math.sqrt(2 * 0.5 * Math.max(0, P.path.len - P.s)) + 0.05)
        P.s += P.v * dt
        if (P.s >= P.path.len) { P.s = P.path.len; P.v = 0; P.st = 'park'; this.sendHome(P) }
      }
      if (P.st === 'park' && r.mode === 'pit' && r.prevMode === 'out') { P.st = 'out'; P.v = 0 }
      if (P.st === 'out') {
        P.v = Math.min(OUT_V, P.v + dt * 1.4); P.s -= P.v * dt
        if (P.s <= 0) { this.endPush(P); continue }
      }
      if (P.st === 'park' && r.mode !== 'garage' && r.mode !== 'pit') { this.endPush(P); continue }
      // pose de la voiture : au départ, elle reste là où la simulation l'a arrêtée
      if (P.st === 'meet') poseOf.delete(r)
      else { const k = P.s / Math.max(0.1, P.path.len); poseOf.set(r, { x: car.x, y: g.stopY + (g.y - g.stopY) * Math.min(1, k * 1.4), z: car.z, hx: car.fx, hz: car.fz, v: P.st === 'out' ? P.v : -P.v }) }
      const camD = Math.hypot(g.o.x - camP.x, g.o.z - camP.z)
      for (let i = 0; i < P.mem.length; i++) this.stepPusher(P, P.mem[i], i, car, dt, camD)
    }
  }
  /** repère voiture le long du trajet (avant = sens inverse du trajet : la voiture recule vers le garage) */
  private carAt(P: Push): CarFrame {
    const ps = sampleAt(P.path, P.s)
    if (P.s <= 0.01) return P.g.stop
    return { x: ps.x, z: ps.z, fx: -Math.sin(ps.yaw), fz: -Math.cos(ps.yaw) }
  }
  private spotW(f: CarFrame, sp: { u: number; v: number }) { return toWorld(f, sp.u, sp.v) }
  private stepPusher(P: Push, m: Mem, i: number, car: CarFrame, dt: number, camD: number) {
    const sp = P.spots[i], g = P.g
    if (m.path) {
      if (m.wait > 0) { m.wait -= dt } else {
        this.play(m, 'walk'); const a = m.acts.get('walk'); if (a) a.timeScale = 1
        m.s += WALK_SPEED * dt; const ps = sampleAt(m.path, m.s)
        m.x = ps.x; m.z = ps.z; m.yaw += angDiff(m.yaw, ps.yaw) * Math.min(1, dt * 7)
        const k = Math.min(1, m.s / Math.max(0.1, m.path.len))
        m.y = m.st === 'back' ? g.stopY + (g.y - g.stopY) * k : g.y + (g.stopY - g.y) * k
        if (m.s >= m.path.len) { m.path = null; if (m.st === 'back') { m.st = 'home'; this.play(m, i % 2 ? 'tyre_change' : 'idle_var') } else this.play(m, 'idle') }
      }
    } else if (P.st === 'grab' || P.st === 'push') {
      const w = this.spotW(car, sp), face = yawTo(-car.fx, -car.fz)
      const k = P.st === 'grab' ? Math.min(1, dt * 3) : 1
      m.x += (w.x - m.x) * k; m.z += (w.z - m.z) * k; m.yaw += angDiff(m.yaw, face) * Math.min(1, dt * 6)
      const kk = P.s / Math.max(0.1, P.path.len); m.y = g.stopY + (g.y - g.stopY) * Math.min(1, kk * 1.4)
      const a = this.play(m, sp.clip)
      if (a) a.timeScale = sp.clip === 'walk' ? Math.max(0.05, P.v / WALK_SPEED) : P.st === 'grab' ? 0.15 : 0.4 + P.v * 0.65
    } else if (m.st === 'home') { m.yaw += angDiff(m.yaw, m.tgtYaw) * Math.min(1, dt * 5) }
    if (camD < ANIM_D) m.mx.update(dt)
    this.rootMatrix(m, m.root.matrix); m.root.matrixWorldNeedsUpdate = true
  }
  private sendHome(P: Push) {
    const g = P.g
    for (const m of P.mem) {
      // autour de la voiture garée (roues, aileron avant) : le travail continue dans le garage
      const i = P.mem.indexOf(m), car = this.carAt(P), sp = [{ u: 1.85, v: 1.35 }, { u: 1.85, v: -1.35 }, { u: -1.8, v: 1.35 }, { u: -1.8, v: -1.35 }][i % 4]
      const dst = toWorld(car, sp.u, sp.v)
      m.st = 'back'; m.path = makePath([{ x: m.x, z: m.z }, dst], 1); m.s = 0; m.wait = 0.5 + i * 0.2; m.tgtYaw = yawTo(car.x - dst.x, car.z - dst.z)
    }
  }
  private endPush(P: Push) {
    poseOf.delete(P.r); this.pushes.delete(P.r)
    for (const m of P.mem) if (m.st === 'home' || m.st === 'back' || m.st === 'out') { if (!P.c || P.c.st === 'idle') { m.st = 'home' } }
  }

  private dispatch(c: Crew, r: Racer, ctx: CrewCtx) {
    c.car = r; c.st = 'out'; c.tRef = 0; c.extra = 0; c.servedT = 0; c.wing = !r.player && r.dmg.fw > 0.2
    const { wheels } = this.carPose(r, ctx.playerCar, ctx.views)
    c.wheels = wheels
    c.frame = c.g.stop; c.geom = DEFAULT_GEOM
    for (const m of c.mem) {
      const h = HOME[m.role.id] ?? { x: 0, z: -2, yaw: 0 }
      if (m.st === 'home' || !m.root.visible) { const p = gToW(c.g, h.x, h.z); m.x = p.x; m.z = p.z; m.yaw = gYaw(c.g, h.yaw); m.y = c.g.y; m.root.visible = true }
      m.st = 'out'; m.wait = DELAY[m.role.kind] ?? 0.5; m.t = 0; m.slide = null
      // chemin : poste d'attente du garage → seuil de la porte → poste autour de la voiture (cric arrière : sur le côté)
      const dst = waitingOf(m.role, c.frame, c.geom)
      const local = { x: (h.x), z: 0.8 }
      const door = gToW(c.g, local.x, local.z)
      m.path = makePath([{ x: m.x, z: m.z }, door, { x: (door.x + dst.x) / 2, z: (door.z + dst.z) / 2 }, { x: dst.x, z: dst.z }], 2); m.s = 0; m.tgtYaw = dst.yaw
      if (m.role.kind === 'on') this.giveWheel(c, m, 'new')
      if (m.role.kind === 'off' && m.prop) m.prop.visible = false
      this.play(m, 'pc_ready_' + m.role.kind)
    }
    dlog(`arrêt ${r.code ?? r.team} : l'équipe ${c.team} sort du garage`)
  }

  /** matrice de la caisse arrêtée sur sa case (même convention que fieldView : +Z du modèle vers l'arrière) */
  private carStop(c: Crew, out: THREE.Matrix4) {
    const f = c.frame, vy = new THREE.Vector3(0, 1, 0), vz = new THREE.Vector3(-f.fx, 0, -f.fz).normalize(), vx = new THREE.Vector3().crossVectors(vy, vz)
    // échelle de la caisse (les modèles IA sont mis à l'échelle sur l'objet LOD) — sans elle, la roue apportée du garage serait géante
    const o = c.car?.player ? this.playerCar : this.findView(c)
    let k = 1; if (o) { if (c.car?.player) o.updateWorldMatrix(true, false); else o.updateMatrix(); k = this.v.setFromMatrixScale(c.car?.player ? o.matrixWorld : o.matrix).x }
    return out.makeBasis(vx.multiplyScalar(k), vy.multiplyScalar(k), vz.multiplyScalar(k)).setPosition(f.x, c.g.stopY + 0.04, f.z)
  }
  /** roue → caisse (repère du modèle) */
  private wheelLocal(c: Crew, corner: number, out: THREE.Matrix4) {
    const w = c.wheels[corner], r = c.car
    if (!w || !r) return null
    if (r.player) { const car = this.playerCar; if (!car) return null; car.updateWorldMatrix(true, true); return out.copy(car.matrixWorld).invert().multiply(w.matrixWorld) }
    const carObj = this.findView(c); out.identity(); let o: THREE.Object3D | null = w
    while (o && o !== carObj && o.parent) { o.updateMatrix(); out.premultiply(o.matrix); o = o.parent }
    return out
  }
  /** décalage main → roue : la roue tenue coïncide exactement avec celle de la voiture à l'instant de l'échange */
  private wheelOffset(c: Crew, m: Mem) {
    const corner = m.role.corner ?? 0, kind = m.role.kind
    const track = this.tracks['pc_work_' + kind]?.wheel; if (!track) return
    const loc = this.wheelLocal(c, corner, new THREE.Matrix4()); if (!loc) return
    const st = stationOf(m.role, c.frame, c.geom)
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, st.yaw); this.v.set(st.x, c.g.stopY, st.z)
    const Rh = new THREE.Matrix4().compose(this.v, this.q, this.s1)
    const Lh = this.propLocal(track, kind === 'off' ? EV.oldWheelOff : EV.newWheelOn, new THREE.Matrix4())
    const hand = kind === 'off' ? EV.oldWheelOff : EV.newWheelOn
    let car: THREE.Matrix4
    if (c.st === 'work' && c.car?.player && this.playerCar) { this.playerCar.updateWorldMatrix(true, false); car = this.playerCar.matrixWorld.clone(); car.elements[13] += liftAt(hand) - (this.playerLift?.lift ?? 0) }
    else if (c.st === 'work' && !c.car?.player && this.findView(c)) { car = this.findView(c)!.matrix.clone(); car.elements[13] = c.car!.wy + liftAt(hand) }
    else { car = this.carStop(c, new THREE.Matrix4()); car.elements[13] += liftAt(hand) - 0.04 }
    const Ww = car.multiply(loc)
    m.propOff = Rh.multiply(Lh).invert().multiply(Ww)
  }
  private playerCar: THREE.Object3D | null = null; private playerLift: { lift: number } | null = null
  /** roue tenue : clone de la roue du modèle (pneus Pirelli de la voiture, gomme du train servi) */
  private giveWheel(c: Crew, m: Mem, which: 'new' | 'old') {
    const corner = m.role.corner ?? 0, w = c.wheels[corner]
    if (m.prop) { m.prop.removeFromParent(); m.prop = null }
    if (!w) return
    const p = w.clone(true); p.matrixAutoUpdate = false; p.visible = true
    p.traverse(o => { const mm = o as THREE.Mesh; if (mm.isMesh) { mm.castShadow = false; mm.receiveShadow = false; mm.visible = true } else o.visible = true })
    c.group.add(p); m.prop = p; m.propOff = null
    this.wheelOffset(c, m)
    void which
  }

  private serviceTime(c: Crew, sim: RaceSim, ctx: CrewCtx) {
    const r = c.car!
    if (r.player) { const P = ctx.player; if (!P || P.stopT <= 0) return null; return { e: P.stopT, T: Math.max(0.5, P.total), done: P.served } }
    if (r.mode !== 'pit' || r.boxP <= 0 || r.pitP < r.boxP - 0.01 || r.pitT < 0) return r.pitT < 0 && c.st === 'work' ? { e: 1, T: 1, done: true } : null
    const tot = (r as Racer & { _pitTot?: number })._pitTot || 0
    if (!tot) return { e: 0, T: 3, done: false }
    return { e: tot - Math.max(0, r.pitT), T: tot, done: r.pitT <= 0 }
    void sim
  }

  private step(c: Crew, sim: RaceSim, dt: number, ctx: CrewCtx, camD: number) {
    const r = c.car!
    const sv = c.st === 'back' ? null : this.serviceTime(c, sim, ctx)
    // voiture arrêtée : passage au travail, repère RÉEL de la voiture (le joueur peut s'arrêter à ±3 m de la case)
    if (c.st === 'out' && sv && !sv.done) {
      c.st = 'work'
      const f: CarFrame = { x: r.wx, z: r.wz, fx: r.hx, fz: r.hz }
      c.frame = f; c.geom = this.measureGeom(c, r, ctx) ?? DEFAULT_GEOM
      for (const m of c.mem) { const st = stationOf(m.role, f, c.geom); m.slide = { x: st.x, z: st.z, t: 0 }; m.tgtYaw = st.yaw; m.st = 'work'; m.path = null; m.y = c.g.stopY; if (m.prop && (m.role.kind === 'on' || m.role.kind === 'off')) this.wheelOffset(c, m) }
    }
    if (c.st === 'work') {
      if (!sv || sv.done) { c.servedT += dt } 
      if (sv && !sv.done) {
        const W = sv.T, mainW = c.wing ? Math.max(1.2, W - 7) : W, e = sv.e
        let t: number
        if (e < W - 0.35) t = Math.min(1.95, e / Math.max(0.3, mainW - 0.35) * 1.95 * ((mainW - 0.35) / mainW) + 0)
        else t = 1.95 + Math.min(1, (e - (W - 0.35)) / 0.35) * (T0 - 1.95)
        c.tRef = Math.max(c.tRef, Math.min(T0, t))
        c.extra = c.wing ? e : 0
      } else c.tRef = Math.min(2.4, c.tRef + dt)
      liftOf.set(r, liftAt(c.tRef))
      if (r.player && ctx.player) ctx.player.lift.lift = liftAt(c.tRef)
      const off = c.tRef >= EV.oldWheelOff && c.tRef < EV.newWheelOn ? 15 : 0
      wheelsOffOf.set(r, off)
      // la voiture est repartie (≥ 4 m de sa case, ou service fini depuis 1,5 s) → retour au garage
      const gone = Math.hypot(r.wx - c.frame.x, r.wz - c.frame.z) > 4 || c.servedT > 6
      if ((sv?.done || !sv) && gone) this.release(c)
    }
    if (c.st === 'out' || c.st === 'work') {
      // le cric arrière ne se place qu'au passage de la voiture : < 6 m de la case
      if (c.st === 'out' && !r.player && r.mode === 'pit' && r.boxP - r.pitP < 6) { const m = c.mem.find(k => k.role.kind === 'jackR'); if (m && m.st === 'ready') { const st = stationOf(m.role, c.frame, c.geom); m.slide = { x: st.x, z: st.z, t: 0 }; m.tgtYaw = st.yaw } }
    }
    const anim = camD < ANIM_D
    let allHome = c.st === 'back'
    for (const m of c.mem) {
      this.stepMem(c, m, dt)
      if (m.st !== 'home') allHome = false
      if (anim || m.st === 'work') m.mx.update(dt)
      this.rootMatrix(m, m.root.matrix); m.root.matrixWorldNeedsUpdate = true
      this.placeProp(c, m)
    }
    if (allHome) { c.st = 'idle'; c.car = null; if (camD > 60) for (const m of c.mem) { m.root.visible = false; if (m.prop) m.prop.visible = false } }
  }

  private measureGeom(c: Crew, r: Racer, ctx: CrewCtx): CarGeom | null {
    const { v, wheels } = this.carPose(r, ctx.playerCar, ctx.views)
    if (wheels.length < 4) return null
    const carObj = r.player ? ctx.playerCar : v?.obj ?? null
    if (!carObj) return null
    carObj.updateMatrix()
    const inv = (r.player ? (carObj.updateWorldMatrix(true, false), carObj.matrixWorld) : carObj.matrix).clone().invert()
    const u: number[] = [], vv: number[] = []
    for (const w of wheels) { const M = this.wheelWorld(w, r.player ? null : carObj, this.m4); this.v.setFromMatrixPosition(M).applyMatrix4(inv); u.push(-this.v.z); vv.push(-this.v.x) }
    if (u.some(x => !isFinite(x)) || Math.abs(u[0] - u[2]) < 2) return null
    c.wheels = wheels
    return { u, v: vv }
  }

  private release(c: Crew) {
    c.st = 'back'
    if (c.car) { liftOf.delete(c.car); wheelsOffOf.delete(c.car) }
    for (const m of c.mem) {
      const h = HOME[m.role.id] ?? { x: 0, z: -2, yaw: 0 }
      const home = gToW(c.g, h.x, h.z), door = gToW(c.g, h.x, 0.8)
      m.wait = 0.25 + Math.random() * 0.9
      m.path = makePath([{ x: m.x, z: m.z }, { x: (m.x + door.x) / 2, z: (m.z + door.z) / 2 }, door, home], 2); m.s = 0; m.tgtYaw = gYaw(c.g, h.yaw)
      m.slide = null
      if (m.role.kind === 'off') { m.st = 'pick'; m.t = 0; m.wait = 0.15 } else m.st = 'back'
      if (m.role.kind === 'on' && m.prop) { m.prop.removeFromParent(); m.prop = null }
    }
  }

  private stepMem(c: Crew, m: Mem, dt: number) {
    if (m.slide) {   // court ajustement (≤ 0,5 s) vers le poste exact
      m.slide.t += dt; const k = Math.min(1, m.slide.t / 0.45)
      m.x += (m.slide.x - m.x) * Math.min(1, k + dt * 6); m.z += (m.slide.z - m.z) * Math.min(1, k + dt * 6)
      m.yaw += angDiff(m.yaw, m.tgtYaw) * Math.min(1, dt * 10)
      if (k >= 1) { m.x = m.slide.x; m.z = m.slide.z; m.slide = null }
    }
    if (m.st === 'out' || m.st === 'back') {
      if (m.wait > 0) { m.wait -= dt; if (m.st === 'back') this.play(m, m.role.kind === 'off' ? 'pc_walk_wheel' : WALK_CLIP[m.role.kind] ?? 'walk'); return }
      const p = m.path!
      this.play(m, m.st === 'back' && m.role.kind === 'on' ? 'walk' : m.st === 'back' && m.role.kind === 'off' ? 'pc_walk_wheel' : WALK_CLIP[m.role.kind] ?? 'walk')
      m.s += WALK_SPEED * dt
      const ps = sampleAt(p, m.s)
      m.x = ps.x; m.z = ps.z; m.yaw += angDiff(m.yaw, ps.yaw) * Math.min(1, dt * 7)
      { const k = Math.min(1, m.s / Math.max(0.1, p.len)); m.y = m.st === 'out' ? c.g.y + (c.g.stopY - c.g.y) * k : c.g.stopY + (c.g.y - c.g.stopY) * k }
      if (m.s >= p.len) {
        m.path = null
        if (m.st === 'out') { m.st = 'ready'; this.play(m, 'pc_ready_' + m.role.kind) }
        else { m.st = 'home'; this.play(m, 'idle'); if (m.role.kind === 'off' && m.prop) { m.prop.removeFromParent(); m.prop = null } }
      }
      return
    }
    if (m.st === 'ready') { m.yaw += angDiff(m.yaw, m.tgtYaw) * Math.min(1, dt * 6); return }
    if (m.st === 'home') { m.yaw += angDiff(m.yaw, m.tgtYaw) * Math.min(1, dt * 4); return }
    if (m.st === 'work') {
      const a = this.play(m, 'pc_work_' + m.role.kind, false, 0.12)
      if (a) { a.time = m.role.kind === 'wing' && c.wing ? (c.extra % 2.2) : Math.min(2.39, c.tRef); a.paused = true }
      if (m.role.kind === 'off' && !m.prop && c.tRef >= EV.oldWheelOff) { this.giveWheel(c, m, 'old') }
      return
    }
    if (m.st === 'pick') {   // roue usée ramassée au sol, puis retour
      if (m.wait > 0) { m.wait -= dt; return }
      const a = this.play(m, 'pc_pickup_wheel_floor', false, 0.15)
      m.t += dt; if (a) { a.time = Math.min(1.79, m.t); a.paused = true }
      if (m.t >= 1.8) { m.st = 'back'; m.wait = 0 }
    }
  }

  private placeProp(c: Crew, m: Mem) {
    const p = m.prop; if (!p) return
    const corner = m.role.corner ?? 0
    const show = m.root.visible && (m.role.kind !== 'on' || c.st !== 'work' || c.tRef < EV.newWheelOn) && (m.role.kind !== 'off' || c.st !== 'work' || c.tRef >= EV.oldWheelOff)
    p.visible = show; if (!show || !m.track) { if (!m.track) p.visible = show && m.st === 'home' ? false : p.visible && !!m.track; return }
    const a = m.acts.get(m.cur); const t = a ? a.time : 0
    const R = this.rootMatrix(m, this.m4b)
    const L = this.propLocal(m.track, t, this.m4)
    const W = R.multiply(L)
    if (m.propOff) W.multiply(m.propOff)
    p.matrix.copy(W); p.matrixWorldNeedsUpdate = true
  }
  private viewsRef: { r: Racer; obj: THREE.Object3D }[] = []
  setViews(v: { r: Racer; obj: THREE.Object3D }[]) { this.viewsRef = v }
  private findView(c: Crew) { return this.viewsRef.find(v => v.r === c.car)?.obj ?? null }

  dispose() {
    for (const c of this.crews.values()) { for (const m of c.mem) { m.mx.stopAllAction(); m.mx.uncacheRoot(m.root) } c.group.removeFromParent() }
    for (const P of this.pushes.values()) poseOf.delete(P.r)
    this.pushes.clear(); this.crews.clear(); this.group.removeFromParent()
  }
}

/** repères des garages pour tous les circuits : Spa (pits.json → garages[].frame) ou façade trouvée par lancer de rayon
 *  depuis la case d'arrêt, perpendiculairement à la voie (porte box-door des tuiles, sinon premier mur vertical à 2–25 m). */
export function computeFrames(sim: RaceSim, pit: Pitlane, track: THREE.Object3D | null, spa: { team: string; frame?: { pos: number[]; yaw: number }; pit_stop?: { pos: number[] }; car_park?: number[][] }[] | null): GFrame[] {
  const teams = [...new Set(sim.cars.map(r => r.team))]
  const out: GFrame[] = []
  const ray = new THREE.Raycaster(), smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: 0 }
  const nrm = new THREE.Vector3()
  for (const team of teams) {
    const p = sim.boxOf(team); if (!(p > 0)) continue
    const c = pit.cum; let lo = 0, hi = c.length - 1
    while (lo < hi - 1) { const m = (lo + hi) >> 1; if (c[m] <= p) lo = m; else hi = m }
    const k1 = Math.min(pit.n - 1, lo + 1), f = Math.max(0, Math.min(1, (p - c[lo]) / Math.max(0.01, c[k1] - c[lo])))
    const px = pit.x[lo] + (pit.x[k1] - pit.x[lo]) * f, pz = pit.z[lo] + (pit.z[k1] - pit.z[lo]) * f
    let tx = pit.x[k1] - pit.x[lo], tz = pit.z[k1] - pit.z[lo]; const tn = Math.hypot(tx, tz) || 1; tx /= tn; tz /= tn
    const c0 = sim.track.centre(pit.s[lo]); let gx = px - c0.x, gz = pz - c0.z; const gl = Math.hypot(gx, gz) || 1; gx /= gl; gz /= gl
    const sx = px + gx * 2.7, sz = pz + gz * 2.7
    // direction « vers les garages » perpendiculaire à la voie
    const sd = Math.sign(-tz * gx + tx * gz) || 1, ox = -tz * sd, oz = tx * sd
    const sy = sim.track.sample(sx, sz, 0, smp).h
    const stop: CarFrame = { x: sx, z: sz, fx: tx, fz: tz }
    const S = spa?.find(g => g.team === team)
    if (S?.frame) {
      const yaw = S.frame.yaw
      const park = S.car_park?.length === 2 ? S.car_park.map(q => ({ x: q[0], z: q[2] })) : undefined
      out.push({ team, o: { x: S.frame.pos[0], z: S.frame.pos[2] }, y: S.frame.pos[1], ex: { x: Math.cos(yaw), z: -Math.sin(yaw) }, ez: { x: Math.sin(yaw), z: Math.cos(yaw) }, stop, stopY: sy, boxP: p, park, open: true })
      continue
    }
    let dF = 4.5, floorY = sy, open = false
    if (track) {
      const wallAt = (hy: number) => { ray.set(new THREE.Vector3(sx, sy + hy, sz), new THREE.Vector3(ox, 0, oz)); ray.near = 1.5; ray.far = 25
        return ray.intersectObject(track, true).find(q => (q.object as THREE.Mesh).isMesh && !(q.object as THREE.InstancedMesh).isInstancedMesh && (!q.face || Math.abs(nrm.copy(q.face.normal).transformDirection(q.object.matrixWorld).y) < 0.5)) }
      const h = wallAt(1.0), h2 = wallAt(2.3)
      if (h) dF = h.distance
      // DOK-7 : vraie façade de garage (même plan à 1,0 m et 2,3 m, entre 3 et 14 m de la case) → garage ouvert et aménagé
      open = !!h && !!h2 && Math.abs(h2.distance - h.distance) < 0.5 && h.distance > 3 && h.distance < 14
      ray.set(new THREE.Vector3(sx + ox * (dF + 3), sy + 3, sz + oz * (dF + 3)), new THREE.Vector3(0, -1, 0)); ray.near = 0; ray.far = 8
      const g = ray.intersectObject(track, true).find(q => (q.object as THREE.Mesh).isMesh)
      if (g && Math.abs(g.point.y - sy) < 0.3) floorY = g.point.y
    }
    const ez = { x: -ox, z: -oz }
    if (open) {   // repère direct (comme le kit) : ex = (cos yaw, -sin yaw) avec ez = (sin yaw, cos yaw)
      const o = { x: sx + ox * dF, z: sz + oz * dF }, ex = { x: ez.z, z: -ez.x }
      const park = [6.39, -6.39].map(x => ({ x: o.x + ex.x * x + ez.x * -5.6, z: o.z + ex.z * x + ez.z * -5.6 }))
      out.push({ team, o, y: floorY, ex, ez, stop, stopY: sy, boxP: p, park, open: true })
    } else out.push({ team, o: { x: sx + ox * dF, z: sz + oz * dF }, y: floorY, ex: { x: -tx, z: -tz }, ez, stop, stopY: sy, boxP: p })
  }
  return out
}
