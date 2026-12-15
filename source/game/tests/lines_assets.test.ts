import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CIRCUITS } from '../src/core/circuit.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
for (const c of Object.values(CIRCUITS)) {
  const dir = resolve(process.env.W11_ASSETS ?? 'public', c.trackDir)
  const meta = JSON.parse(readFileSync(resolve(dir, 'surface.json'), 'utf8'))
  const buf = readFileSync(resolve(dir, 'surface.bin'))
  const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
  const line = buildRacingLine(track, 1600, .92, c.id === 'yas' ? 2 : .95)
  let over = 0
  for (let i = 0; i < line.N; i++) {
    assert.ok(Number.isFinite(line.e[i]) && Number.isFinite(line.v[i]) && line.v[i] > 0)
    over = Math.max(over, line.e[i] - track.wr[i], -line.e[i] - track.wl[i])
  }
  console.log(c.id, line.N, over)
  assert.ok(over < .001)
}
