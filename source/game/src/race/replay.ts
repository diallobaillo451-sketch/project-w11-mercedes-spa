/** Ralenti / revoir la course (Doki).
 *  - ReplayRecorder : tampon circulaire Float32 (aucune allocation par image), 20 échantillons/s, 150 s par défaut :
 *    pose interpolable du joueur (CG, quaternion, 4 roues, régime, gaz, frein, vitesse, rapport, glisse, vibreurs),
 *    pose de chaque IA (monde, cap, normale, quaternion physique, vitesse, braquage, s/d, distance de course, état),
 *    safety car. ≈ 20 × 21 + 46 flottants par image → ≈ 1,9 Mo pour 150 s.
 *  - ReplayPlayer : lecture à vitesse variable (pause, ×0,25, ×0,5, ×1, ×2), recherche, interpolation linéaire / nlerp ;
 *    écrit les poses dans le simulateur gelé (les vues IA, l'audio IA et le rendu du joueur s'en servent tels quels),
 *    puis restaure l'état exact à la sortie.
 *  - Director : réalisation automatique façon diffusion TV (caméras bord de piste avec zoom, hélicoptère, T-cam,
 *    poursuite, caméra basse de vibreur, caméra d'aileron arrière), choix de l'action (bagarres, dépassements, arrêts
 *    aux stands, leader, joueur), durée minimale de plan, coupes franches et cadrage lissé. */
import * as THREE from 'three'
import type { RaceSim, Racer } from './sim.ts'
import type { Game } from '../core/game.ts'
import type { TrackSurface } from '../track/surface.ts'

const HZ = 20
const PH = 27            // t + joueur
const PC = 21            // par voiture
const PS = 19            // safety car
const MODE: Record<string, number> = { pit: 1, garage: 2 }

export class ReplayRecorder {
  buf: Float32Array; frames: number; n = 0; head = 0; stride: number; acc = 0; cars: number
  constructor(cars: number, seconds = 150) {
    this.cars = cars; this.stride = PH + cars * PC + PS; this.frames = seconds * HZ
    this.buf = new Float32Array(this.stride * this.frames)
  }
  reset() { this.n = 0; this.head = 0; this.acc = 0 }
  /** nombre d'images disponibles et durée (s) */
  get duration() { return Math.max(0, (this.n - 1) / HZ) }
  /** échantillonne si l'intervalle est écoulé */
  capture(game: Game, sim: RaceSim | null, t: number, dt: number) {
    this.acc += dt; if (this.acc < 1 / HZ && this.n) return
    this.acc = Math.min(this.acc - 1 / HZ, 1 / HZ)
    const B = this.buf, o0 = this.head * this.stride, c = game.car
    let o = o0
    B[o++] = t
    B[o++] = c.pos[0]; B[o++] = c.pos[1]; B[o++] = c.pos[2]; B[o++] = c.q[0]; B[o++] = c.q[1]; B[o++] = c.q[2]; B[o++] = c.q[3]
    for (let i = 0; i < 4; i++) { const w = c.wheels[i]; B[o++] = w?.c ?? 0; B[o++] = w?.angle ?? 0; B[o++] = w?.steer ?? 0 }
    let slip = 0, kerb = 0; for (const w of c.wheels) { if (!w.contact) continue; slip = Math.max(slip, Math.abs(w.slipVel ?? 0)); if (w.type === 2) kerb += 0.25 }
    B[o++] = c.rpmVis; B[o++] = c.throttleApplied; B[o++] = c.brakeApplied; B[o++] = c.speed; B[o++] = c.gear; B[o++] = slip; B[o++] = kerb
    if (sim) {
      for (let k = 0; k < this.cars; k++) {
        const r = sim.cars[k]
        if (!r) { o += PC; continue }
        B[o++] = r.wx; B[o++] = r.wy; B[o++] = r.wz; B[o++] = r.hx; B[o++] = r.hz; B[o++] = r.nx; B[o++] = r.ny; B[o++] = r.nz
        const q = r.q; B[o++] = q ? q[0] : 0; B[o++] = q ? q[1] : 0; B[o++] = q ? q[2] : 0; B[o++] = q ? q[3] : 0; B[o++] = q ? 1 : 0
        B[o++] = r.v; B[o++] = r.steer ?? 0; B[o++] = r.spin; B[o++] = r.s; B[o++] = r.d; B[o++] = r.dist; B[o++] = MODE[r.mode] ?? (r.out ? 3 : 0); B[o++] = r.player ? 1 : 0
      }
      const S = sim.ctrl.sc
      B[o++] = S.active && S.mode !== 'park' ? 1 : 0; B[o++] = S.wx; B[o++] = S.wy; B[o++] = S.wz; B[o++] = S.hx; B[o++] = S.hz
      B[o++] = S.q ? S.q[0] : 0; B[o++] = S.q ? S.q[1] : 0; B[o++] = S.q ? S.q[2] : 0; B[o++] = S.q ? S.q[3] : 0; B[o++] = S.q ? 1 : 0
      B[o++] = S.v; B[o++] = S.steer; B[o++] = S.spin; B[o++] = S.s; for (let w = 0; w < 4; w++) B[o++] = S.susp[w]
    }
    this.head = (this.head + 1) % this.frames; this.n = Math.min(this.frames, this.n + 1)
  }
  /** index tampon de l'image i (0 = la plus ancienne) */
  slot(i: number) { return ((this.head - this.n + i) % this.frames + this.frames) % this.frames }
}

