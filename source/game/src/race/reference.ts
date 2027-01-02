import maps from './guidance.json' with { type: 'json' }
import { Pedal } from '../track/racingLine.ts'
import { W11 } from '../physics/params.ts'
import type { Turn } from './corners.ts'
import type { Racer } from './sim.ts'
import type { RacingLine } from '../track/racingLine.ts'
import type { TrackSurface, SurfaceSample } from '../track/surface.ts'

// Game station, not FIA distance. Signed offsets in cm at ~4 m intervals.
// The telemetry channel uses ~10 m intervals and 0/? means no reliable fix.
interface Reference {
  length:number
  offset:number[]
  pace?:number[]
  pedals?:string
}
const tracks: Record<string,Reference> = maps
const clamp = (x:number,lo:number,hi:number) => Math.min(hi,Math.max(lo,x))
function catmull(a:number[], u:number) {
  const n=a.length, i=Math.floor(u), t=u-i
  const p=a[(i+n-1)%n], q=a[i], r=a[(i+1)%n], s=a[(i+2)%n]
  return q+.5*t*(r-p+t*(2*p-5*q+4*r-s+t*(3*(q-r)+s-p)))
}

// Retain the hand-checked escape-road, sausage kerb and pit exit constraints.
function fitWeight(id:string,s:number,L:number) {
  let w = .82
  if(id==='spa' || id==='silverstone' || id==='monza' || id==='redbull') w=.42
  const protect=(a:number,b:number) => w*clamp(Math.max(a-s,s-b)/55,0,1)
  switch(id) {
    // Keep both columns clear through the Mercedes Arena hairpin. A solo
    // qualifying line crosses the full width under braking here.
    case 'nurburgring': return Math.max(.33,protect(680,945))
    case 'spa': return protect(830,1250)
    case 'monza': return Math.min(protect(0,745),protect(L-130,L))
    // Keep the tighter Villeneuve entry. The second apex drops away
    // beyond the right kerb, with grass immediately outside the exit.
    case 'imola': return Math.min(protect(1220,1550),protect(2700,2850))
    case 'redbull': return Math.min(protect(1090,1225),protect(3220,3600))
    case 'barcelona': return protect(3300,3520)
    default: return w
  }
}

/** Separate immutable input to the AI. Player aids keep their original line. */
export function referenceLine(t:TrackSurface,line:RacingLine):RacingLine {
  const {N,ds}=line, id=line.venue??'', ref=tracks[id]
  if(!ref || Math.abs(ref.length-t.length)>.05 || N!==t.N || line.road) return line
  const x=new Float64Array(N), z=new Float64Array(N), e=new Float64Array(N), k=new Float64Array(N)
  const grade=new Float32Array(N), bank=new Float32Array(N), pace=new Float32Array(N)
  const pedal=new Uint8Array(N), normal={} as SurfaceSample
  const span=Math.max(1,Math.round(12/ds))
  for(let i=0;i<N;i++) {
    const w=fitWeight(id,i*ds,t.length)
    const margin=id==='yas'?1.9:1.15
    const left=Math.max(.3,Math.min(t.wlR[i],t.wl[i])-margin)
    const right=Math.max(.3,Math.min(t.wrR[i],t.wr[i])-margin)
    const d=clamp(.01*catmull(ref.offset,i*ref.offset.length/N),-left,right)
    e[i]=line.e[i]+(d-line.e[i])*w
    x[i]=t.cx[i]-t.tz[i]*e[i]
    z[i]=t.cz[i]+t.tx[i]*e[i]
    grade[i]=clamp((t.cy[(i+span)%N]-t.cy[(i+N-span)%N])/(2*span*ds),-.16,.16)
    t.sample(x[i],z[i],i,normal)
    bank[i]=clamp(normal.nz*t.tx[i]-normal.nx*t.tz[i],-.09,.09)
    if(ref.pace && ref.pedals) {
      const m=ref.pace.length, u=i*m/N, a=Math.floor(u), b=(a+1)%m
      if(ref.pace[a] && ref.pace[b]) {
        pace[i]=(ref.pace[a]+(ref.pace[b]-ref.pace[a])*(u-a))/3.6
        pedal[i]=ref.pedals.charCodeAt(Math.round(u)%m)
      }
    }
  }
  // Signed Menger curvature over a wheelbase-scale arc. Average only the
  // measurement, never move a steering target across the road boundary.
  const h=Math.round(8/ds), r=Math.round(4/ds)
  const raw=new Float64Array(N), roll=new Float32Array(N)
  for(let i=0;i<N;i++) {
    const a=(i+N-h)%N,b=(i+h)%N
    const u=x[i]-x[a],v=z[i]-z[a],p=x[b]-x[i],q=z[b]-z[i]
    raw[i]=2*(u*q-v*p)/Math.max(1e-6,Math.hypot(u,v)*Math.hypot(p,q)*Math.hypot(u+p,v+q))
  }
  for(let i=0;i<N;i++) {
    let sum=0,tilt=0
    for(let j=-r;j<=r;j++){const a=(i+j+N)%N;sum+=raw[a];tilt+=bank[a]}
    // Avoid reintroducing a spurious kink at 740 m on the GP layout.
    const w=id==='nurburgring'?1:clamp(fitWeight(id,i*ds,t.length)*1.6,0,1)
    k[i]=line.k[i]+w*(sum/(2*r+1)-line.k[i])
    roll[i]=tilt/(2*r+1)*Math.sign(k[i])
  }
  return {...line,x,z,e,k,road:{grade,roll,pace,pedal}}
}

