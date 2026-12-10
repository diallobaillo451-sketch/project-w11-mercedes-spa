// Contrôle géométrique Yas : la voie des stands reste sur une surface praticable et à distance de la collision-barrière.
// Usage : node tests/yas_pit.ts [TRACK_DIR]; le dégagement minimal doit dépasser la demi-largeur de la voiture.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TrackSurface } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
import { Pitlane } from '../src/track/pitlane.ts'
import { CIRCUITS } from '../src/core/circuit.ts'
import { Tunnel } from '../src/track/tunnel.ts'

const dir = (process.argv[2] ?? 'public/track_yas').replace(/\/?$/, '/')
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8'))
const surfaceBytes = readFileSync(dir + 'surface.bin')
const track = new TrackSurface(meta, new Uint16Array(surfaceBytes.buffer, surfaceBytes.byteOffset, surfaceBytes.byteLength / 2))
const barrierBytes = readFileSync(dir + 'barriers.bin')
const barriers = new Barriers(barrierBytes.buffer.slice(barrierBytes.byteOffset, barrierBytes.byteOffset + barrierBytes.byteLength))
const data = JSON.parse(readFileSync(dir + 'pitlane.json', 'utf8'))
const pit = new Pitlane(data, CIRCUITS.yas.pit)
assert.ok(pit.n > 2, 'la spline des stands doit contenir plusieurs points')
assert.ok(Math.abs(pit.cum[pit.n - 1] - data.length) < 1, 'la longueur rééchantillonnée doit correspondre à pitlane.json')
assert.ok(pit.iIn < pit.iOut && pit.iOut < pit.n, 'les limites d’entrée et de sortie du limiteur doivent être trouvées')

const tunnel = new Tunnel(JSON.parse(readFileSync(dir + 'tunnel.json', 'utf8')))
const tunHit = { k: 0, t: 0, u: 0, l: 0, y: 0, slope: 0, tx: 0, tz: 0, wl: 0, wr: 0 }
const sample = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: 0 }
let hint = 0, unrideable = 0, minBarrierClearance = Infinity, minBarrierAt = -1
const pointSegmentDistance = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax, dz = bz - az
  const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-12, dx * dx + dz * dz)))
  return Math.hypot(x - ax - u * dx, z - az - u * dz)
}
for (let i = 0; i < pit.n; i++) {
  track.sample(pit.x[i], pit.z[i], hint, sample)
  hint = sample.i
  // phase 14 : la sortie passe par le tunnel ; dans la tranchée la physique prend le revêtement du tunnel (asphalte), pas la grille
  const th = tunnel.project(pit.x[i], pit.z[i], tunHit), inTunnel = !!th && th.l > -th.wl && th.l < th.wr
  if (!inTunnel && (sample.type === 0 || sample.type >= 4)) unrideable++
  const [a, b] = barriers.cell(pit.x[i], pit.z[i])
  for (let j = a; j < b; j++) {
    const k = barriers.idx[j] * 4
    const d = pointSegmentDistance(pit.x[i], pit.z[i], barriers.S[k], barriers.S[k + 1], barriers.S[k + 2], barriers.S[k + 3])
    if (d < minBarrierClearance) { minBarrierClearance = d; minBarrierAt = i }
  }
}
const result = { points: pit.n, pitLengthM: +pit.cum[pit.n - 1].toFixed(2), limitStartS: pit.s[pit.iIn], limitEndS: pit.s[pit.iOut], unrideablePoints: unrideable, minBarrierClearanceM: Number.isFinite(minBarrierClearance) ? +minBarrierClearance.toFixed(2) : null, clearanceAtPoint: minBarrierAt, barrierSegments: barriers.n }
console.log(JSON.stringify(result, null, 2))
assert.equal(unrideable, 0, 'tous les points des stands doivent reposer sur une surface roulable')
assert.ok(minBarrierClearance > 1.1, 'le centre de la voiture doit rester à plus de 1,1 m des barrières afin de préserver son gabarit')
