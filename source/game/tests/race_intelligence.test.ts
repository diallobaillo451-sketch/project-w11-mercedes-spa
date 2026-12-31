import assert from 'node:assert/strict'
import { RaceIntelligence, duelScore, serviceScore } from '../src/race/intelligence.ts'
import type { Racer, RaceSim } from '../src/race/sim.ts'

// Independent dot products from the offline feature matrix (rounded export).
const near = (x: number, ref: number) => assert.ok(Math.abs(x - ref) < 1e-8, String(x))
near(duelScore('spa', .42, .84, 6, true, false), .408665693116275)
near(duelScore('magnycours', .6, 9, 0, false, true), .09641684075781572)
near(serviceScore('S', 15, true, 20, 50), .17599005141104318)
near(serviceScore('H', 20, false, 35, 50), .017729566879101325)
assert.ok(duelScore('spa', .3, 1, 0, false, false) > duelScore('spa', .3, 1, 0, true, false))
assert.equal(duelScore('spa', .3, 8, 30, true, false), duelScore('spa', .3, 2, 20, true, false))

function field() {
  const advice = new RaceIntelligence()
  const cars = [0, 1, 2].map(i => ({
    mode: 'race', i, player: i === 1, laps: 6, dist: 6020 - 10 * i, stops: 0,
    lapT0: [596, 600, 600.31][i], last: 102 - i, tyre: { c: 'S', age: 6 },
  } as Racer))
  const sim = { kind: 'race', laps: 20, cars, difficulty: 110, line: {venue: 'spa'}, pit: {},
    ctrl: { phase: 'racing', sc: { active: false }, yellowAt: () => '' }, wetness: () => 0 } as unknown as RaceSim
  const cross = () => { for (const r of cars) advice.atLine(sim, r) }
  return { sim, advice, cross, front: cars[1], bot: cars[2], other: cars[0] }
}
{
  const { sim, advice, cross, bot, front, other } = field()
  cross()
  assert.equal(advice.stats.duels, 1)
  assert.ok(advice.intent(sim, bot, front) > 0)
  assert.equal(advice.intent(sim, bot, other), 0)
  assert.equal(advice.duels[front.i], undefined)
  assert.equal(advice.pitAllowance(sim, front), 0)
  const seconds = advice.pitAllowance(sim, bot)
  assert.ok(seconds > 0 && seconds <= .55)
  advice.applied(bot); advice.applied(bot)
  assert.equal(advice.stats.adjusted, 1)
  bot.laps++
  assert.equal(advice.intent(sim, bot, front), 0)
  assert.equal(advice.pitAllowance(sim, bot), 0)
}
for (const disable of [
  (s: RaceSim) => { s.ctrl.sc.active = true },
  (s: RaceSim) => { s.ctrl.red = true },
  (s: RaceSim) => { s.ctrl.vsc = true },
  (s: RaceSim) => { s.ctrl.yellowAt = () => 'double' },
  (s: RaceSim) => { s.ctrl.restartHold = true },
  (s: RaceSim) => { s.wetness = () => .5 },
  (s: RaceSim) => { s.cars[2].tyre.c = 'W' },
  (s: RaceSim) => { s.cars[2].wantPit = 'dégâts' },
  (s: RaceSim) => { s.cars[2].inPit = true },
  (s: RaceSim) => { s.kind = 'qualifying' },
]) {
  const { sim, advice, cross, bot, front } = field()
  cross(); disable(sim)
  assert.equal(advice.intent(sim, bot, front), 0)
  assert.equal(advice.pitAllowance(sim, bot), 0)
  cross()
  assert.equal(advice.duels[bot.i], undefined)
}
for (const change of [
  (s: RaceSim) => { s.cars[1].laps-- },
  (s: RaceSim) => { s.cars[1].lapT0 -= 3 },
  (s: RaceSim) => { s.cars[1].last = NaN },
  (s: RaceSim) => { s.cars[1].wantPit = 'météo' },
  (s: RaceSim) => { s.difficulty = 55 },
]) {
  const {sim, cross, advice, bot} = field()
  change(sim); cross()
  assert.equal(advice.duels[bot.i], undefined)
}
{
  const {sim, cross, advice, bot} = field()
  Object.assign(sim, {laps: 10, shortRace: true})
  cross()
  assert.equal(advice.pitAllowance(sim, bot), 0)
  advice.enabled = false
  cross()
  assert.equal(advice.duels[bot.i], undefined)
}
console.log('ML race advice OK')
