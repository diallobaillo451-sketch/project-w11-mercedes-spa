/** Phase 9 · immersion § 8.2 n° 7 : panneau des stands tendu au-dessus du muret à chaque passage de la voiture du joueur
 *  (position, écart, tour), aux couleurs de l'équipe. Une texture canvas 256×192 redessinée une fois par tour. ?pitboard=0 pour couper. */
import * as THREE from 'three'
import type { RaceSim } from '../race/sim.ts'
export class PitBoard {
  group = new THREE.Group(); private cv = document.createElement('canvas'); private tex: THREE.CanvasTexture; private key = ''
  private placed = false; private simRef: RaceSim | null = null; private arm: THREE.Object3D; private s0 = 0
  constructor() {
    this.cv.width = 256; this.cv.height = 192; this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.6, 6), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.6, roughness: 0.4 }))
    pole.rotation.z = -0.9; pole.position.set(-0.9, 1.45, 0)
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.79), new THREE.MeshStandardMaterial({ map: this.tex, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 0.35, roughness: 0.6, side: THREE.DoubleSide }))
    board.position.set(0.25, 2.25, 0); board.name = 'pit_board'; this.pole = pole; this.board = board
    this.arm = new THREE.Group(); this.arm.add(pole, board); this.group.add(this.arm); this.group.visible = false; this.group.name = 'pitBoard'
    this.group.scale.setScalar(1.35)   // taille réelle d'un panneau FIA (~1,4 × 1 m), tendu juste au-dessus du muret, côté piste
  }
  private draw(sim: RaceSim) {
    const p = sim.player, n = sim.cars.length, x = this.cv.getContext('2d')!
    const gap = p.pos === 1 ? (n > 1 ? sim.cars.find(r => r.pos === 2) : null) : sim.cars.find(r => r.pos === p.pos - 1)
    const g = gap ? Math.abs(p.pos === 1 ? gap.gap - p.gap : p.gap - gap.gap) : NaN
    const lines = ['P' + p.pos, isFinite(g) ? (p.pos === 1 ? '+' : '−') + g.toFixed(1) : '', 'L' + Math.min(sim.laps, p.laps + 1) + '/' + sim.laps]
    const k = lines.join('|'); if (k === this.key) return; this.key = k
    x.fillStyle = '#0b0d10'; x.fillRect(0, 0, 256, 192); x.fillStyle = '#00d2be'; x.fillRect(0, 0, 256, 30)
    x.fillStyle = '#001614'; x.font = 'bold 22px -apple-system,Helvetica,Arial'; x.textAlign = 'center'; x.fillText(p.code || 'W11', 128, 23)
    x.fillStyle = '#ffe14a'; x.font = 'bold 58px -apple-system,Helvetica,Arial'; x.fillText(lines[0], 128, 86)
    x.fillStyle = '#ffffff'; x.font = 'bold 40px -apple-system,Helvetica,Arial'; x.fillText(lines[1], 128, 130); x.fillText(lines[2], 128, 176)
    this.tex.needsUpdate = true
  }
  private tries = 0; private pole!: THREE.Mesh; private board!: THREE.Mesh
  /** posé sur le muret RÉEL, devant le perchoir de l'équipe du joueur (même repère que les perchoirs : Spa = pits.json, autres = pitDress),
   *  bras tendu au-dessus du muret côté piste, face aux voitures qui arrivent. Sans perchoir (pas encore construit) : on réessaie ~10 s,
   *  puis repli sur le mur physique au niveau de la ligne. */
  private place(sim: RaceSim) {
    const sc = this.group.parent, perch = sc?.getObjectByName('pitwall_' + sim.player.team) ?? null
    if (!perch && ++this.tries < 600) return
    this.placed = true
    const T = sim.track, smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 1, s: 0, d: 0, i: 0 }
    let x: number, y: number, z: number, sAt: number
    if (perch) {
      const v = perch.getWorldPosition(new THREE.Vector3()); T.sample(v.x, v.z, 0, smp); sAt = smp.s
      const c = T.centre(sAt); let nx = c.x - v.x, nz = c.z - v.z; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl
      x = v.x + nx * 1.6; z = v.z + nz * 1.6; y = v.y
    } else {
      const pit = sim.pit, mid = pit ? pit.d[Math.floor(pit.n / 2)] ?? 1 : 1, side = Math.sign(mid) || 1
      sAt = (sim.L - 70) % sim.L; const c = T.centre(sAt), edge = (side < 0 ? T.WL[c.i] : T.WR[c.i]) + 0.3
      x = c.x - c.tz * side * edge; z = c.z + c.tx * side * edge; T.sample(x, z, c.i, smp); y = smp.h
    }
    const c = T.centre(sAt); T.sample(x, z, c.i, smp)
    const side = Math.sign(smp.d) || 1   // +1 : muret à droite de la piste → le bras se tend vers la gauche (vers la piste)
    this.s0 = sAt; this.group.position.set(x, y, z); this.group.rotation.set(0, Math.atan2(-c.tx, -c.tz), 0)
    // repère local : +X = droite de la piste ; bras du côté du muret vers la piste
    this.pole.position.x = 0.9 * side; this.pole.rotation.z = 0.9 * side; this.board.position.x = -0.25 * side
  }
  update(sim: RaceSim | null, dt: number) {
    if (!sim || sim.kind !== 'race') { this.group.visible = false; return }
    if (sim !== this.simRef) { this.simRef = sim; this.placed = false; this.key = ''; this.tries = 0 }
    if (!this.placed) this.place(sim)
    // tendu quand la voiture arrive (300 m avant), rentré ensuite
    const ds = ((this.s0 - sim.player.s) % sim.L + sim.L) % sim.L, show = ds < 300 || ds > sim.L - 40
    this.group.visible = show; if (show) this.draw(sim)
    void dt
  }
}
