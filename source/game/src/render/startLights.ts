/** Phase 9 · immersion § 8.2 n° 2 : portique des feux de départ DANS la scène (5 caissons × 2 feux rouges), au-dessus de la ligne
 *  de départ, piloté par la direction de course (phase « lights », lightsN). 2 appels de rendu : structure fusionnée + feux instanciés.
 *  ?gantry=0 pour couper. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { RaceSim } from '../race/sim.ts'
export class StartLights {
  group = new THREE.Group(); private lamps: THREE.InstancedMesh | null = null; private simRef: RaceSim | null = null; private n = -1
  private on = new THREE.Color(5, 0.25, 0.08); private off = new THREE.Color(0.05, 0.01, 0.01)
  constructor() { this.group.name = 'startLights'; this.group.visible = false }
  private build(sim: RaceSim) {
    this.group.clear(); this.n = -1
    const T = sim.track, c = T.centre(2 % sim.L), wl = T.wl[c.i], wr = T.wr[c.i], span = wl + wr + 2.4
    const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 1, s: 0, d: 0, i: 0 }; T.sample(c.x, c.z, c.i, smp)
    const off = (wr - wl) / 2, x = c.x - c.tz * off, z = c.z + c.tx * off, H = 6.2
    const parts: THREE.BufferGeometry[] = []
    const add = (g: THREE.BufferGeometry, px: number, py: number, pz: number) => { g.translate(px, py, pz); parts.push(g.index ? g.toNonIndexed() : g) }
    add(new THREE.BoxGeometry(span, 0.45, 0.45), 0, H + 0.9, 0)                                   // poutre
    for (const sx of [-span / 2, span / 2]) add(new THREE.BoxGeometry(0.35, H + 1.2, 0.35), sx, (H + 1.2) / 2, 0)   // poteaux
    const pods: number[] = []; for (let k = 0; k < 5; k++) pods.push((k - 2) * 0.95)
    for (const px of pods) add(new THREE.BoxGeometry(0.62, 1.5, 0.32), px, H, 0)                   // caissons
    for (const g of parts) { g.deleteAttribute('uv') }
    const frame = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.55, metalness: 0.3 }))
    frame.name = 'start_gantry'
    const lamp = new THREE.CircleGeometry(0.19, 14)
    this.lamps = new THREE.InstancedMesh(lamp, new THREE.MeshBasicMaterial({ toneMapped: false }), 10); this.lamps.name = 'start_lamps'
    const m = new THREE.Matrix4(); let i = 0
    for (const px of pods) for (const py of [H + 0.33, H - 0.13]) { m.makeTranslation(px, py, 0.17); this.lamps.setMatrixAt(i, m); this.lamps.setColorAt(i++, this.off) }
    this.group.add(frame, this.lamps)
    // face aux voitures qui arrivent (direction opposée à la tangente)
    this.group.position.set(x, smp.h, z); this.group.rotation.set(0, Math.atan2(-c.tx, -c.tz), 0)
  }
  update(sim: RaceSim | null) {
    if (!sim || sim.kind !== 'race') { this.group.visible = false; return }
    if (sim !== this.simRef) { this.simRef = sim; this.build(sim) }
    this.group.visible = true
    const C = sim.ctrl as unknown as { phase: string; lightsN: number }, n = C.phase === 'lights' ? C.lightsN : 0
    if (n === this.n || !this.lamps) return; this.n = n
    for (let k = 0; k < 10; k++) this.lamps.setColorAt(k, (k >> 1) < n ? this.on : this.off)
    this.lamps.instanceColor!.needsUpdate = true
  }
}
