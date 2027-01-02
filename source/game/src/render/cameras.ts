/** Caméras : cockpit (œil du pilote, secousses), T-cam (au-dessus de la boîte à air), poursuite proche / lointaine,
 *  caméras TV en bord de piste (zoom), libre (orbite tactile). Toutes lissées, sans allocation par image. */
import * as THREE from 'three'
import type { TrackSurface } from '../track/surface.ts'

export type CamMode = 'cockpit' | 'tcam' | 'nose' | 'wheel' | 'rear' | 'close' | 'chase' | 'tv' | 'free' | 'garage' | 'cine' | 'helmet' | 'heli' | 'trackside'
/** caméras du replay (hub d'après-course) */
export const REPLAY_CAMS: CamMode[] = ['tv', 'trackside', 'heli', 'helmet', 'chase', 'tcam']
export const CAM_ORDER: CamMode[] = ['chase', 'close', 'tcam', 'cockpit', 'nose', 'wheel', 'rear', 'tv', 'free']
export const CAM_LABEL: Record<CamMode, string> = { cockpit: 'Cockpit', tcam: 'T-cam', nose: 'Aileron avant', wheel: 'Roue avant', rear: 'Arrière bas', close: 'Poursuite proche', chase: 'Poursuite', tv: 'TV', free: 'Libre', garage: 'Garage', cine: 'Cinéma', helmet: 'Caméra casque', heli: 'Hélicoptère', trackside: 'Bord de piste' }
/** caméras embarquées fixées à la caisse (repère modèle de la W11 : avant = −Z, roues avant à z = −1,82, nez à −3,03, aileron arrière à +2,3) :
 *  point de montage, cible du regard (sinon lacet/tangage), champ de vue de base et gain avec la vitesse, secousses aérodynamiques */
const MOUNT: Partial<Record<CamMode, { p: [number, number, number]; look?: [number, number, number]; yaw: number; pitch: number; fov: number; gain: number; buf: number }>> = {
  nose: { p: [0, 0.4, -2.72], yaw: 0, pitch: -0.11, fov: 82, gain: 12, buf: 0.0046 },                                       // au-dessus du nez, derrière le bord d'attaque : voit l'aileron avant, les pneus et la route
  rear: { p: [0, 0.4, 2.55], yaw: Math.PI, pitch: 0.06, fov: 84, gain: 8, buf: 0.0042 },                                   // sous l'aileron arrière, regarde vers l'arrière
  wheel: { p: [-1.34, 0.55, -2.35], look: [-0.8, 0.34, -1.82], yaw: 0, pitch: 0, fov: 70, gain: 4, buf: 0.0038 },          // devant la roue avant gauche, la regarde tourner
}
/** force de la sensation de vitesse (flou radial périphérique) par caméra : plus forte au ras du sol / sur la caisse */
const SPEED_FX: Partial<Record<CamMode, number>> = { cockpit: 0.8, tcam: 1, nose: 1, wheel: 0.55, rear: 0.7, close: 0.45, chase: 0.4 }   // ultra #2 : flou radial des bords plus présent en poursuite (au-delà de ~250 km/h)

