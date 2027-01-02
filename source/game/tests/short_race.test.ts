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
  // An approaching car on the preceding side of the timing line
  // must delay an automatic recovery just beyond the line.
  const probe=new Game(surface,'race')
  probe.start('race')
  const f=probe.startField({kind:'race',laps,player:'ham',seed:7})
  probe.car.s=2
  for(const other of f.cars)if(!other.player)other.mode='garage'
  const rival=f.cars.find(other=>!other.player)!
  rival.mode='race';rival.s=f.L-55;rival.v=75
  assert.equal(probe['rejoinClear'](),false)
  rival.s=20
  assert.equal(probe['rejoinClear'](),true)
  f.player.out='Accident'
  assert.equal(probe['rejoinClear'](),false)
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
