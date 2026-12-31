import { GRID_END, launchLine, mixedGridTracking, passingLane, trafficLimit } from '../src/race/pursuit.ts'
import assert from 'node:assert/strict'
import { aiDifficultyTuning } from '../src/race/ai-difficulty.ts'

const novice = aiDifficultyTuning(40)
const standard = aiDifficultyTuning(85)
const expert = aiDifficultyTuning(100)

assert.equal(novice.value, 40)
assert.equal(expert.value, 100)
assert.ok(novice.pace < standard.pace && standard.pace < expert.pace, 'pace must rise with difficulty')
assert.ok(novice.overtakeMargin > standard.overtakeMargin && standard.overtakeMargin > expert.overtakeMargin,
  'stronger drivers should need less speed advantage to attempt a safe pass')
assert.ok(novice.attackDuration < standard.attackDuration && standard.attackDuration < expert.attackDuration,
  'attack commitment must rise with difficulty')
assert.ok(novice.mistakeMultiplier > standard.mistakeMultiplier && standard.mistakeMultiplier > expert.mistakeMultiplier,
  'mistake frequency must fall with difficulty')
assert.ok(novice.strategyAggression < standard.strategyAggression && standard.strategyAggression < expert.strategyAggression,
  'strategy aggression must rise with difficulty')
assert.ok(novice.strategyMargin > standard.strategyMargin && standard.strategyMargin > expert.strategyMargin,
  'stronger strategists should accept smaller expected pit-stop gains')
assert.equal(aiDifficultyTuning(-5).value, 40, 'lower values must clamp to the menu minimum')
assert.equal(aiDifficultyTuning(500).value, 110, 'higher values must clamp to the menu maximum')
assert.equal(aiDifficultyTuning(Number.NaN).value, 110, 'invalid values must use the default setting')
assert.ok(expert.pace <= 1.03 && expert.mistakeMultiplier >= 0.5, 'expert tuning must stay inside safe bounds')
console.log('AI difficulty tests passed: pace, tactics, strategy, mistakes, and bounds')
import { DRIVING, SPA_GRID } from '../src/race/data.ts'
assert.deepEqual(Object.keys(DRIVING).sort(),[...SPA_GRID].sort())
assert.equal(new Set(Object.values(DRIVING).map(d=>d.apex)).size,20)
for(const style of Object.values(DRIVING)){
  assert.ok(Math.abs(style.apex)<=.6 && style.pickup>0 && style.pickup<=1)
}
assert.ok(aiDifficultyTuning(110).attackDuration > expert.attackDuration)
assert.ok(aiDifficultyTuning(110).overtakeMargin < expert.overtakeMargin)
assert.equal(aiDifficultyTuning(110).pace,expert.pace)

assert.ok(aiDifficultyTuning(110).racecraft>expert.racecraft)
for(const edge of [4,6,9])for(const line of [-3,0,3]) {
  const pos=(dir:number,t:number)=>launchLine(line,edge,edge,dir*2.7,dir,t)
  assert.equal(pos(1,0),2.7)
  assert.ok(Math.abs(pos(-1,19)-line)<1e-6)
  for(let t=0;t<=14;t+=.25) {
    assert.ok(pos(1,t)-pos(-1,t)>2.4)
    assert.ok(Math.abs(pos(-1,t))<=edge && Math.abs(pos(1,t))<=edge)
  }
}
assert.ok(trafficLimit(24,25,12,1,0,true)>25)
assert.equal(mixedGridTracking(2.2),0)
assert.equal(mixedGridTracking(GRID_END),1)
for(let age=0;age<GRID_END+1;age+=.1){
  const step=mixedGridTracking(age+.1)-mixedGridTracking(age)
  assert.ok(step>=0 && step<.006)
}
// Chicane à deux cordes opposées. Le rival est un mètre à droite de sa ligne.
assert.equal(passingLane(-3,4,-4,25,5.6),5)
assert.equal(passingLane(-3,4,-4,5,5.6),-3)
assert.equal(passingLane(-3,0,0,25,5.6),-3)
for(let gap=5;gap<20;gap+=.1) {
  const delta = passingLane(-3,4,-4,gap+.1,5.6) - passingLane(-3,4,-4,gap,5.6)
  assert.ok(delta >= 0 && delta < .1)
}
assert.ok(trafficLimit(61,41,20,1,0,false)<52)
assert.ok(trafficLimit(0,0,5.7,1,0,true)===0)
assert.ok(trafficLimit(70,50,24,1,1,false)<trafficLimit(70,50,24,1,0,false))
assert.ok(trafficLimit(45,45,11,1,0,false)>trafficLimit(45,45,11,0,0,false))
