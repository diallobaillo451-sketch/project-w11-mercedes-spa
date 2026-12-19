import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {CIRCUITS} from '../src/core/circuit.ts'
import {TrackSurface} from '../src/track/surface.ts'
import {Game} from '../src/core/game.ts'

const dir = (process.env.W11_ASSETS ?? 'public') + '/' + CIRCUITS.spa.trackDir
const bin = readFileSync(dir+'surface.bin')
const surface = new TrackSurface(JSON.parse(readFileSync(dir+'surface.json','utf8')),
  new Uint16Array(bin.buffer,bin.byteOffset,bin.byteLength/2))
for (const laps of [3,10,20]) {
  const game = new Game(surface,'race')
  game.start('race')
  const field = game.startField({kind:'race',laps,player:'ham',seed:7})
  let film = 0
  field.wetness = () => film
  field.planRace()
  const bots = field.cars.filter(r=>!r.player)
  assert.equal(bots.length,19)
  for (const r of bots) {
    assert.equal(r.plan.length === 0,laps <= 10)
    if (laps > 10) continue
    r.mode = 'race'
    r.laps = laps - 2
    r.tyre.age = r.laps
    film = 0
    field['lapPlan'](r)
    assert.equal(r.wantPit,null)
    r.tyre.punct = 1
    field['lapPlan'](r)
    assert.equal(r.wantPit,'dégâts')
    r.tyre.punct = 0
    r.wantPit = null
    film = .58
    field['lapPlan'](r)
    assert.equal(r.wantPit,'pluie')
  }
  console.log('Spa',laps,'laps',bots.length,'plans OK')
}