/** Find the slow point of each bend once, including decreasing-radius
 * corners where the geometric apex and the minimum speed are far apart. */
export function brakingTargets(line:RacingLine,turns:Turn[],profile:Float64Array) {
  const {N,ds}=line
  return turns.map(turn=>{
    let target=turn.apex
    const before=Math.min((turn.apex+N-turn.entry)%N,Math.round(40/ds))
    const after=Math.min((turn.exit+N-turn.apex)%N,Math.round(40/ds))
    for(let d=-before;d<=after;d++) {
      const j=(turn.apex+N+d)%N
      if(profile[j]<profile[target])target=j
    }
    return target
  })
}

/** How much preview can be returned to a driver already alongside?
 * Integrate v² over the braking zone in short steps. Include the falling
 * aero load, slope, combined grip and reaction distance. No added grip. */
export function brakeReserve(line:RacingLine,target:number|undefined,r:Racer,
                             skill:number,wear:number,wash:number) {
  const {road,N,ds}=line, car=r.prof.car, i=r.idx, v=r.v
  if(!car || !road || target===undefined || v<38 || skill<=0 || wear>.72 || wash>.45) return 0
  const distance=(target+N-i)%N*ds
  if(distance<24 || distance>210 || road.pedal[i]===Pedal.brake || v*v*Math.abs(line.k[i])>9) return 0
  const goal=Math.min(r.prof.v[target],road.pace[target]||Infinity)
  if(goal>=v-7)return 0
  const mass=car.m-12+r.fuel, step=(v*v-goal*goal)*.25
  let required=0
  for(let n=0;n<4;n++){
    const j=(i+Math.round((n+.5)*distance/(4*ds)))%N
    const v2=v*v-(n+.5)*step, pressure=.5*W11.rho*v2/mass
    const grip=(9.81*(W11.profileMuM+road.roll[j])+pressure*car.ClA*W11.profileMuA*(1-.24*wash))*(1-.13*wear)
    const lat=v2*line.k[j]
    if(Math.abs(lat)>=grip)return 0
    const dec=.93*W11.tyre.muX/.78*Math.sqrt(grip*grip-lat*lat)+pressure*car.CdA+9.81*road.grade[j]
    required+=step/(2*Math.max(1,dec))
  }
  const spare=distance-required-v*(.09+.05*(1-skill))-3
  return clamp(spare,0,(r.defMoved?3:5)*skill*(1-wear)*(1-wash))
}
