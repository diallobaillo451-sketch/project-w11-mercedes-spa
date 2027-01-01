import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {join} from 'node:path'
import {CIRCUITS} from '../src/core/circuit.ts'
import {TrackSurface} from '../src/track/surface.ts'
import {buildRacingLine,speedProfile} from '../src/track/racingLine.ts'
import {readCorners} from '../src/race/corners.ts'
import {brakingTargets,brakeReserve,referenceLine} from '../src/race/reference.ts'
import maps from '../src/race/guidance.json' with {type:'json'}

assert.deepEqual(Object.keys(maps).sort(),Object.keys(CIRCUITS).sort())
let telemetry=0, turns=0, margins=0
for(const {id,trackDir} of Object.values(CIRCUITS)){
  const map=maps[id]
  if('pace' in map) {
    telemetry++
    assert.equal(map.pace.length,map.pedals.length)
    assert.ok(map.pace.every((v,i)=>v===0?map.pedals[i]==='?':v>30 && v<380 && /[BFPL]/.test(map.pedals[i])))
  }
  const root=join(process.env.W11_ASSETS??'public',trackDir)
  const meta=JSON.parse(read(join(root,'surface.json'),'utf8')),raw=read(join(root,'surface.bin'))
  const t=new TrackSurface(meta,new Uint16Array(raw.buffer,raw.byteOffset,raw.length/2))
  const original=buildRacingLine(t,1600,1,id==='yas'?2:.95,id)
  const before=original.e.slice(), l=referenceLine(t,original)
  assert.ok(l.road,id)
  assert.deepEqual(original.e,before)
  assert.equal(referenceLine(t,l),l)
  const other={...original,venue:'unmapped'}
  assert.equal(referenceLine(t,other),other)
  const car={m:758,ClA:6,CdA:1.45,power:()=>740000}
  const v=speedProfile(t,l,car), wet=speedProfile(t,l,car,.68)
  const corners=readCorners(l),targets=brakingTargets(l,corners.turns,v)
  turns+=targets.length
  assert.ok(targets.length>=7,id)
  for(let i=0;i<t.N;i++){
    assert.ok(v[i]>0 && v[i]<=100 && wet[i]>0 && wet[i]<=100,id)
    assert.ok(l.e[i]>=-t.wl[i]-.01 && l.e[i]<=t.wr[i]+.01,id+' '+i)
    if(i%4)continue
    const target=targets[corners.next[i]],r={idx:i,v:v[i],prof:{v,car},fuel:12}
    const spare=brakeReserve(l,target,r,.95,.1,.05)
    assert.ok(spare>=0 && spare<=5)
    if(spare>0) {
      margins++
      assert.equal(brakeReserve(l,target,r,.95,.8,0),0)
      assert.equal(brakeReserve(l,target,r,.95,.1,.9),0)
      assert.ok(brakeReserve(l,target,{...r,defMoved:true},.95,.1,.05)<=spare)
    }
  }
}
assert.equal(telemetry,15)
assert.ok(margins>0)
console.log({telemetry,turns,margins})
