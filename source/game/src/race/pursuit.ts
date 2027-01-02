import { ramp } from '../physics/powertrain.ts'

export const LAUNCH_SECONDS=5.5, GRID_MERGE=14, GRID_END=GRID_MERGE+5
const BOX_HOLD=2.2

// Keep both columns through the standing start. When the physics budget
// splits the grid, introduce tracking feedback over the whole merge.
export function mixedGridTracking(age:number){
  return Math.max(0,Math.min(1,(age-BOX_HOLD)/(GRID_END-BOX_HOLD)))
}

// Ramener le couloir de l'adversaire à notre abscisse. Sans cette
// correction, une IA suit la corde du virage suivant 20 m trop tôt.
// À hauteur de l'autre voiture c'est sa position réelle qui prime.
export function passingLane(leadD:number, here:number, there:number, gap:number, length:number) {
  return leadD + (here - there) * ramp(gap, length, 20)
}

/** The planner and the physical driver share one distance budget. Speeds are
 * m/s, gaps centre-to-centre. During launch the car in front is accelerating,
 * so a constant-speed forecast should not close the throttle in every row. */
export function trafficLimit(speed:number,lead:number,gap:number,skill:number,wet:number,opening:boolean) {
  const net=gap-5.6
  // Réserve de réaction supplémentaire lorsque les deux voitures se suivent
  // à haute vitesse. Une voiture décalée peut toujours sortir de l'aspiration.
  const headway=.152-.07*skill+.085*wet + (opening ? 0 : .065*Math.min(1,Math.max(0,(speed-38)/30)))
  const margin=1.45-.48*skill+.6*wet
  const closing=Math.max(0,speed-lead)
  const space=net-margin-speed*headway
  const a=(13+.18*speed)*(1-.38*wet)
  const launch=opening && lead>=speed-.7 && lead<55 && net>margin+1
  const forecast=launch ? Math.min(3.2,(net-margin)*.6) : 0
  // Use braking distance when closing, a damped recovery when inside
  // the headway. Leave the leading car room to pull a queue out of a hairpin.
  const ceiling=Math.sqrt(lead*lead+2*a*Math.max(0,space))
  const catchUp=lead+Math.max(0,space)*(.9+.42*skill)
  if(net<.35)return Math.max(0,lead-2)
  if(space<0)return Math.max(0,lead+forecast+Math.max(-.32*lead,space*(closing>.8?1.3:.68)))
  return Math.min(ceiling,catchUp)+forecast
}

/** Each row follows the same pair of corridors. Fade from the actual
 * start boxes to parallel paths through T1, then back to the optimum line. */
export function launchLine(line:number,left:number,right:number,box:number,side:number,elapsed:number,mergeAt=GRID_MERGE) {
  const blend=Math.max(0,Math.min(1,(elapsed-BOX_HOLD)/3.2))
  const join=Math.max(0,Math.min(1,(elapsed-mergeAt)/(mergeAt<GRID_MERGE?4:5)))
  const width=Math.min(1.58,.44*Math.max(0,Math.min(left,right)))
  const middle=Math.max(-left+width,Math.min(right-width,line*.82))
  const path=middle+side*width
  const toLane=box+(path-box)*blend*blend*(3-2*blend)
  return toLane+(line-toLane)*join*join*(3-2*join)
}
