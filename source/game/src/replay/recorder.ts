/** Enregistreur de replay : pose de chaque voiture (plateau + joueur) à 10 Hz dans un anneau de 6 min (≈ 4 Mo en Float32),
 *  puis relecture interpolée (position linéaire, orientation en slerp) : la simulation reste figée, on réécrit seulement
 *  les poses lues par le rendu (Racer.wx/wy/wz/q, objet 3D du joueur). Aucune allocation par image. */
import * as THREE from 'three'
import type { RaceSim, Racer } from '../race/sim.ts'

const HZ = 10, SEC = 360, PER = 10   // x, y, z, qx, qy, qz, qw, vitesse, braquage, visible
export class ReplayRec {
  readonly hz = HZ
  private n = 0                // voitures par échantillon (plateau + joueur en dernier)
  private cap = HZ * SEC
  private buf: Float32Array = new Float32Array(0)
  private times = new Float64Array(HZ * SEC)
  private head = 0; private count = 0; private acc = 0
  private ids: string[] = []
  private qa = new THREE.Quaternion(); private qb = new THREE.Quaternion(); private e = new THREE.Euler()
  /** heure de course (s) du premier et du dernier échantillon conservés */
  get t0() { return this.count ? this.times[(this.head - this.count + this.cap) % this.cap] : 0 }
  get t1() { return this.count ? this.times[(this.head - 1 + this.cap) % this.cap] : 0 }
  get length() { return this.count }
  reset(F: RaceSim) { this.ids = F.cars.map(r => r.id); this.n = F.cars.length + 1; this.buf = new Float32Array(this.cap * this.n * PER); this.head = 0; this.count = 0; this.acc = 0 }
  /** à appeler à chaque image pendant la course */
  record(F: RaceSim, player: THREE.Object3D, dt: number, steer = 0) {
    if (!this.n || this.ids.length !== F.cars.length) this.reset(F)
    this.acc += dt; if (this.acc < 1 / HZ) return
    this.acc %= 1 / HZ
    const b = this.buf, o0 = this.head * this.n * PER
    for (let k = 0; k < F.cars.length; k++) {
      const r = F.cars[k], o = o0 + k * PER
      b[o] = r.wx; b[o + 1] = r.wy; b[o + 2] = r.wz
      if (r.q) { b[o + 3] = r.q[0]; b[o + 4] = r.q[1]; b[o + 5] = r.q[2]; b[o + 6] = r.q[3] }
      else { this.qa.setFromEuler(this.e.set(0, Math.atan2(r.hx || 0, -(r.hz || -1)), 0)); b[o + 3] = this.qa.x; b[o + 4] = this.qa.y; b[o + 5] = this.qa.z; b[o + 6] = this.qa.w }
      b[o + 7] = r.v; b[o + 8] = r.steer || 0; b[o + 9] = r.player || r.mode === 'garage' || r.mode === 'dnf' ? 0 : 1
    }
    const o = o0 + F.cars.length * PER, p = player.position, q = player.quaternion
    b[o] = p.x; b[o + 1] = p.y; b[o + 2] = p.z; b[o + 3] = q.x; b[o + 4] = q.y; b[o + 5] = q.z; b[o + 6] = q.w; b[o + 7] = F.player.v; b[o + 8] = steer; b[o + 9] = 1
    this.times[this.head] = F.t
    this.head = (this.head + 1) % this.cap; this.count = Math.min(this.cap, this.count + 1)
  }
  /** index (flottant) de l'échantillon pour l'heure t */
  private at(t: number) {
    if (this.count < 2) return 0
    const first = (this.head - this.count + this.cap) % this.cap
    let lo = 0, hi = this.count - 1
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.times[(first + m) % this.cap] <= t) lo = m; else hi = m }
    const ta = this.times[(first + lo) % this.cap], tb = this.times[(first + hi) % this.cap]
    return lo + Math.max(0, Math.min(1, tb > ta ? (t - ta) / (tb - ta) : 0))
  }
  /** pose interpolée de la voiture k (k = nombre de voitures du plateau → joueur) */
  pose(t: number, k: number, pos: THREE.Vector3, quat: THREE.Quaternion) {
    const f = this.at(t), i = Math.floor(f), u = f - i, first = (this.head - this.count + this.cap) % this.cap
    const ia = ((first + i) % this.cap) * this.n * PER + k * PER, ib = ((first + Math.min(this.count - 1, i + 1)) % this.cap) * this.n * PER + k * PER, b = this.buf
    pos.set(b[ia] + (b[ib] - b[ia]) * u, b[ia + 1] + (b[ib + 1] - b[ia + 1]) * u, b[ia + 2] + (b[ib + 2] - b[ia + 2]) * u)
    this.qa.set(b[ia + 3], b[ia + 4], b[ia + 5], b[ia + 6]); this.qb.set(b[ib + 3], b[ib + 4], b[ib + 5], b[ib + 6])
    quat.slerpQuaternions(this.qa, this.qb, u)
    return { v: b[ia + 7] + (b[ib + 7] - b[ia + 7]) * u, steer: b[ia + 8] + (b[ib + 8] - b[ia + 8]) * u, vis: b[ia + 9] > 0.5 }
  }
  private P = new THREE.Vector3(); private Q = new THREE.Quaternion()
  /** réécrit les poses du plateau (lues par FieldView) et de l'objet joueur pour l'heure t */
  apply(F: RaceSim, player: THREE.Object3D, t: number) {
    for (let k = 0; k < F.cars.length; k++) {
      const r: Racer = F.cars[k]; if (r.player) continue
      const s = this.pose(t, k, this.P, this.Q)
      r.wx = this.P.x; r.wy = this.P.y; r.wz = this.P.z; r.q = [this.Q.x, this.Q.y, this.Q.z, this.Q.w]; r.v = s.v; r.steer = s.steer
      r.spin = (r.spin + s.v * 0.033) % (Math.PI * 2)
    }
    this.pose(t, F.cars.length, player.position, player.quaternion); player.updateMatrixWorld(true)
  }
  /** vitesse enregistrée de la voiture k à l'heure t (son, HUD du replay) */
  speed(t: number, k: number) { return this.pose(t, k, this.P, this.Q).v }
  index(id: string) { return this.ids.indexOf(id) }
}
