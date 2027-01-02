import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CIRCUITS } from '../src/core/circuit.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { readCorners } from '../src/race/corners.ts'
for (const c of Object.values(CIRCUITS)) {
  const dir = resolve(process.env.W11_ASSETS ?? 'public', c.trackDir)
  const meta = JSON.parse(readFileSync(resolve(dir, 'surface.json'), 'utf8'))
  const buf = readFileSync(resolve(dir, 'surface.bin'))
  const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2), true, c.id)
  const line = buildRacingLine(track, 1600, .92, c.id === 'yas' ? 2 : .95, c.id)
  assert.equal(line.venue,c.id)
  const {turns,next,release,bias}=readCorners(line)
  assert.ok(turns.length>=6,c.id+' turns')
  assert.equal(new Set(turns.map(t=>t.direction)).size,2)
  for(let i=0;i<line.N;i++){
    const t=turns[next[i]]
    assert.equal(t,turns.find(t=>t.apex>=i)??turns[0],c.id+' '+i)
    assert.ok(Math.abs(bias[i])<=1 && release[i]>=0 && release[i]<=1)
  }
  // The asymmetric Silverstone bake spans -45 to +105 metres. Scanning
  // from its midpoint would misclassify the road through the fast complex.
  if(c.id==='silverstone')for(const s of [2900,3000,3079]){
    const i=Math.round(s/track.ds)
    assert.ok(track.wlR[i]>6 && track.wrR[i]>6)
  }
  let over = 0
  for (let i = 0; i < line.N; i++) {
    assert.ok(Number.isFinite(line.e[i]) && Number.isFinite(line.v[i]) && line.v[i] > 0)
    const s=i*track.ds,clearance=Math.min(track.wr[i]-line.e[i],track.wl[i]+line.e[i])
    if(c.id==='spa' && s>845 && s<1240)assert.ok(clearance>=1.179,'Spa '+s)
    if(c.id==='monza' && s>=145 && s<=430)assert.ok(clearance>=1.899,'Monza '+s)
    over = Math.max(over, line.e[i] - track.wr[i], -line.e[i] - track.wl[i])
  }
  console.log(c.id, line.N, over,turns.length)
  assert.ok(over < .001)
}