interface Saved { r: Racer; f: Record<string, unknown> }
const RFIELDS = ['wx', 'wy', 'wz', 'hx', 'hz', 'nx', 'ny', 'nz', 'q', 'v', 'steer', 'spin', 's', 'd', 'idx', 'mode'] as const

export class ReplayPlayer {
  active = false; t = 0; speed = 1; paused = false
  private saved: Saved[] = []; private carSave: Record<string, unknown> | null = null; private scSave: Record<string, unknown> | null = null
  private qs: ([number, number, number, number] | null)[] = []
  /** valeurs du joueur à l'instant courant (audio, HUD) */
  pS = 0
  pl = { rpm: 0, thr: 0, brake: 0, speed: 0, gear: 1, slip: 0, kerb: 0 }
  rec: ReplayRecorder
  constructor(rec: ReplayRecorder) { this.rec = rec }
  enter(game: Game, sim: RaceSim | null, back = 30) {
    if (this.rec.n < 4) return false
    this.active = true; this.paused = false; this.speed = 1
    this.t = Math.max(0, this.rec.duration - back)
    const c = game.car
    this.carSave = { pos: [...c.pos], q: [...c.q], vel: [...c.vel], rpmVis: c.rpmVis, thr: c.throttleApplied, br: c.brakeApplied, speed: c.speed, gear: c.gear,
      wheels: c.wheels.map(w => ({ c: w.c, angle: w.angle, steer: w.steer, omega: w.omega, slipVel: w.slipVel })) }
    this.saved = []; this.qs = []
    if (sim) {
      for (const r of sim.cars) { const f: Record<string, unknown> = {}; for (const k of RFIELDS) f[k] = (r as unknown as Record<string, unknown>)[k]; if (r.q) f.q = [...r.q]; this.saved.push({ r, f }); this.qs.push([0, 0, 0, 1]) }
      const S = sim.ctrl.sc; this.scSave = { active: S.active, mode: S.mode, wx: S.wx, wy: S.wy, wz: S.wz, hx: S.hx, hz: S.hz, q: S.q ? [...S.q] : null, v: S.v, steer: S.steer, spin: S.spin, s: S.s, susp: [...S.susp] }
    }
    return true
  }
  exit(game: Game, sim: RaceSim | null) {
    if (!this.active) return
    this.active = false
    const c = game.car, S = this.carSave as { pos: number[]; q: number[]; vel: number[]; rpmVis: number; thr: number; br: number; speed: number; gear: number; wheels: { c: number; angle: number; steer: number; omega: number; slipVel: number }[] }
    if (S) { for (let i = 0; i < 3; i++) { c.pos[i] = S.pos[i]; c.vel[i] = S.vel[i] } for (let i = 0; i < 4; i++) c.q[i] = S.q[i]
      c.rpmVis = S.rpmVis; c.throttleApplied = S.thr; c.brakeApplied = S.br; c.speed = S.speed; c.gear = S.gear
      S.wheels.forEach((w, i) => { const x = c.wheels[i]; x.c = w.c; x.angle = w.angle; x.steer = w.steer; x.omega = w.omega; x.slipVel = w.slipVel }) }
    for (const { r, f } of this.saved) for (const k of RFIELDS) (r as unknown as Record<string, unknown>)[k] = f[k]
    if (sim && this.scSave) Object.assign(sim.ctrl.sc, this.scSave)
    game.snapshot()
  }
  /** avance la tête de lecture et applique les poses */
  step(game: Game, sim: RaceSim | null, dt: number) {
    if (!this.active) return
    const R = this.rec, dur = R.duration
    if (!this.paused) this.t += dt * this.speed
    if (this.t >= dur) { this.t = dur; this.paused = true }
    if (this.t < 0) this.t = 0
    const x = this.t * HZ, i0 = Math.min(R.n - 1, Math.floor(x)), i1 = Math.min(R.n - 1, i0 + 1), a = x - i0
    this.apply(game, sim, R.slot(i0) * R.stride, R.slot(i1) * R.stride, a)
  }
  seek(t: number) { this.t = Math.max(0, Math.min(this.rec.duration, t)) }
  private apply(game: Game, sim: RaceSim | null, o0: number, o1: number, a: number) {
    const B = this.rec.buf, L = (k: number) => B[o0 + k] + (B[o1 + k] - B[o0 + k]) * a
    const c = game.car
    c.pos[0] = L(1); c.pos[1] = L(2); c.pos[2] = L(3)
    nlerp(B, o0 + 4, o1 + 4, a, c.q)
    for (let i = 0; i < 4; i++) { const w = c.wheels[i]; if (!w) continue; w.c = L(8 + i * 3); w.angle = lerpAngle(B[o0 + 9 + i * 3], B[o1 + 9 + i * 3], a); w.steer = L(10 + i * 3); w.slipVel = 0 }
    const P = this.pl; P.rpm = L(20); P.thr = L(21); P.brake = L(22); P.speed = L(23); P.gear = Math.round(B[o0 + 24]); P.slip = L(25); P.kerb = L(26)
    c.rpmVis = P.rpm; c.throttleApplied = P.thr; c.brakeApplied = P.brake; c.speed = P.speed; c.gear = P.gear
    for (const w of c.wheels) w.omega = P.speed / w.r
    // vitesse (pour le Doppler et les caméras) : dérivée de la pose
    const k0 = o0, k1 = o1
    for (let i = 0; i < 3; i++) c.vel[i] = (B[k1 + 1 + i] - B[k0 + 1 + i]) * HZ
    game.snapshot()
    if (!sim) return
    const N = this.rec.cars
    for (let k = 0; k < N; k++) {
      const r = sim.cars[k]; if (!r) continue
      const b = PH + k * PC
      if (r.player) { this.pS = B[o0 + b + 16]; continue }
      const Lk = (j: number) => L(b + j)
      r.wx = Lk(0); r.wy = Lk(1); r.wz = Lk(2)
      const hx = Lk(3), hz = Lk(4), hn = Math.hypot(hx, hz) || 1; r.hx = hx / hn; r.hz = hz / hn
      r.nx = Lk(5); r.ny = Lk(6); r.nz = Lk(7)
      if (B[o0 + b + 12] > 0.5 && B[o1 + b + 12] > 0.5) { const q = this.qs[k] ?? (this.qs[k] = [0, 0, 0, 1]); nlerp(B, o0 + b + 8, o1 + b + 8, a, q); r.q = q } else r.q = null
      r.v = Lk(13); r.steer = Lk(14); r.spin = lerpAngle(B[o0 + b + 15], B[o1 + b + 15], a); r.s = B[o0 + b + 16]; r.d = Lk(17)
      r.idx = sim.idxOf(r.s)
      const m = B[o0 + b + 19]; r.mode = (m === 2 ? 'garage' : m === 1 ? 'pit' : (this.saved[k]?.f.mode === 'garage' || this.saved[k]?.f.mode === 'pit' ? 'race' : this.saved[k]?.f.mode)) as Racer['mode']
    }
    const so = PH + N * PC, S = sim.ctrl.sc
    if (B[o0 + so] > 0.5) {
      S.active = true; if (S.mode === 'park') S.mode = 'lead'
      S.wx = L(so + 1); S.wy = L(so + 2); S.wz = L(so + 3); S.hx = L(so + 4); S.hz = L(so + 5)
      if (B[o0 + so + 10] > 0.5) { const q = S.q ?? [0, 0, 0, 1]; nlerp(B, o0 + so + 6, o1 + so + 6, a, q); S.q = q as [number, number, number, number] } else S.q = null
      S.v = L(so + 11); S.steer = L(so + 12); S.spin = L(so + 13); S.s = B[o0 + so + 14]; for (let w = 0; w < 4; w++) S.susp[w] = L(so + 15 + w)
    } else { S.active = false }
  }
  /** distance de course enregistrée d'une voiture à l'instant courant (pour le réalisateur) */
  distOf(k: number) { const R = this.rec, i = Math.min(R.n - 1, Math.floor(this.t * HZ)); return R.buf[R.slot(i) * R.stride + PH + k * PC + 18] }
}
function nlerp(B: Float32Array, a0: number, a1: number, t: number, out: number[]) {
  let x1 = B[a1], y1 = B[a1 + 1], z1 = B[a1 + 2], w1 = B[a1 + 3]
  if (B[a0] * x1 + B[a0 + 1] * y1 + B[a0 + 2] * z1 + B[a0 + 3] * w1 < 0) { x1 = -x1; y1 = -y1; z1 = -z1; w1 = -w1 }
  const x = B[a0] + (x1 - B[a0]) * t, y = B[a0 + 1] + (y1 - B[a0 + 1]) * t, z = B[a0 + 2] + (z1 - B[a0 + 2]) * t, w = B[a0 + 3] + (w1 - B[a0 + 3]) * t
  const n = Math.hypot(x, y, z, w) || 1; out[0] = x / n; out[1] = y / n; out[2] = z / n; out[3] = w / n
}
function lerpAngle(a: number, b: number, t: number) { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * t }

