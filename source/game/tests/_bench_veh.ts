import { readFileSync } from 'node:fs'
import { TrackSurface } from '../src/track/surface.ts'
import { Vehicle } from '../src/physics/vehicle.ts'
const meta = JSON.parse(readFileSync(new URL('../public/track/surface.json', import.meta.url), 'utf8'))
const buf = readFileSync(new URL('../public/track/surface.bin', import.meta.url))
const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
for (const H of [1 / 240, 1 / 120, 1 / 60]) {
  const v = new Vehicle(track); v.placeAt(300, 0, 60, 0)
  const ctl = { throttle: 0.6, brake: 0, steer: 0.0 } as any
  const N = Math.round(20 / H); const t0 = performance.now()
  let maxYaw = 0
  for (let i = 0; i < N; i++) { ctl.steer = 0.05 * Math.sin(i * H * 2); v.step(H, ctl); maxYaw = Math.max(maxYaw, Math.abs(v.angVel?.[1] ?? 0)) }
  console.log(`h=1/${Math.round(1 / H)} : ${((performance.now() - t0) / N * 1000).toFixed(1)} µs/pas, v ${v.speed.toFixed(1)} m/s, finite ${Number.isFinite(v.pos[0])}, s ${v.s.toFixed(0)}`)
}
