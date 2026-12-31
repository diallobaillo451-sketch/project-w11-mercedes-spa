/** Vue debug : ligne de course des IA et points de freinage. */
import * as THREE from 'three'
import type { RacingLine } from '../track/racingLine.ts'
import type { TrackSurface } from '../track/surface.ts'

export class AiDebugView {
  readonly group = new THREE.Group()
  private line: THREE.Line | null = null
  private brakes: THREE.Points | null = null
  visible = false

  constructor() { this.group.name = 'aiDebug'; this.group.visible = false }

  setVisible(on: boolean) { this.visible = on; this.group.visible = on }

  build(track: TrackSurface, line: RacingLine) {
    this.clear()
    const pos = new Float32Array(line.N * 3)
    const col = new Float32Array(line.N * 3)
    let vmax = 1
    for (let i = 0; i < line.N; i++) vmax = Math.max(vmax, line.v[i])
    for (let i = 0; i < line.N; i++) {
      const y = track.cy[i] + 0.18
      pos[i * 3] = line.x[i]; pos[i * 3 + 1] = y; pos[i * 3 + 2] = line.z[i]
      const u = line.v[i] / vmax
      col[i * 3] = 1 - u; col[i * 3 + 1] = 0.25 + 0.75 * u; col[i * 3 + 2] = 0.15
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    this.line = new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: true }))
    this.line.frustumCulled = false
    this.group.add(this.line)

    const bPos: number[] = []
    const look = Math.max(8, Math.round(18 / line.ds))
    for (let i = 0; i < line.N; i++) {
      const drop = line.v[i] - line.v[(i + look) % line.N]
      const prev = line.v[(i - 3 + line.N) % line.N]
      if (drop > 8 && line.v[i] >= prev - 0.4) {
        bPos.push(line.x[i], track.cy[i] + 0.55, line.z[i])
      }
    }
    const bg = new THREE.BufferGeometry()
    bg.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3))
    this.brakes = new THREE.Points(bg, new THREE.PointsMaterial({ color: 0xff3355, size: 2.4, sizeAttenuation: true, depthTest: true }))
    this.brakes.frustumCulled = false
    this.group.add(this.brakes)
    this.group.visible = this.visible
  }

  clear() {
    if (this.line) { this.line.geometry.dispose(); (this.line.material as THREE.Material).dispose(); this.group.remove(this.line); this.line = null }
    if (this.brakes) { this.brakes.geometry.dispose(); (this.brakes.material as THREE.Material).dispose(); this.group.remove(this.brakes); this.brakes = null }
  }
}