/** ——— Réalisateur automatique ——— */
export type Shot = 'tv' | 'heli' | 'tcam' | 'chase' | 'kerb' | 'wing'
export const SHOT_LABEL: Record<Shot, string> = { tv: 'TV bord de piste', heli: 'Hélicoptère', tcam: 'T-cam', chase: 'Poursuite', kerb: 'Caméra vibreur', wing: 'Aileron arrière' }
interface Target { x: number; y: number; z: number; hx: number; hz: number; v: number; s: number; name: string }
export class Director {
  auto = true
  shot: Shot = 'tv'; manual: Shot = 'chase'
  focus = -1               // index de voiture ciblée (-1 = joueur)
  private shotT = 0; private minT = 3.5; private maxT = 8
  private fix = new THREE.Vector3(); private look = new THREE.Vector3(); private pos = new THREE.Vector3(); private fov = 40
  private first = true; private tv: THREE.Vector3[] = []; private reason = ''
  private lastOrder: number[] = []
  /** vrai juste après une coupe sur un dépassement (clameur du public) */
  passCue = false
  private track: TrackSurface
  constructor(track: TrackSurface) {
    this.track = track
    // postes TV tous les ~170 m, côté alterné, derrière le mur (largeur réelle de la piste), 3,5–8 m de haut
    for (let d = 20; d < track.length; d += 170) {
      const i = Math.floor(d / track.ds) % track.N, side = (Math.floor(d / 170) % 2) ? 1 : -1, k = Math.floor(d / 170) % 3
      const off = side > 0 ? track.WR[i] + 5 + k * 3 : -(track.WL[i] + 5 + k * 3), tx = track.tx[i], tz = track.tz[i]
      this.tv.push(new THREE.Vector3(track.cx[i] - tz * off, track.cy[i] + 3.5 + k * 2.2, track.cz[i] + tx * off))
    }
  }
  get label() { return (this.auto ? 'Réalisation · ' : '') + SHOT_LABEL[this.shot] + (this.reason ? ' · ' + this.reason : '') }
  private target(sim: RaceSim | null, car: THREE.Object3D, playerV: number, playerS: number): Target {
    if (this.focus >= 0 && sim) { const r = sim.cars[this.focus]; if (r && !r.player) return { x: r.wx, y: r.wy, z: r.wz, hx: r.hx, hz: r.hz, v: r.v, s: r.s, name: r.code } }
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(car.quaternion)
    const h = Math.hypot(f.x, f.z) || 1
    return { x: car.position.x, y: car.position.y, z: car.position.z, hx: f.x / h, hz: f.z / h, v: playerV, s: playerS, name: sim?.player.code ?? '' }
  }
  /** choix de l'action : bagarre la plus serrée près du joueur, dépassement récent, arrêt au stand, leader */
  private pick(sim: RaceSim | null, rp: ReplayPlayer) {
    if (!sim) { this.focus = -1; return }
    const N = sim.cars.length, idx: number[] = []
    for (let k = 0; k < N; k++) if (!sim.cars[k].out && sim.cars[k].mode !== 'garage') idx.push(k)
    idx.sort((a, b) => rp.distOf(b) - rp.distOf(a))
    const pk = sim.cars.indexOf(sim.player)
    // dépassement : paire dont l'ordre a changé depuis le dernier choix
    let pass = -1
    if (this.lastOrder.length === idx.length) for (let i = 0; i < idx.length; i++) if (this.lastOrder[i] !== idx[i] && i < 12) { pass = idx[i]; break }
    this.lastOrder = idx.slice()
    let best = -1, bs = -1e9
    for (let i = 1; i < idx.length; i++) {
      const a = idx[i - 1], b = idx[i], gap = rp.distOf(a) - rp.distOf(b)
      if (gap <= 0 || gap > 45) continue
      const sc = (45 - gap) + (a === pk || b === pk ? 30 : 0) + (i < 4 ? 12 : 0)
      if (sc > bs) { bs = sc; best = b }
    }
    const pitting = idx.find(k => sim.cars[k].mode === 'pit')
    const r = Math.random()
    if (pass >= 0 && r < 0.7) { this.focus = sim.cars[pass].player ? -1 : pass; this.reason = 'dépassement'; this.passCue = true }
    else if (best >= 0 && r < 0.75) { this.focus = sim.cars[best].player ? -1 : best; this.reason = 'bagarre' }
    else if (pitting !== undefined && r < 0.85) { this.focus = sim.cars[pitting].player ? -1 : pitting; this.reason = 'arrêt au stand' }
    else if (r < 0.92 && idx.length) { this.focus = sim.cars[idx[0]].player ? -1 : idx[0]; this.reason = 'leader' }
    else { this.focus = -1; this.reason = '' }
  }
  cut(sim: RaceSim | null, rp: ReplayPlayer) {
    this.pick(sim, rp)
    const pool: Shot[] = ['tv', 'tv', 'tv', 'heli', 'tcam', 'chase', 'kerb', 'wing']
    let s = pool[Math.floor(Math.random() * pool.length)]; if (s === this.shot) s = pool[(pool.indexOf(s) + 3) % pool.length]
    this.shot = s; this.shotT = 0; this.first = true
    this.minT = s === 'tv' || s === 'kerb' ? 4 : 3.5; this.maxT = s === 'heli' ? 7 : s === 'tcam' || s === 'wing' ? 6 : 8
  }
  /** caméra du plan courant ; true si la caméra a été réglée */
  update(cam: THREE.PerspectiveCamera, sim: RaceSim | null, rp: ReplayPlayer, car: THREE.Object3D, playerS: number, dt: number) {
    if (!this.auto) { if (this.shot !== this.manual) { this.shot = this.manual; this.first = true; this.shotT = 0 } }
    else { this.shotT += dt * (rp.paused ? 0 : 1); if (this.first && this.shotT === 0 && !this.lastOrder.length) this.cut(sim, rp)
      if (this.shotT > this.maxT || (this.shotT > this.minT && Math.random() < dt * 0.25)) this.cut(sim, rp) }
    const T = this.target(sim, car, rp.pl.speed, playerS), first = this.first; this.first = false
    const k = first ? 1 : 1 - Math.exp(-dt * 6), rx = -T.hz, rz = T.hx
    switch (this.shot) {
      case 'tv': {   // poste fixe le plus proche devant la voiture, zoom qui garde la voiture à taille constante
        if (first) { let bi = 0, bd = 1e18; for (let i = 0; i < this.tv.length; i++) { const p = this.tv[i], dx = p.x - T.x, dz = p.z - T.z, d = dx * dx + dz * dz, ahead = dx * T.hx + dz * T.hz; const sc = ahead > 25 && ahead < 220 ? d : d + 1e7; if (sc < bd) { bd = sc; bi = i } } this.fix.copy(this.tv[bi]) }
        this.pos.copy(this.fix); this.look.lerp(new THREE.Vector3(T.x + T.hx * T.v * 0.15, T.y + 0.5, T.z + T.hz * T.v * 0.15), k)
        const d = this.pos.distanceTo(this.look); this.fov = THREE.MathUtils.clamp(2 * Math.atan(7 / Math.max(1, d)) * 57.3, 5, 50); break }
      case 'heli': {
        const want = new THREE.Vector3(T.x - T.hx * 45 + rx * 30, T.y + 38, T.z - T.hz * 45 + rz * 30)
        if (first) this.pos.copy(want); else this.pos.lerp(want, 1 - Math.exp(-dt * 0.8))
        this.look.set(T.x + T.hx * 10, T.y, T.z + T.hz * 10); this.fov = 28; break }
      case 'tcam': {
        this.pos.set(T.x - T.hx * 0.35, T.y + 1.12, T.z - T.hz * 0.35); this.look.set(T.x + T.hx * 30, T.y + 0.6, T.z + T.hz * 30); this.fov = 62; break }
      case 'chase': {
        const want = new THREE.Vector3(T.x - T.hx * 7.5, T.y + 2.1, T.z - T.hz * 7.5)
        if (first) this.pos.copy(want); else this.pos.lerp(want, 1 - Math.exp(-dt * 10))
        this.look.set(T.x + T.hx * 6, T.y + 0.7, T.z + T.hz * 6); this.fov = 60; break }
      case 'kerb': {  // caméra basse au bord de la piste, 70 m devant, qui suit la voiture au passage
        if (first) { const R = this.track, i = Math.floor(((T.s + Math.max(45, T.v * 2.2)) % R.length + R.length) % R.length / R.ds) % R.N, side = Math.random() < 0.5 ? 1 : -1
          const off = side > 0 ? R.WR[i] + 1.2 : -(R.WL[i] + 1.2); this.fix.set(R.cx[i] - R.tz[i] * off, R.cy[i] + 0.3, R.cz[i] + R.tx[i] * off) }
        this.pos.copy(this.fix); this.look.lerp(new THREE.Vector3(T.x, T.y + 0.45, T.z), k)
        const d = this.pos.distanceTo(this.look); this.fov = THREE.MathUtils.clamp(2 * Math.atan(5 / Math.max(1, d)) * 57.3, 12, 70); break }
      case 'wing': {  // caméra montée sur l'aileron arrière, regard vers l'avant par-dessus la voiture
        this.pos.set(T.x + T.hx * 2.9, T.y + 1.05, T.z + T.hz * 2.9).addScaledVector(new THREE.Vector3(T.hx, 0, T.hz), -5.6)
        this.look.set(T.x + T.hx * 25, T.y + 0.5, T.z + T.hz * 25); this.fov = 70; break }
    }
    cam.position.copy(this.pos); cam.lookAt(this.look)
    if (Math.abs(cam.fov - this.fov) > 0.05) { cam.fov += (this.fov - cam.fov) * (first ? 1 : Math.min(1, dt * 3)); cam.updateProjectionMatrix() }
    return true
  }
}
