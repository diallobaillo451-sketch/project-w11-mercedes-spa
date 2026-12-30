import type { RaceSim } from './sim.ts'

/** Match RaceSim.advance(1) exactly but yield during long classifications.
 * The player can be a whole lap ahead of the last running car. */
export async function settleField(field:RaceSim,current:()=>boolean,
    yieldFrame:()=>Promise<void>=()=>new Promise(resolve=>setTimeout(resolve,0)),
    now:()=>number=()=>performance.now()){
  if(!current())return false
  const race=field.kind==='race'
  const seconds=race?600:2000
  let deadline=now()+8
  for(let second=0;second<seconds;second++){
    if(race?field.ctrl.phase!=='chequered':field.t>=field.sessionLen+100)break
    for(let i=0;i<60;i++){
      field.step(1/60)
      if(now()>=deadline){
        await yieldFrame()
        if(!current())return false
        deadline=now()+8
      }
    }
  }
  return current()
}
