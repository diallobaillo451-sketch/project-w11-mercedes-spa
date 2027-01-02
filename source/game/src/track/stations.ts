import { newSample, type TrackSurface } from './surface.ts'
import faces from '../render/flagFaces.json' with {type:'json'}

/** Find the first rail on a cross-section, using the same segments as
 * collision detection. Ignore isolated props and the garage behind the rail. */
export function railAt(t:TrackSurface,s:number,side:number) {
  const c=t.centre(s), rx=-side*c.tz,rz=side*c.tx
  const edge=(side<0?t.wl:t.wr)[c.i],B=t.barriers
  let dist:number=Infinity
  if(B)for(let d:number=edge;d<Math.min(dist+2,46);d+=2){
    const range:[number,number]=B.cell(c.x+rx*d,c.z+rz*d)
    for(let j:number=range[0];j<range[1];j++){
      const n=B.idx[j], k=n*4
      // Shanghai's rails were exported as "object". Accept those only
      // along the continuous wall recorded in the track cross-section.
      const wall=(side<0?t.WL:t.WR)[c.i]
      const x=B.S[k]-c.x,z=B.S[k+1]-c.z,u=B.S[k+2]-B.S[k],v=B.S[k+3]-B.S[k+1]
      const den=rx*v-rz*u
      if(Math.abs(den)<1e-6)continue
      const q=(x*v-z*u)/den,f=(x*rz-z*rx)/den
      if(f>=0&&f<=1&&q>edge+.45&&q<dist&&(B.K[n]!==4||Math.abs(q-wall)<1.75))dist=q
    }
  }
  if(!Number.isFinite(dist))return null
  const x=c.x+dist*rx,z=c.z+dist*rz
  const sm=t.sample(x-rx*1.35,z-rz*1.35,c.i,newSample())
  if(Math.abs(sm.h-c.y)>4||sm.ny<.85)return null
  return {x,y:sm.h,z,rx,rz,yaw:Math.atan2(-c.tx-.4*rx,-c.tz-.4*rz)}
}

type Station={s:number,side:number,face?:number[]}
export function circuitStations(t:TrackSurface,id:string) {
  const L=t.length, n=Math.max(12,Math.round(L/230))
  const native=(faces as Record<string,number[][]>)[id]??[]
  const stations:Station[]=native.map(face=>{
    const sm=t.sample(face[0],face[2],Math.round(face[7]/t.ds),newSample())
    return {face,s:face[7],side:Math.sign(sm.d)||1}
  })
  for(let i=0;i<n;i++){
    const s=(i+.35)*L/n
    if(stations.some(p=>Math.abs(p.s-s)<145 || Math.abs(p.s-s)>L-145))continue
    stations.push({s,side:i%2?1:-1})
  }
  const booths=[],posts=[]
  for(const [k,p] of stations.sort((a,b)=>a.s-b.s).entries()){
    const s=p.s*6998.256/L
    posts.push({n:k+1,s,side:p.side})
    // Original marshal files use the Spa reference length.
    if(id==='spa')continue
    for(const delta of [0,-5,5,-12,12]){
      const r=railAt(t,p.s+delta,p.side)
      if(!r)continue
      const x=r.x+r.rx*.86,z=r.z+r.rz*.86
      const y=t.sample(x,z,t.centre(p.s+delta).i,newSample())
      if(y.type===6 || Math.abs(y.h-r.y)>1.25)continue
      booths.push({id:k+1,s,marshal_spots:[{pos:[x,y.type===7?r.y:y.h,z],yaw:r.yaw}]})
      break
    }
  }
  return {posts,booths,native}
}
