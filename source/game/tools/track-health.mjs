/** W11_ASSETS=/path/to/pages node tools/track-health.mjs [circuit ...]
 * Measure discrete changes of grade in world space, not slope (a smooth
 * descent is not a bump). Test actual wheel tracks through pit lane. */
import { readFileSync as read } from 'node:fs'
import assert from 'node:assert/strict'
import { CIRCUITS } from '../src/core/circuit.ts'
import { TrackSurface, newSample } from '../src/track/surface.ts'
import { Barriers, cleanTrackBarriers } from '../src/track/barriers.ts'
import { circuitStations,railAt } from '../src/track/stations.ts'
import { Pitlane } from '../src/track/pitlane.ts'
const J=p=>JSON.parse(read(p))
function road(t){
  let count=0,max=0,where=[]
  const {N,ND,DS,D0,H,T,cy}=t
  for(let i=0;i<N;i++){
    const a=(i+N-1)%N,b=(i+1)%N
    for(let j=1;j<ND-1;j++){
      const d=D0+j*DS,k=i*ND+j
      if(T[k]<1||T[k]>3||Math.abs(d)>Math.min(9,(d<0?t.wl[i]:t.wr[i])+1.25))continue
      const v=Math.max(Math.abs(H[a*ND+j]+H[b*ND+j]-2*H[k]+cy[a]+cy[b]-2*cy[i]),Math.abs(H[k-1]+H[k+1]-2*H[k]))
      if(v>.042)count++
      if(v>max){max=v;where=[i,d]}
    }
  }
  return {count,mm:Math.round(max*1000),where}
}
function pit(t,pit,id){
  const sm=newSample()
  let count=0,max=0,idx=0
  for(const d of [-.82,.82,0]){
    let hint=-1
    const h=[]
    // Sample every half metre along the actual pit centreline.
    const last=id==='yas'?Math.min(pit.iOut,240):pit.n-1
    for(let s=0,k=1;s<pit.cum[last];s+=.5){
      while(k<last && pit.cum[k]<s)k++
      // A steering axle rotates continuously. Using each polyline edge's
      // direction teleports the wheel sideways at a junction.
      const point=(axis,station)=>{
        let i=k
        while(i>1 && pit.cum[i-1]>station)i--
        while(i<last && pit.cum[i]<station)i++
        const f=Math.min(1,Math.max(0,(station-pit.cum[i-1])/(pit.cum[i]-pit.cum[i-1]||1)))
        return axis[i-1]+f*(axis[i]-axis[i-1])
      }
      const dx=point(pit.x,s+1.8)-point(pit.x,s-1.8)
      const dz=point(pit.z,s+1.8)-point(pit.z,s-1.8)
      const len=Math.hypot(dx,dz)||1
      t.sample(point(pit.x,s)-d*dz/len,point(pit.z,s)+d*dx/len,hint,sm)
      hint=sm.i
      const n=h.length
      if(n>1){
        const v=Math.abs(sm.h-2*h[n-1]+h[n-2])
        if(v>.025)count++
        if(v>max){max=v;idx=k}
      }
      h.push(sm.h)
    }
  }
  return {count,mm:Math.round(max*1000),idx}
}
const sums=[0,0,0,0]
for(const c of Object.values(CIRCUITS)){
  if(process.argv.length>2 && !process.argv.slice(2).includes(c.id))continue
  const root=(process.env.W11_ASSETS??'public')+'/'+c.trackDir
  const m=J(root+'surface.json'),p=J(root+'pitlane.json'),lane=new Pitlane(p,c.pit)
  const data=read(root+'surface.bin'),grid=new Uint16Array(data.buffer,data.byteOffset,data.length/2)
  const old=new TrackSurface(m,grid,false)
  const a=road(old),b=pit(old,lane,c.id)
  const t=new TrackSurface(m,grid,true,c.id)
  if(c.id!=='yas')t.fitPit(p)
  t.barriers=new Barriers(read(root+'barriers.bin').buffer)
  if(c.id==='barcelona')cleanTrackBarriers(t.barriers,t)
  const net=circuitStations(t,c.id)
  const board=['nurburgring','barcelona'].includes(c.id)||[65,110,18,-65,-105].some(s=>railAt(t,s,-lane.workSign))
  const r=road(t),q=pit(t,lane,c.id)
  console.log(c.id,'road',a.count,r.count,r.mm,r.where.join('/'),'pit',b.count,q.count,q.mm,q.idx,'crew',net.booths.length,'board',!!board)
  ;[a.count,r.count,b.count,q.count].forEach((v,i)=>sums[i]+=v)
  assert.ok(t.H.every(Number.isFinite))
  assert.ok(board)
  assert.ok(net.booths.length||c.id==='spa')
  if(c.id==='redbull')assert.ok(t.T.filter(k=>k===2).length>old.T.filter(k=>k===2).length)
  if(c.id==='interlagos')assert.ok(Math.abs(t.H[3127*t.ND+180])<.13)
  if(r.count>a.count||q.count>b.count)process.exitCode=1
}
console.log('Totals (road before/after, pit before/after)',sums)
