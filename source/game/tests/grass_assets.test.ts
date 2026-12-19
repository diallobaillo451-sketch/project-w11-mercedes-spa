import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Grass } from '../src/render/grass.ts'
import { TrackSurface } from '../src/track/surface.ts'

const assets = process.env.W11_ASSETS
  ? pathToFileURL(resolve(process.env.W11_ASSETS) + '/')
  : new URL('../public/', import.meta.url)
for (const name of readdirSync(assets)
  .filter((n) => /^track($|_)/.test(n))
  .sort()) {
  const dir = new URL(name + '/', assets)
  if (!existsSync(new URL('surface.json', dir))) continue
  const meta = JSON.parse(readFileSync(new URL('surface.json', dir), 'utf8'))
  const bin = readFileSync(new URL('surface.bin', dir))
  const track = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.length / 2))
  if (name !== 'track_silverstone' && !existsSync(new URL('grassmask.bin', dir))) {
    console.log('SKIP missing mask', name)
    continue
  }
  const mask =
    name === 'track_silverstone' ? null : Uint8Array.from(readFileSync(new URL('grassmask.bin', dir))).buffer
  const normal = new Grass(track, mask, 1, 14000)
  const ultra = new Grass(track, mask, 1.6, 28000, 42)
  assert.ok(ultra.n >= normal.n)
  assert.ok(ultra.all.every(Number.isFinite))
  const radius = Math.ceil(42 / track.ds) + 2
  let peak = 0
  for (let i = 0; i < track.N; i++) {
    const end = i + radius * 2 + 1
    peak = Math.max(peak, ultra.start[end % track.N] + (end >= track.N ? ultra.n : 0) - ultra.start[i])
  }
  console.log(name, normal.n, ultra.n, peak)
  assert.ok(peak <= ultra.cap)
}