export class CameraRig {
  cam: THREE.PerspectiveCamera; mode: CamMode = 'chase'
  orbitYaw = 0.6; orbitPitch = 0.25; orbitDist = 7
  shake = 0
  /** caméra à l'intérieur du garage du joueur (monde), posée par pitYard */
  gPos = new THREE.Vector3()
  private pos = new THREE.Vector3(); private look = new THREE.Vector3(); private first = true
  private tmp = new THREE.Vector3(); private tmp2 = new THREE.Vector3(); private m = new THREE.Matrix4()
  private tvPoints: THREE.Vector3[] = []; private tvIdx = -1
  /** caméras bord de piste : au ras du dégagement (1 m de haut, 1,2 m au-delà du bord), en deçà des murs */
  private sidePoints: THREE.Vector3[] = []
  private yawS = 0
  private lastChassis = new THREE.Vector3()
  private hp = [0, 0]; private hv = [0, 0]
  cockpitFov = 52
  cockpitPitch = .02
  dbgPose: { p: THREE.Vector3; l: THREE.Vector3; fov: number } | null = null
  /** intensité de l'effet de vitesse T-cam (réglage « Effet de vitesse T-cam », 0 = coupé) : micro-vibrations selon vitesse et revêtement,
   *  à-coups aux vibreurs, champ +3° à haute vitesse, flou radial des bords au-delà de ~250 km/h, retard de caméra sous les G */
  tcamFx = 0.6
  private tg = [0, 0]; private tgv = [0, 0]
  /** regarder derrière : maintenu ou verrouillé par le bouton, avec un fondu doux */
  lookBack = false; private lb = 0
  /** part lissée de la vue arrière (0 = vers l'avant, 1 = vers l'arrière) */
  get rear() { return this.lb }
  /** plan en cours de l'intro TV (0 hélico, 1 travelling bas sur la grille, 2 descente derrière la voiture) ; −1 hors intro */
  get cineShot() { const C = this.cine; return C && C.shot === 'tv' ? Math.min(2, Math.floor(C.t / (C.dur / 3))) : -1 }
  private hy = 0
  private tvSeg = -1
  private heliP = new THREE.Vector3()
  /** 0..1 : intensité de la sensation de vitesse (lue par le post-traitement) */
  speedFx = 0
  private flow = 0
  /** cinématique en cours : 'intro' = survol de la grille qui descend derrière la voiture, 'finish' = orbite lente à l'arrivée (damier) */
  private cine: { shot: 'intro' | 'finish' | 'tv'; t: number; dur: number; back: CamMode } | null = null
  /** mode à restaurer, posé quand une cinématique se termine d'elle-même (lu et remis à null par main.ts) */
  cineEnded: CamMode | null = null
  startCine(shot: 'intro' | 'finish' | 'tv', dur: number, back: CamMode) { this.setMode('cine'); this.cine = { shot, t: 0, dur, back } }
  constructor(aspect: number, far: number, track: TrackSurface) {
    this.cam = new THREE.PerspectiveCamera(60, aspect, 0.08, far)
    // caméras TV : tous les ~260 m, côté extérieur alterné, 3–6 m de haut, au-delà du mur
    for (let s = 40; s < track.length; s += 260) {
      const i = Math.floor(s / track.ds) % track.N, side = (Math.floor(s / 260) % 2) ? 1 : -1
      const off = side > 0 ? track.WR[i] + 4 : -(track.WL[i] + 4)
      const tx = track.tx[i], tz = track.tz[i]
      this.tvPoints.push(new THREE.Vector3(track.cx[i] - tz * off, track.cy[i] + 4.5, track.cz[i] + tx * off))
    }
    for (let s = 70; s < track.length; s += 150) {
      const i = Math.floor(s / track.ds) % track.N, side = (Math.floor(s / 150) % 2) ? 1 : -1
      const off = side > 0 ? track.WR[i] + 1.2 : -(track.WL[i] + 1.2)
      this.sidePoints.push(new THREE.Vector3(track.cx[i] - track.tz[i] * off, track.cy[i] + 1.0, track.cz[i] + track.tx[i] * off))
    }
  }
  setMode(m: CamMode) { this.mode = m; this.first = true; this.tvIdx = -1; this.cine = null; this.lookBack = false; this.lb = 0 }
  /** car : objet de la voiture (pose interpolée), eye/tcam : points en repère modèle, speed m/s, dt réel. */
  update(car: THREE.Object3D, eye: THREE.Vector3, tcam: THREE.Vector3, speed: number, dt: number, gLat: number, gLong: number) {
    const c = this.cam, q = car.quaternion
    const fwd = this.tmp.set(0, 0, -1).applyQuaternion(q)
    const k = this.first ? 1 : 1 - Math.exp(-dt * 9)
    this.lb += ((this.lookBack ? 1 : 0) - this.lb) * (this.first ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 12))
    if (this.lb < 0.002) this.lb = 0; else if (this.lb > 0.998) this.lb = 1
    const e = this.lb * this.lb * (3 - 2 * this.lb)
    let fov = 60
    // Smooth optical flow independently of refresh rate. Keep the centre sharp.
    const onboard = this.mode === 'tcam'
    const flow = onboard ? THREE.MathUtils.smoothstep(speed, 23, 91) : 0
    this.flow += (flow-this.flow) * (this.first ? 1 : 1-Math.exp(-dt*(flow<this.flow ? 8 : 4)))
    const sfx = onboard ? this.flow * 1.08 * this.tcamFx * (1-e) : THREE.MathUtils.clamp((speed - 25) / 62, 0, 1) * (SPEED_FX[this.mode] ?? 0)
    this.speedFx += (sfx - this.speedFx) * (this.first ? 1 : 1-Math.exp(-dt*5))
    const t = performance.now() * 0.001
    switch (this.mode) {
      case 'cockpit': case 'tcam': {
        const ck = this.mode === 'cockpit'
        // tête du pilote = masse-ressort amortie (cou + HANS) : se décale sous les G avec un léger retard, sans à-coups
        if (ck) {
          const kH = 90, cH = 2 * Math.sqrt(kH) * 0.75, h = Math.min(dt, 0.05)
          const tx = THREE.MathUtils.clamp(-gLat * 0.006, -0.03, 0.03), tz = THREE.MathUtils.clamp(gLong * 0.0035, -0.025, 0.025)
          this.hv[0] += ((tx - this.hp[0]) * kH - this.hv[0] * cH) * h; this.hp[0] += this.hv[0] * h
          this.hv[1] += ((tz - this.hp[1]) * kH - this.hv[1] * cH) * h; this.hp[1] += this.hv[1] * h
          if (this.first) { this.hp[0] = tx; this.hp[1] = tz; this.hv[0] = this.hv[1] = 0 }
        }
        this.tmp2.copy(ck ? eye : tcam); if (ck) { this.tmp2.x += this.hp[0]; this.tmp2.z += this.hp[1] }
        // Dégager le bord du carénage au bas de la vue embarquée.
        if (!ck) {
          // Keep the lens above the airbox. Use the same TV framing relative
          // to the axle on all single seaters despite different camera pods.
          this.tmp2.z = THREE.MathUtils.clamp(tcam.z+.045,.135,.245)
          this.tmp2.y += .105
        }
        if (e > 0) this.tmp2.lerp(tcam, e)
        this.pos.copy(this.tmp2).applyMatrix4(car.matrixWorld)
        // vibrations : moteur (haute fréquence, très faible), revêtement (vitesse), vibreurs/herbe/chocs (this.shake)
        const sp = Math.min(1, speed / 90), buf = sp * sp * (ck ? 0.0007 : 0) // conserve le léger buffeting du cockpit, sans le nouvel effet T-cam
        const a = this.shake * (ck ? 0.006 : 0.009) + sp * 0.0006, eng = 0.00025
        // T-cam « onboard TV » : caméra rigide sur la boîte à air → vibrations fines haute fréquence (pas de roulis de tête),
        // à-coups secs aux vibreurs, léger retard sous les G (ressort amorti : avancée/plongée au freinage, recul/cabré à l'accélération)
        const fx = ck ? 0 : this.tcamFx
        if (fx > 0) {
          const h = Math.min(dt, 0.05), kG = 60, cG = 2 * Math.sqrt(kG) * 0.8
          const tz = THREE.MathUtils.clamp(gLong * 0.004, -0.03, 0.03), tp = THREE.MathUtils.clamp(gLong * 0.0022, -0.012, 0.012)
          this.tgv[0] += ((tz - this.tg[0]) * kG - this.tgv[0] * cG) * h; this.tg[0] += this.tgv[0] * h
          this.tgv[1] += ((tp - this.tg[1]) * kG - this.tgv[1] * cG) * h; this.tg[1] += this.tgv[1] * h
          if (this.first) { this.tg[0] = tz; this.tg[1] = tp; this.tgv[0] = this.tgv[1] = 0 }
          const v2 = sp * sp, hf = (0.00055 * v2 + this.shake * 0.006) * fx, jolt = this.shake * this.shake * 0.012 * fx
          this.tmp2.z += this.tg[0] * fx
          this.tmp2.y += (Math.sin(t * 89) + 0.6 * Math.sin(t * 157 + 1.3) + 0.35 * Math.sin(t * 263 + 0.4)) * hf + Math.sin(t * 23 + 0.7) * jolt
          this.tmp2.x += (Math.sin(t * 71 + 2.1) + 0.5 * Math.sin(t * 199)) * hf * 0.6
          this.pos.copy(this.tmp2).applyMatrix4(car.matrixWorld)
        }

        this.pos.x += Math.sin(t * 61) * a + Math.sin(t * 173) * eng + (Math.sin(t * 83 + 3) + 0.5 * Math.sin(t * 137 + 1)) * buf
        this.pos.y += Math.sin(t * 47 + 1) * a + Math.sin(t * 211 + 2) * eng + (Math.sin(t * 97 + 2) + 0.5 * Math.sin(t * 151)) * buf
        c.position.copy(this.pos)
        c.quaternion.copy(q)
        // regard conducteur : ~1,1° sous l'horizon, afin de le garder au niveau des yeux tout en laissant le cockpit bas visible
        if (ck) { c.rotateY(THREE.MathUtils.clamp(gLat * 0.008, -0.05, 0.05)); c.rotateZ(THREE.MathUtils.clamp(-gLat * 0.01, -0.05, 0.05)); c.rotateX(THREE.MathUtils.clamp(gLong * 0.004, -0.03, 0.03) - this.cockpitPitch) }
        else c.rotateX(-.164 + this.tg[1]*fx)
        if (e > 0) c.rotateY(Math.PI * e)
        // Keep the halo and both front wheels in frame with a modest speed ramp.
        fov = ck ? this.cockpitFov + 3.85 * sp ** 1.4 : 56 + 4.5 * fx * this.flow * (1-e)
        break
      }
      case 'cine': {
        const C = this.cine; if (!C) { this.setMode('chase'); break }
        C.t += dt; const u = Math.min(1, C.t / C.dur), e = u * u * u * (u * (u * 6 - 15) + 10) // lissage « smootherstep »
        const yaw = Math.atan2(-fwd.x, -fwd.z), P = car.position
        if (C.shot === 'tv') {
          // intro TV en 3 plans (coupes franches, comme une réalisation) : hélicoptère large autour du circuit, travelling bas le
          // long de la grille, puis la descente derrière la voiture (plan « intro » d'origine)
          const seg = C.dur / 3, k = Math.min(2, Math.floor(C.t / seg)), v = (C.t - k * seg) / seg, w = v * v * (3 - 2 * v)
          if (k !== this.tvSeg) { this.tvSeg = k; this.first = true }
          if (k === 0) { const az = yaw + 0.9 + w * 0.9; this.tmp2.set(P.x + Math.sin(az) * 140, P.y + 75 - w * 15, P.z + Math.cos(az) * 140); this.look.set(P.x, P.y, P.z); fov = 34 - w * 8 }
          else if (k === 1) { const sx = -fwd.z, sz = fwd.x, a = THREE.MathUtils.lerp(-40, 4, w); this.tmp2.set(P.x + fwd.x * a + sx * 3.2, P.y + 0.45, P.z + fwd.z * a + sz * 3.2); this.look.set(P.x + fwd.x * (a + 6), P.y + 0.5, P.z + fwd.z * (a + 6)); fov = 38 }
          else { const az = yaw + THREE.MathUtils.lerp(2.6, 0, w), R = THREE.MathUtils.lerp(34, 7.8, w), H = THREE.MathUtils.lerp(26, 2.1, w); this.tmp2.set(P.x + Math.sin(az) * R, P.y + H, P.z + Math.cos(az) * R); this.look.set(P.x - Math.sin(yaw) * 6 * w, P.y + 0.7, P.z - Math.cos(yaw) * 6 * w); fov = THREE.MathUtils.lerp(44, 58, w) }
          this.pos.copy(this.tmp2); c.position.copy(this.pos); c.lookAt(this.look)
          if (C.t >= C.dur) { this.tvSeg = -1; this.cineEnded = C.back; this.setMode(C.back) }
          break
        }
        if (C.shot === 'intro') {
          // du ciel vers la voiture : on tourne de ~150° autour de la grille en descendant, puis on se cale en poursuite
          const az = yaw + THREE.MathUtils.lerp(2.6, 0, e), R = THREE.MathUtils.lerp(34, 7.8, e), H = THREE.MathUtils.lerp(26, 2.1, e)
          this.tmp2.set(P.x + Math.sin(az) * R, P.y + H, P.z + Math.cos(az) * R)
          this.look.set(P.x - Math.sin(yaw) * 6 * e, P.y + 0.7, P.z - Math.cos(yaw) * 6 * e)
          fov = THREE.MathUtils.lerp(44, 58, e)
        } else {
          // arrivée : orbite lente et large autour de la voiture, longue focale
          const az = yaw + THREE.MathUtils.lerp(0.5, 2.5, u), R = THREE.MathUtils.lerp(8, 15, u), H = THREE.MathUtils.lerp(1.5, 3.4, e)
          this.tmp2.set(P.x + Math.sin(az) * R, P.y + H, P.z + Math.cos(az) * R)
          this.look.set(P.x, P.y + 0.6, P.z)
          fov = THREE.MathUtils.lerp(40, 48, u)
        }
        this.pos.lerp(this.tmp2, this.first ? 1 : 1 - Math.exp(-dt * 10)); if (this.first) this.pos.copy(this.tmp2)
        c.position.copy(this.pos); c.lookAt(this.look)
        if (C.t >= C.dur) { this.cineEnded = C.back; this.setMode(C.back) }
        break
      }
      case 'nose': case 'rear': case 'wheel': {
        const M = MOUNT[this.mode]!, sp = Math.min(1, speed / 90), buf = sp * sp * M.buf
        this.pos.set(M.p[0], M.p[1], M.p[2]).applyMatrix4(car.matrixWorld)
        const a = this.shake * 0.009 + sp * 0.0006
        this.pos.x += Math.sin(t * 61) * a + (Math.sin(t * 83 + 3) + 0.5 * Math.sin(t * 137 + 1)) * buf
        this.pos.y += Math.sin(t * 47 + 1) * a + (Math.sin(t * 97 + 2) + 0.5 * Math.sin(t * 151)) * buf
        c.position.copy(this.pos)
        if (M.look) { c.up.set(0, 1, 0).applyQuaternion(q); c.lookAt(this.tmp2.set(M.look[0], M.look[1], M.look[2]).applyMatrix4(car.matrixWorld)) }
        else { c.quaternion.copy(q); c.rotateY(M.yaw); c.rotateX(M.pitch); c.rotateZ(Math.sin(t * 29) * sp * sp * 0.0018) }
        fov = M.fov + M.gain * sp ** 1.3 // sensation de vitesse : le champ s'élargit avec la vitesse
        break
      }
      case 'close': case 'chase': {
        const spk = THREE.MathUtils.clamp(speed/90,0,1)
        const close = this.mode === 'close'
        const dist = close ? 4.8 + spk * .22 : 5.84 + spk * .38, h = close ? 1.07 : 1.46
        // cap lissé (la caméra suit le vecteur vitesse/cap sans copier chaque oscillation)
        const yaw = Math.atan2(-fwd.x, -fwd.z)
        let dy = yaw - this.yawS; dy = Math.atan2(Math.sin(dy), Math.cos(dy))
        this.yawS += this.first ? dy : dy * (1 - Math.exp(-dt * 7))
        const yawBack = this.yawS + Math.PI * e
        const bx = Math.sin(yawBack) * dist, bz = Math.cos(yawBack) * dist
        this.tmp2.set(car.position.x + bx, car.position.y + h, car.position.z + bz)
        // Dampen the boom relative to the chassis. Filtering world positions
        // added nearly six metres of lag at 320 km/h and hid the car in motion.
        if (this.first || this.lastChassis.distanceToSquared(car.position)>400) this.pos.copy(this.tmp2)
        else this.pos.sub(this.lastChassis).add(car.position).lerp(this.tmp2,1-Math.exp(-dt*14))
        this.lastChassis.copy(car.position)
        c.position.copy(this.pos)
        this.look.set(car.position.x - Math.sin(yawBack) * 6, car.position.y + .49, car.position.z - Math.cos(yawBack) * 6)
        // vibration subtile : croît avec la vitesse² + à-coups (vibreurs / chocs via this.shake), amplitude ≤ 1,5 cm
        const sa = 0.0035 * spk * spk + this.shake * 0.012
        c.position.x += Math.sin(t * 47) * sa; c.position.y += Math.sin(t * 61 + 0.7) * sa * 0.8
        c.lookAt(this.look)
        fov = (close?56:50) + 8 * spk ** 1.5
        break
      }
      case 'tv': {
        let best = 0, bd = Infinity
        for (let i = 0; i < this.tvPoints.length; i++) { const d = this.tvPoints[i].distanceToSquared(car.position); if (d < bd) { bd = d; best = i } }
        if (best !== this.tvIdx) { this.tvIdx = best; this.first = true }
        c.position.copy(this.tvPoints[best])
        this.look.lerp(car.position, this.first ? 1 : k)
        c.lookAt(this.look)
        fov = THREE.MathUtils.clamp(2 * Math.atan(9 / Math.max(1, Math.sqrt(bd))) * 57.3, 6, 55)
        break
      }
      case 'helmet': {
        // caméra casque : œil du pilote + mouvements de tête (regard qui anticipe le virage, ballottement sous les G, vibrations)
        this.tmp2.copy(eye); this.tmp2.y += 0.05
        this.pos.copy(this.tmp2).applyMatrix4(car.matrixWorld)
        const sp = Math.min(1, speed / 90), a = 0.0012 + this.shake * 0.007 + sp * 0.0009
        this.pos.x += Math.sin(t * 53) * a; this.pos.y += Math.sin(t * 41 + 1) * a
        this.hy += (THREE.MathUtils.clamp(gLat * 0.025, -0.22, 0.22) - this.hy) * (this.first ? 1 : 1 - Math.exp(-dt * 3))
        c.position.copy(this.pos); c.quaternion.copy(q)
        c.rotateY(this.hy); c.rotateZ(THREE.MathUtils.clamp(-gLat * 0.02, -0.09, 0.09)); c.rotateX(THREE.MathUtils.clamp(gLong * 0.006, -0.05, 0.05) - 0.04)
        fov = 66
        break
      }
      case 'heli': {
        // hélicoptère : suit de loin, en hauteur, derrière et à côté, longue focale
        const yaw = Math.atan2(-fwd.x, -fwd.z)
        this.tmp2.set(car.position.x + Math.sin(yaw + 0.7) * 70, car.position.y + 48, car.position.z + Math.cos(yaw + 0.7) * 70)
        this.heliP.lerp(this.tmp2, this.first ? 1 : 1 - Math.exp(-dt * 0.8)); if (this.first) this.heliP.copy(this.tmp2)
        c.position.copy(this.heliP)
        this.look.lerp(car.position, this.first ? 1 : 1 - Math.exp(-dt * 6)); c.lookAt(this.look)
        fov = 26
        break
      }
      case 'trackside': {
        // bord de piste au ras du sol : caméra la plus proche, 1 m de haut, panoramique et zoom ; on coupe vers la suivante
        let best = 0, bd = Infinity
        for (let i = 0; i < this.sidePoints.length; i++) { const d = this.sidePoints[i].distanceToSquared(car.position); if (d < bd) { bd = d; best = i } }
        if (best !== this.tvIdx) { this.tvIdx = best; this.first = true }
        c.position.copy(this.sidePoints[best])
        this.look.lerp(car.position, this.first ? 1 : 1 - Math.exp(-dt * 12)); c.lookAt(this.look)
        fov = THREE.MathUtils.clamp(2 * Math.atan(6 / Math.max(1, Math.sqrt(bd))) * 57.3, 5, 60)
        break
      }
      case 'garage': {
        this.tmp2.copy(car.position); this.tmp2.y += 0.6
        this.look.lerp(this.tmp2, this.first ? 1 : 1 - Math.exp(-dt * 5))
        c.position.copy(this.gPos)
        c.lookAt(this.look)
        fov = 50
        break
      }
      case 'free': {
        const d = this.orbitDist
        this.pos.set(Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * d, Math.sin(this.orbitPitch) * d + 0.6, Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * d)
        c.position.copy(car.position).add(this.pos)
        this.look.copy(car.position); this.look.y += 0.5
        c.lookAt(this.look)
        fov = 50
        break
      }
    }
    if (this.mode !== 'wheel') c.up.set(0, 1, 0)
    // plan proche : 8 cm seulement en vue pilote / T-cam (caméra contre la coque) ; 30 cm ailleurs. La précision du z-buffer
    // varie en 1/near : à 0,08 m elle tombait à ~7 cm vers 300 m, d'où vibreurs, lignes et marquages (posés 1 à 4 cm au-dessus de
    // l'asphalte) qui scintillaient puis disparaissaient au loin, surtout la nuit où ils sont la seule référence lumineuse.
    // pose imposée (captures de contrôle : harnais tests/_pit_shot.mjs) : position + point visé, champ fixe
    if (this.dbgPose) { c.position.copy(this.dbgPose.p); c.up.set(0, 1, 0); c.lookAt(this.dbgPose.l); fov = this.dbgPose.fov }
    const near = this.mode === 'cockpit' || this.mode === 'tcam' || this.mode === 'nose' || this.mode === 'wheel' || this.mode === 'garage' ? 0.08 : 0.3
    if (c.near !== near) { c.near = near; c.updateProjectionMatrix() }
    if (Math.abs(c.fov - fov) > 0.05) { c.fov += (fov - c.fov) * (this.first ? 1 : Math.min(1, dt * 4)); c.updateProjectionMatrix() }
    this.first = false
    void this.m
  }
}
