/** Animation du modèle W11 pilotée par la physique : roues (rotation, braquage, débattement), volant,
 *  bras du pilote (clip « steer » échantillonné), tête (forces G, regard vers la corde), DAS (volant tiré), volet DRS,
 *  disques incandescents (température de frein), matériaux (vernis carrosserie, carbone anisotrope). */
import { urlQ } from '../urlq.ts'
import { gtFinish, orientGT } from './gtFinish.ts'
import * as THREE from 'three'
import { measureRear, buildRearLights, makeRearLightMats, setRearLights, rainLightState } from './rearLightUnit.ts'
const IDENT = new THREE.Matrix4()
import type { Vehicle } from '../physics/vehicle.ts'
import { tyreDeflection } from '../physics/tyre.ts'
import { W11, type Compound } from '../physics/params.ts'
import { glossPaint, trackWetMaterial } from './livery.ts'
import { cloneTyreMaterials, setTyreCompoundColor, tyreCompoundColor } from './tyreColor.ts'
import { applyCarDirt, updateCarDirt } from './carDirt.ts'
import { treadPattern, installTyreWear, newWearUniforms, applyWearState, tyreDims, tyreSamplers, type TyreWearUniforms } from './tyreWearAi.ts'
import { bindRimExposure, wheelExposure } from './wheelExposure.ts'

const WN = ['FL', 'FR', 'RL', 'RR'] as const
import { DriverGrip, steeringArm, type Arm } from './driverGrip.ts'

export class CarRig {
  root: THREE.Object3D
  private tyreMaterials: THREE.MeshStandardMaterial[] = []
  private tyreCompound: Compound | null = null
  /** feu arrière FIA (LED rouge) : allumé sous la pluie, clignote en récupération d'énergie */
  rainLight: THREE.MeshStandardMaterial[] = []; private rlInit = false
  /** halos des 3 feux arrière (centrale + dérives), enfants de la voiture : suivent exactement sa pose */
  private rl = makeRearLightMats(); nightK = 0
  /** ultra #2/#8 : flancs Pirelli + jantes détaillées + flou angulaire */
  hubs: THREE.Object3D[] = []; spins: THREE.Object3D[] = []; base: THREE.Vector3[] = []
  sw: THREE.Object3D | null = null; swQ0 = new THREE.Quaternion(); swP0 = new THREE.Vector3()
  head: THREE.Object3D | null = null; noDriver = false
  drs: THREE.Object3D | null = null; drsDeg = 25 // volet DRS (tools/split-drs.mjs) ; 25° = E
  mixer: THREE.AnimationMixer | null = null; action: THREE.AnimationAction | null = null; clipDur = 0.3333
  glow: THREE.MeshStandardMaterial[][] = [[], [], [], []]
  blur: THREE.Mesh[][] = [[], [], [], []]; sharp: THREE.Mesh[][] = [[], [], [], []]
  eye = new THREE.Vector3(0, 0.93, -0.12) // œil pilote (repère modèle), ajusté au chargement
  tcam = new THREE.Vector3(0, 1.2, 0.15)
  private q = new THREE.Quaternion(); private e = new THREE.Euler()
  private headLook = 0; private hRoll = 0; private hPitch = 0
  /** tête au repos (repère de la voiture) : le clip « steer » faisait monter/descendre la tête avec les épaules ;
   *  avec le HANS la tête reste quasi fixe → position imposée, seules de petites rotations amorties sont ajoutées */
  private headRestP = new THREE.Vector3(); private headRestQ = new THREE.Quaternion(); private headOk = false
  private hv = new THREE.Vector3(); private hq2 = new THREE.Quaternion(); private hq3 = new THREE.Quaternion()
  /** dégâts visibles : aileron AV / AR séparés du maillage Car_wing au chargement */
  dmgFrontX: THREE.Object3D[] = []; dmgRearX: THREE.Object3D[] = []
  dmgFront: THREE.Object3D | null = null; dmgRear: THREE.Object3D | null = null
  private dmgFrontP = new THREE.Vector3(); private dmgRearP = new THREE.Vector3(); private wingLost = [false, false]
  onPartLost: ((which: 'front' | 'rear', worldPos: THREE.Vector3) => void) | null = null
  readonly grip: Arm[]=[]
  private hands=new DriverGrip()
  gripOn = typeof location === 'undefined' || urlQ().get('grip') !== '0'
  private fixGrip(){
    if(this.sw)for(const arm of this.grip)this.hands.solve(arm,this.sw)
  }
  /** usure visible : un matériau « Tyre » par roue (même programme, uniformes propres), maillage de référence pour l'espace objet */
  wearU: TyreWearUniforms[] = []; private tyreMesh: (THREE.Mesh | null)[] = []; private flatSeen = [0, 0, 0, 0]
  private wv = new THREE.Vector3(); private wm = new THREE.Matrix4()
  private splitTyresPerWheel() {
    const shared = new Set(this.tyreMaterials), mine: THREE.MeshStandardMaterial[] = []
    for (let i = 0; i < 4; i++) {
      const per = new Map<THREE.Material, THREE.MeshStandardMaterial>(); let ref: THREE.Mesh | null = null
      const side = Math.sign(this.hubs[i].position.x) || (i % 2 ? 1 : -1)
      const U = newWearUniforms(1, 1, i); U.uSide.value = side
      this.spins[i].traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material) || !shared.has(m.material as THREE.MeshStandardMaterial)) return
        let c = per.get(m.material); if (!c) { c = (m.material as THREE.MeshStandardMaterial).clone(); installTyreWear(c, U); per.set(m.material, c); mine.push(c) }
        m.material = c
        if (!ref) { ref = m; const d = tyreDims(m); U.uRad.value = d.rad; U.uHalfW.value = d.halfW } })
      bindRimExposure(this.spins[i],U.uSpin)
      this.wearU.push(U); this.tyreMesh.push(ref)
    }
    // pneus hors roues (rechanges éventuels) : gardent le matériau partagé
    for (const m of this.tyreMaterials) if (!mine.includes(m)) mine.push(m)
    this.tyreMaterials = mine
  }
  /** usure, écrasement sous la charge et plat à l'angle du blocage → uniformes (4 inversions de matrice par image) */
  private updateWear(car: Vehicle, dt: number) {
    for (let i = 0; i < 4; i++) {
      const U = this.wearU[i], m = this.tyreMesh[i], w = car.wheels[i]; if (!U || !m || !w) continue
      applyWearState(U, w.tyre, dt)
      // direction « vers le sol » dans l'espace objet du pneu (la roue tourne : l'empreinte reste en bas)
      this.wm.copy(m.matrixWorld).invert(); this.wv.set(0, -1, 0).transformDirection(this.wm); U.uDown.value.copy(this.wv)
      if (w.tyre.flatSpot > this.flatSeen[i] + 0.002) { this.flatSeen[i] = w.tyre.flatSpot; U.uFlatDir.value.set(this.wv.y, this.wv.z).normalize() }
      if (w.tyre.flatSpot < this.flatSeen[i]) this.flatSeen[i] = w.tyre.flatSpot // train neuf
      // écrasement : ≈ fz / raideur verticale (≈ 260 kN/m) rapporté au rayon ; amorti pour suivre les bosses sans scintiller
      const sq = w.contact ? tyreDeflection(w.fz,w.r,w.front,w.tyre,car.setup.compound) : 0
      U.uSquash.value += (sq - U.uSquash.value) * -Math.expm1(-Math.max(dt,0)*36)
      U.uSpin.value = Math.abs(w.omega * w.r)   // pneus v2 : flou de rotation du lettrage
    }
  }
  headMeshes: THREE.Object3D[] = []
  private gtGlazing: { material: THREE.Material; exterior: number }[] = []
  setCockpit(on: boolean) {
    for (const o of this.headMeshes) o.visible = !on
    // The cockpit ray traverses two windscreen skins (Object_8, Object_11).
    // Aim for ~85% combined transmission, retaining the exterior tint outside.
    for (const pane of this.gtGlazing) pane.material.opacity = on ? 1 - Math.sqrt(.85) : pane.exterior
  }
  constructor(gltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }, anisotropy: number, opt: { tcam?: number[]; eye?: number[]; noDriver?: boolean } = {}) {
    this.root = gltf.scene
    if (opt.noDriver) orientGT(this.root)
    this.tyreMaterials = cloneTyreMaterials([this.root]); if (!opt.noDriver) applyCarDirt(this.root) // usure visible : grain, cloques, gravillons (état de la physique)
    const byName = (n: string) => this.root.getObjectByName(n) ?? null
    WN.forEach((n, i) => {
      const hub = byName('W_' + n)!, spin = byName('W_' + n + '_spin')!
      this.hubs.push(hub); this.spins.push(spin); this.base.push(hub.position.clone())
      spin.traverse(o => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        const mat = m.material as THREE.MeshStandardMaterial
        if (/disc/i.test(mat.name)) { const c = mat.clone(); c.emissive = new THREE.Color(1, 0.32, 0.05); c.emissiveIntensity = 0; m.material = c; this.glow[i].push(c) }
        if (/BLUR/.test(mat.name) || /BLUR/.test(m.name)) { this.blur[i].push(m); m.visible = false }
        else if (/wheel_hub|RIM/i.test(m.name)) this.sharp[i].push(m)
      })
    })
    this.splitTyresPerWheel()
    this.sw = byName('STEERING_WHEEL'); if (this.sw) { this.swQ0.copy(this.sw.quaternion); this.swP0.copy(this.sw.position) }
    this.head = byName('head')
    this.drs = byName('DRS_pivot')
    this.noDriver = !!opt.noDriver // GT : casque et volant du modèle ; pas de pilote F1 greffé
    const clip = opt.noDriver ? undefined : gltf.animations.find(a => a.name === 'steer')
    if (clip) {
      this.mixer = new THREE.AnimationMixer(this.root)
      this.action = this.mixer.clipAction(clip); this.action.play(); this.action.paused = true; this.clipDur = clip.duration
      this.setSteer(0)
    }
    if(this.sw && !this.noDriver){
      this.root.updateMatrixWorld(true)
      for(const side of ['L','R'] as const){
        const arm=steeringArm(this.root,this.sw,side)
        if(arm)this.grip.push(arm)
      }
    }
    if (this.head) { this.root.updateMatrixWorld(true); this.head.getWorldPosition(this.headRestP); this.root.worldToLocal(this.headRestP)
      this.head.getWorldQuaternion(this.headRestQ); this.headRestQ.premultiply(this.root.getWorldQuaternion(new THREE.Quaternion()).invert()); this.headOk = true }
    this.splitWings(byName('Car_wing') as THREE.Mesh | null, byName('W_FL'), byName('W_RL'))
    this.splitExtras(byName('W_FL'), byName('W_RL'))
    // œil du pilote : derrière la visière (centre de la fente), mesuré sur le casque → caméra cockpit réaliste
    const vis = byName('Helmet_Visor_Helmet_Visor_0')
    if (vis) { this.root.updateMatrixWorld(true); const v = new THREE.Vector3(); vis.getWorldPosition(v); this.root.worldToLocal(v); this.eye.set(0, v.y - 0.005, v.z + 0.02) }
    // en cockpit on masque seulement la tête (casque, visière, yeux) : bras, gants et volant restent visibles
    // The exported head also carries the balaclava and restraint straps.
    // They enter the eye frustum under braking, even with the visor hidden.
    const facial=new Set<THREE.Object3D>()
    this.head?.traverse(o=>{if((o as THREE.Mesh).isMesh)facial.add(o)})
    this.root.traverse(o=>{
      if((o as THREE.Mesh).isMesh && (facial.has(o) || /Helmet|Visor|Head|Eyes|Balaclava|HANS|Comms_Kit/i.test(o.name)))
        this.headMeshes.push(o)
    })
    if (opt.eye) this.eye.fromArray(opt.eye)
    // vraie vue pilote (caméras « yeux du pilote » F1 depuis 2021) : l'œil est SOUS la barre supérieure du halo — on voit
    // son dessous en haut de l'image et le montant central au milieu, jamais le dessus. La pupille du modèle était 3,6 cm trop haute
    // par rapport à son halo (on regardait par-dessus) : on descend l'œil d'autant (mesuré : barre en haut du cadre, montant visible).
    this.eye.y -= this.noDriver ? .018 : .036
    if (opt.tcam) this.tcam.fromArray(opt.tcam)
    const tv = byName('tvcam'); if (tv && !opt.tcam) { const b = new THREE.Box3().setFromObject(tv); b.getCenter(this.tcam); this.tcam.y = b.max.y + 0.06 }
    // matériaux : vernis carrosserie, carbone anisotrope, ombres
    const seen = new Set<THREE.Material>()
    this.root.traverse(o => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true; m.receiveShadow = true
      // The GT export shares one material between roll cage padding and
      // the wing mirrors. Keep the outside mirror surfaces untouched.
      if (opt.noDriver && m.name === 'Object_125' && !Array.isArray(m.material) && m.material.name === 'mat_221') {
        m.material = m.material.clone()
        m.material.name = 'gt296_padding'
      }
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      for (const mt of mats) {
        if (seen.has(mt)) continue; seen.add(mt)
        const s = mt as THREE.MeshPhysicalMaterial
        // WebKit : le filtrage anisotrope des textures de la voiture (atlas WebP) produisait des points noirs (diagnostic 2026-11-09 :
        // disparaissent avec anisotropie 1, réapparaissent dès 2 sur la seule carte de couleur) → 1 sur Safari, réglable ?caran=N ; piste inchangée (16)
        { const P = urlQ(), ua = navigator.userAgent, wk = /AppleWebKit/.test(ua) && !/Chrome|Chromium|Firefox|Edg\//.test(ua)
          const an = P.has('caran') ? Number(P.get('caran')) : wk ? 1 : anisotropy
          // plan PBR 15 : les points noirs venaient des atlas WebP ; les textures KTX2 (ASTC sur iPhone) gardent l'anisotropie 4 sur Safari
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'] as const) { const t = s[k]; if (t) t.anisotropy = wk && !P.has('caran') && (t as THREE.CompressedTexture).isCompressedTexture ? Math.min(4, anisotropy) : an } }
        if (s.isMeshStandardMaterial) glossPaint(s)
        if (s.isMeshStandardMaterial && opt.noDriver) {
          gtFinish(s)
          if (s.name === 'gt296_glass' && s.transparent)
            this.gtGlazing.push({ material: s, exterior: s.opacity })
        }
        if (s.isMeshStandardMaterial && this.tyreMaterials.includes(s)) tyreSamplers(s)
        if (/carbon/i.test(s.name)) {
          // anisotropie du carbone (point 8) seulement avec de vraies tangentes (sans elles : lucioles blanches) — Haute/Ultra, hors WebKit
          const g = m.geometry, ua = navigator.userAgent, wk = /AppleWebKit/.test(ua) && !/Chrome|Chromium|Firefox|Edg\//.test(ua), rich = anisotropy >= 16 && !wk
          if (s.isMeshPhysicalMaterial && rich && g.index && g.getAttribute('uv') && g.getAttribute('normal')) { try { if (!g.getAttribute('tangent')) g.computeTangents(); s.anisotropy = 0.45; s.anisotropyRotation = 0 } catch { s.anisotropy = 0 } } else if (s.isMeshPhysicalMaterial) s.anisotropy = 0 }
        trackWetMaterial(s)
        if (/GLASS|Visor|Clear/i.test(s.name)) { m.castShadow = false }
      }
    })
    // v32 (perf globale) : les petites pièces (< 25 cm : visserie, ailettes, capteurs — 62 des 111 maillages du W11) ne projettent plus
    // d'ombre : invisibles dans une carte d'ombre à ~5 cm/texel, elles coûtaient ~60 appels de rendu par image. ?carsh=all pour comparer.
    if (urlQ().get('carsh') !== 'all') {
      this.root.updateMatrixWorld(true); const ws = new THREE.Vector3()
      this.root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || !m.castShadow) return
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere()
        m.getWorldScale(ws); if ((m.geometry.boundingSphere?.radius ?? 1) * Math.max(ws.x, ws.y, ws.z) < 0.25) m.castShadow = false })
    }
  }
  /** sépare l'aileron avant et l'aileron arrière du maillage commun (triangles devant l'essieu AV / derrière l'essieu AR) */
  private splitWings(wing: THREE.Mesh | null, fl: THREE.Object3D | null, rl: THREE.Object3D | null) {
    if (!wing || !fl || !rl || !wing.geometry.index) return
    this.root.updateMatrixWorld(true)
    const inv = new THREE.Matrix4().copy(wing.matrixWorld).invert()
    const F = fl.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv), R = rl.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv)
    const ax = F.clone().sub(R), L = ax.length(); ax.normalize()
    const g = wing.geometry, pos = g.getAttribute('position'), idx = g.index!.array, fr: number[] = [], rr: number[] = [], rest: number[] = []
    const c = new THREE.Vector3(), v = new THREE.Vector3()
    for (let t = 0; t < idx.length; t += 3) {
      c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, idx[t + k]))
      c.multiplyScalar(1 / 3); const d = c.sub(R).dot(ax) / L // 0 = essieu AR, 1 = essieu AV
      ;(d > 1.08 ? fr : d < -0.12 ? rr : rest).push(idx[t], idx[t + 1], idx[t + 2])
    }
    if (fr.length < 30 || rr.length < 30) return
    const mk = (ix: number[]) => { const ng = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) ng.setAttribute(k, a); ng.setIndex(ix); ng.computeBoundingSphere(); return ng }
    wing.geometry = mk(rest)
    const part = (ix: number[], name: string) => { const m = new THREE.Mesh(mk(ix), wing.material); m.name = name; m.castShadow = m.receiveShadow = true
      const piv = new THREE.Group(); piv.name = name + '_pivot'; wing.add(piv); piv.add(m); return piv }
    this.dmgFront = part(fr, 'dmg_front_wing'); this.dmgRear = part(rr, 'dmg_rear_wing')
  }
  /** autres maillages de la voiture (nez, volets, dérives, aileron AR…) : triangles devant l'essieu AV (ensemble nez + aileron, une seule pièce en F1)
   *  et, à l'arrière, au-dessus des roues derrière l'essieu (aileron AR + dérives) → copies masquables quand la pièce est arrachée */
  private splitExtras(fl: THREE.Object3D | null, rl: THREE.Object3D | null) {
    if (!fl || !rl) return
    this.root.updateMatrixWorld(true)
    const Fw = fl.getWorldPosition(new THREE.Vector3()), Rw = rl.getWorldPosition(new THREE.Vector3()), ax = Fw.clone().sub(Rw), L = ax.length(); ax.normalize()
    const meshes: THREE.Mesh[] = []
    this.root.traverse(o => { const m = o as THREE.Mesh
      if (!m.isMesh || !m.geometry.index || /^dmg_|Car_wing|W_|Wheel|Tyre|Tire|Rim|Brake|Disc|Caliper|Helmet|Visor|Head|Eyes|HANS|hand|finger|Driver|body_driver|steer/i.test(m.name)) return
      let p: THREE.Object3D | null = m.parent; while (p) { if (this.hubs.includes(p)) return; p = p.parent }
      meshes.push(m) })
    const c = new THREE.Vector3(), v = new THREE.Vector3()
    for (const m of meshes) {
      const g = m.geometry, pos = g.getAttribute('position'), idx = g.index!.array, fr: number[] = [], rr: number[] = [], rest: number[] = []
      for (let t = 0; t < idx.length; t += 3) {
        c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, idx[t + k]))
        c.multiplyScalar(1 / 3).applyMatrix4(m.matrixWorld); const d = c.clone().sub(Rw).dot(ax) / L
        ;(d > 1.12 ? fr : d < -0.14 && c.y > Rw.y + 0.33 ? rr : rest).push(idx[t], idx[t + 1], idx[t + 2])
      }
      if (fr.length < 9 && rr.length < 9) continue
      const mk = (ix: number[]) => { const ng = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) ng.setAttribute(k, a); ng.setIndex(ix); ng.computeBoundingSphere(); return ng }
      const add = (ix: number[], arr: THREE.Object3D[]) => { if (ix.length < 9) { rest.push(...ix); return } const n = new THREE.Mesh(mk(ix), m.material); n.name = 'dmg_x_' + m.name; n.castShadow = m.castShadow; n.receiveShadow = m.receiveShadow; m.add(n); arr.push(n) }
      add(fr, this.dmgFrontX); add(rr, this.dmgRearX)
      m.geometry = mk(rest)
    }
  }
  /** Livrée pilote (casque, combinaison, gants) : textures KTX2 du pilote choisi à la place de celles de Hamilton.
   *  Mémoire : les textures d'origine sont libérées du GPU (gardées en RAM pour revenir à Hamilton), celles du pilote
   *  précédent sont détruites → un seul pilote en mémoire GPU, mêmes tailles que l'original (pas de hausse en course). */
  /** reprise de l'état pilote (textures casque/combinaison) quand le pilote est greffé dans une autre voiture */
  // The driver is reparented while KTX2 may still be decoding. Keep the
  // request generation with the shared materials across a car swap.
  adoptDriver(o: CarRig) { this.driver = o.driver; this.drvOrig = o.drvOrig }
  private driver = {id:'',seq:0,textures:[] as THREE.Texture[]}
  private drvOrig = new Map<THREE.MeshStandardMaterial, THREE.Texture>()
  get driverId(){return this.driver.id}
  async setDriver(id: string, load: (url: string) => Promise<THREE.Texture>, hasSuit = true) {
    if (this.noDriver) return // le casque GT reste celui du modèle
    const state=this.driver,seq=++state.seq
    if (id === state.id) return // also cancel pending changes back to the active driver
    const mats: { m: THREE.MeshStandardMaterial; k: 'helmet' | 'suit' | 'gloves' }[] = []
    const seen = new Set<THREE.Material>()
    this.root.traverse(o => { const me = o as THREE.Mesh; if (!me.isMesh) return
      for (const m of (Array.isArray(me.material) ? me.material : [me.material]) as THREE.MeshStandardMaterial[]) { if (seen.has(m) || !m.map) continue; seen.add(m)
        const k = /^Helmet_Base|^Helmet_Visor_Strip/.test(m.name) ? 'helmet' : m.name === 'Driver_Suit' ? 'suit' : m.name === 'Driver_Gloves' ? 'gloves' : null
        if (k) { if (!this.drvOrig.has(m)) this.drvOrig.set(m, m.map); mats.push({ m, k }) } } })
    const want: Record<string, Promise<THREE.Texture> | null> = { helmet: null, suit: null, gloves: null }
    const base = `./drivers/${id}/`
    want.helmet = load(`./cars/helmets82/${id}.ktx2`).catch(e=>{
      if(id==='ham')throw e
      return load(base+'helmet.ktx2')
    })
    if(id!=='ham' && hasSuit){want.suit=load(base+'suit.ktx2'); want.gloves=load(base+'gloves.ktx2')}
    const got: Record<string, THREE.Texture | null> = {}
    await Promise.all(Object.keys(want).map(async k=>{got[k]=await want[k]?.catch(()=>null)??null}))
    if (seq !== state.seq || state!==this.driver) { for (const t of Object.values(got)) t?.dispose(); return }
    const old=state.textures
    state.textures=[]
    for (const { m, k } of mats) {
      const o = this.drvOrig.get(m)!, t = got[k]
      if(k==='helmet'){
        m.metalness=.035
        m.roughness=.34
        const p=m as THREE.MeshPhysicalMaterial
        if(p.isMeshPhysicalMaterial){p.clearcoat=.86;p.clearcoatRoughness=.145}
      }
      if (t) {
        t.colorSpace=o.colorSpace; t.flipY=o.flipY; t.channel=o.channel; t.anisotropy=o.anisotropy
        t.wrapS=o.wrapS; t.wrapT=k==='helmet'?THREE.RepeatWrapping:o.wrapT
        t.needsUpdate=true; m.map=t
        if(!state.textures.includes(t))state.textures.push(t)
      }
      else m.map = o
      m.needsUpdate = true
    }
    for (const [m, o] of this.drvOrig) if (m.map !== o) o.dispose() // original hors GPU (rechargé si on revient à Hamilton)
    for (const t of old) if (!state.textures.includes(t)) t.dispose()
    state.id = got.helmet ? id : ''
  }
  private setSteer(theta: number) { // theta en degrés, + = droite, borné ±90 (plage du clip)
    if (!this.mixer || !this.action) return
    const t = (Math.max(-90, Math.min(90, theta)) / 90 + 1) / 2 * this.clipDur
    this.action.time = Math.min(this.clipDur - 1e-4, Math.max(0, t)); this.mixer.update(0)
  }
  /** dégâts visibles : aileron AV qui s'affaisse puis se détache, aileron AR arraché, roue au carrossage faussé.
   *  Rien ne se répare tant que la physique ne remet pas les dégâts à zéro (arrêt aux stands / nouvelle session). */
  applyDamage(D: { frontWing: number; rearWing: number; suspension: number[]; wheelOff?: boolean[] }) {
    this.root.userData.noWing91=D.rearWing>.65
    if (D.wheelOff) for (let i = 0; i < 4; i++) this.hubs[i].visible = !D.wheelOff[i]
    const f = this.dmgFront, r = this.dmgRear
    if (f) { const lost = D.frontWing > 0.7; f.visible = !lost; f.rotation.set(Math.min(0.5, D.frontWing) * 0.35, D.frontWing * 0.12, D.frontWing * 0.08); f.position.y = -D.frontWing * 0.04
      if (lost && !this.wingLost[0]) { this.wingLost[0] = true; this.onPartLost?.('front', f.getWorldPosition(this.dmgFrontP)) } if (!lost) this.wingLost[0] = false }
    if (r) { const lost = D.rearWing > 0.65; r.visible = !lost; r.rotation.set(-D.rearWing * 0.3, 0, D.rearWing * 0.15)
      if (lost && !this.wingLost[1]) { this.wingLost[1] = true; this.onPartLost?.('rear', r.getWorldPosition(this.dmgRearP)) } if (!lost) this.wingLost[1] = false }
    { const lf = D.frontWing > 0.7, lr = D.rearWing > 0.65; for (const o of this.dmgFrontX) o.visible = !lf; for (const o of this.dmgRearX) o.visible = !lr }
    for (let i = 0; i < 4; i++) { const s = D.suspension[i] ?? 0; if (s > 0.05) this.hubs[i].rotation.z = (i % 2 ? -1 : 1) * s * 0.18 }
  }
  showCompound(compound: Compound) {
    if (this.tyreCompound === compound) return
    this.tyreCompound = compound
    setTyreCompoundColor(this.tyreMaterials, compound)
    for (const U of this.wearU) {
      U.uPaintC.value.set(tyreCompoundColor(compound))
      U.uPattern.value = treadPattern(compound)
    }
  }
  /** wheels : états interpolés (compression, angle, braquage). */
  update(car: Vehicle, wheels: { c: number; angle: number; steer: number }[], dt: number) {
    this.root.updateWorldMatrix(true, false); updateCarDirt(car, dt, this.root.matrixWorld.elements[13])
    this.showCompound(car.setup.compound)
    const fw = car.wheels
    this.updateWear(car, dt)
    for (let i = 0; i < 4; i++) {
      const w = wheels[i], hub = this.hubs[i], b = this.base[i]
      const drop = W11.isGT ? 0 : (i < 2 ? car.setup.rideF : car.setup.rideR) * .001
      hub.position.set(b.x, b.y + w.c - drop, b.z)
      const tilt = W11.isGT ? 0 : ((i < 2 ? car.setup.camberF+3.4 : car.setup.camberR+2) * Math.PI / 180)
      hub.rotation.set(0, -w.steer, i%2 ? -tilt : tilt)
      this.spins[i].rotation.x = -w.angle
      // flou de jante à haute vitesse (modèle d'origine : jantes « BLUR »)
      // Hysteresis in exposed angle keeps the GLB's two rim meshes
      // from alternating under braking and on variable-refresh displays.
      const speed = Math.abs(fw[i].omega) * fw[i].r
      const fast = speed > 11.1111 && Math.abs(fw[i].omega)*wheelExposure.value >
        (this.blur[i][0]?.visible ? .55 : .74)
      for (const m of this.blur[i]) m.visible = fast
      for (const m of this.sharp[i]) m.visible = !fast || !this.blur[i].length
      const T = fw[i].brakeT, g = Math.max(0, Math.min(1, (T - 480) / 520))
      for (const mt of this.glow[i]) mt.emissiveIntensity = g * g * 6
    }
    // volant : angle des roues avant (hors pincement) rapporté à la butée → ±90°
    const steerFrac = ((wheels[0].steer - W11.toeF * (1 - car.dasPos)) + (wheels[1].steer + W11.toeF * (1 - car.dasPos))) / 2 / W11.steerLock
    const theta = Math.max(-1, Math.min(1, steerFrac)) * (this.noDriver ? 200 : 90)
    if (this.sw) {
      this.q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -theta * Math.PI / 180)
      this.sw.quaternion.copy(this.swQ0).multiply(this.q)
      this.sw.position.copy(this.swP0); this.sw.position.z += car.dasPos * 0.035 // DAS : volant tiré vers le pilote
    }
    this.setSteer(theta)
    if (this.gripOn) this.fixGrip()
    // DRS : le volet pivote autour de son bord de fuite (car.drsPos lissé ~0,1 s dans la physique)
    if (this.drs) this.drs.rotation.x = car.drsPos * this.drsDeg * Math.PI / 180
    // tête : regard vers la corde + inclinaison sous G latéral / longitudinal (après le clip)
    // tête (HANS) : position FIXE dans la coque ; regard ≤ 9° vers la corde, inclinaison ≤ 4° vers l'intérieur du virage
    // sous G latéral, ≤ 4° vers l'avant au freinage ; filtrage amorti (~0,25 s), aucun mouvement vertical
    if (this.head && this.headOk) {
      const k = Math.min(1, dt * 4)
      this.headLook += (-theta / 90 * 0.16 - this.headLook) * k
      this.hRoll += (Math.max(-0.07, Math.min(0.07, -car.gLat * 0.014)) - this.hRoll) * k
      this.hPitch += (Math.max(-0.07, Math.min(0.02, car.gLong * 0.014)) - this.hPitch) * k
      this.e.set(this.hPitch, this.headLook, this.hRoll, 'YXZ'); this.q.setFromEuler(this.e)
      const hp = this.head.parent!; hp.updateWorldMatrix(true, false)
      this.hv.copy(this.headRestP); this.root.localToWorld(this.hv); hp.worldToLocal(this.hv); this.head.position.copy(this.hv)
      this.root.getWorldQuaternion(this.hq2).multiply(this.headRestQ).multiply(this.q) // rotation voulue (monde)
      hp.getWorldQuaternion(this.hq3).invert(); this.head.quaternion.copy(this.hq3.multiply(this.hq2))
    }
    this.applyDamage(car.damage)
    if (!this.rlInit) { this.rlInit = true
      // feux arrière modélisés, la même unité que sur les IA (rearLightUnit.ts) ; l'ancien maillage « 2020_light » est masqué
      this.root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && ([m.material].flat() as THREE.Material[]).some(x => x?.name === '2020_light')) m.visible = false })
      this.root.userData.rear91=measureRear(this.root)
      this.root.add(buildRearLights(this.root.userData.rear91, this.rl)) }
    { const wet = (car.env?.rainRate ?? 0) > 0.4 || (car.env?.wetness ?? 0) > 0.15
      const harvest = car.speed > 15 && (car.brakeApplied > 0.02 || car.throttleApplied < 0.02)
      this.root.userData.rain75 = rainLightState(wet, harvest, !!(car as unknown as { pitLimiter?: boolean }).pitLimiter, performance.now() / 1000)
      setRearLights(this.rl,this.root.userData.rain75,this.nightK) }
  }
}
