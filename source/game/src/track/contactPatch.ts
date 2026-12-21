import type { TrackSurface, SurfaceSample } from './surface.ts'
import type { PitlaneData } from './pitlane.ts'

const limit = (x: number, a: number) => Math.min(a, Math.max(-a, x))
const fade = (x: number) => { x = Math.max(0, Math.min(1, x)); return x*x*(3-2*x) }

/** The bake stores heights relative to a different datum on each row. Work in
 * world Y, including across the lap seam. Never feed an outer wall into the
 * running surface. Keep the crown, banking and broad crests. */
export function conditionRoad(t: TrackSurface, tmp: Float32Array) {
  const { N, ND, D0, DS, H, T, cy } = t
  const mid = Math.round(-D0 / DS)
  if (N < 10 || mid < 3 || mid >= ND - 3) return
  const width = Math.min(mid - 1, ND - mid - 2, Math.ceil(17 / DS))
  // Detect a bad centre probe before extrapolating laterally (e.g. the
  // half-metre modelling cube embedded in the Interlagos lane marking).
  for(let i=0;i<N;i++) {
    const k=i*ND+mid
    const a=H[(i+N-1)%N*ND+mid]+cy[(i+N-1)%N]-cy[i]
    const b=H[(i+1)%N*ND+mid]+cy[(i+1)%N]-cy[i]
    if(Math.abs(H[k]-.5*(a+b))>.12 && Math.abs(a-b)<.35 &&
       Math.abs(H[k]-.5*(H[k-3]+H[k+3]))>.1) H[k]=.5*(a+b)
  }
  const stride=2*width+1
  const origin=new Float32Array(stride*N)
  for (let i=0; i<N; i++) {
    const k=i*ND+mid
    origin.set(H.subarray(k-width,k+width+1),i*stride)
    for (let side=-1; side<=1; side+=2) {
      let slope=0, h=H[k]
      for (let j=1; j<=width; j++) {
        const q=k+side*j
        let delta=H[q]-h
        // At a raised kerb the ray can slip through a one- or two-cell
        // seam. Bridge the missing bed to the next valid pavement sample
        // before limiting rise. Never bridge to an object or across a wall.
        if(delta<-.12 && j+2<=width){
          for(let gap=1;gap<=2;gap++){
            const to=q+side*gap, step=H[to]-h
            if(T[to]>0&&T[to]<=3&&Math.abs(step)<.21){
              delta=step/(gap+1)
              break
            }
          }
        }
        const rise=T[q]===2 || T[q-side]===2 ? .22 : .14
        // Ignore the top of a barrier, including multi-cell plateaus.
        h += Math.abs(delta) > .21 ? slope : limit(delta,rise*DS)
        slope=limit(.72*slope+.28*(h-H[q-side]),.085*DS)
        H[q]=h
      }
    }
  }
  for (let pass=0; pass<3; pass++) {
    for(let i=0;i<N;i++) {
      const row=i*ND+mid, prev=(i+N-1)%N, next=(i+1)%N
      const a=prev*ND+mid,b=next*ND+mid,dy=cy[prev]+cy[next]-2*cy[i]
      for(let j=-width;j<=width;j++){
        const k=row+j
        tmp[k]=H[k]+.25*(dy+H[a+j]+H[b+j]-2*H[k])
      }
    }
    for(let i=0;i<N;i++) {
      const row=i*ND+mid
      for(let j=-width+1;j<width;j++) {
        const k=row+j
        H[k]=(tmp[k-1]+2*tmp[k]+tmp[k+1])*.25
      }
    }
  }
  for(let i=0;i<N;i++){
    const row=i*ND+mid
    let l=0,r=0
    for(let k=-3;k<=3;k++){
      const n=(i+k+N)%N
      l=Math.max(l,t.wl[n]);r=Math.max(r,t.wr[n])
    }
    for(let j=-width;j<=width;j++){
      const reach=Math.min((j<0?l:r)+1.75, (width-9)*DS)
      const w=fade((Math.abs(j)*DS-reach)/2)
      H[row+j]+=w*(origin[i*stride+width+j]-H[row+j])
    }
  }
}

/** World space pit ribbon. A lateral track coordinate can jump at a hairpin
 * or run past the end of the grid. Fit the fast lane and its crossfall from
 * five probes, rejecting stray hits on the garage and pit wall. */
export class PitContact {
  private bins=new Map<number,number[]>()
  private y: Float64Array
  private bank: Float64Array
  private p: PitlaneData
  private x0=Infinity; private x1=-Infinity; private z0=Infinity; private z1=-Infinity
  constructor(track: TrackSurface, p: PitlaneData, sm: SurfaceSample){
    this.p=p
    const {x,z}=p,n=x.length
    this.y=new Float64Array(n); this.bank=new Float64Array(n)
    const probe=new Float64Array(5)
    let hint=-1
    for(let i=0;i<n;i++) {
      const a=Math.max(0,i-1),b=Math.min(n-1,i+1)
      const dx=x[b]-x[a],dz=z[b]-z[a],len=Math.hypot(dx,dz)||1
      for(let j=0;j<5;j++) {
        const d=(j-2)*.55
        track.sample(x[i]-dz*d/len,z[i]+dx*d/len,hint,sm)
        hint=sm.i; probe[j]=sm.h
      }
      this.bank[i]=limit((probe[4]-probe[0])/2.2,.045)
      this.y[i]=probe.sort()[2]
      this.x0=Math.min(this.x0,x[i]-6);this.x1=Math.max(this.x1,x[i]+6)
      this.z0=Math.min(this.z0,z[i]-6);this.z1=Math.max(this.z1,z[i]+6)
      if(i===a)continue
      for(let u=Math.floor((Math.min(x[i],x[a])-6)/8);u<=Math.floor((Math.max(x[i],x[a])+6)/8);u++)
        for(let v=Math.floor((Math.min(z[i],z[a])-6)/8);v<=Math.floor((Math.max(z[i],z[a])+6)/8);v++){
          const key=u*65536+v
          let bin=this.bins.get(key)
          if(!bin)this.bins.set(key,bin=[])
          bin.push(a)
        }
    }
    const tmp=new Float64Array(n)
    for(const values of [this.y,this.bank]){
      for(let pass=0;pass<6;pass++){
        for(let i=1;i<n-1;i++){
          const prev=Math.hypot(x[i]-x[i-1],z[i]-z[i-1]),next=Math.hypot(x[i+1]-x[i],z[i+1]-z[i])
          const mid=(values[i-1]*next+values[i+1]*prev)/(prev+next||1)
          tmp[i]=mid+.5*limit(values[i]-mid,.035)
        }
        values.set(tmp.subarray(1,n-1),1)
      }
    }
  }
  apply(px:number,pz:number,sm:SurfaceSample) {
    if(px<this.x0||px>this.x1||pz<this.z0||pz>this.z1)return
    const bin=this.bins.get(Math.floor(px/8)*65536+Math.floor(pz/8))
    if(!bin)return
    const {x,z}=this.p
    let best=36,i=-1,f=0,sum=0,total=0,nx=0,nz=0
    for(let j=0;j<bin.length;j++){
      const a=bin[j],dx=x[a+1]-x[a],dz=z[a+1]-z[a],l=dx*dx+dz*dz
      if(l<1e-6)continue
      const rx=px-x[a],rz=pz-z[a],u=Math.min(1,Math.max(0,(rx*dx+rz*dz)/l))
      const sq=(rx-u*dx)**2+(rz-u*dz)**2
      if(sq<best){best=sq;i=a;f=u}
      // Blend local tangent planes, not nearest-segment heights. A finite
      // contact patch spans two segments through a tight change of heading.
      if(sq>=36)continue
      const len=Math.sqrt(l),tx=dx/len,tz=dz/len
      const d=rz*tx-rx*tz,along=rx*tx+rz*tz
      const bank=this.bank[a]*(1-u)+this.bank[a+1]*u
      const slope=(this.y[a+1]-this.y[a])/len
      const weight=(36-sq)**2/(1+sq)
      sum+=(this.y[a]+slope*along+bank*d)*weight
      nx+=(tz*bank-tx*slope)*weight
      nz+=(-tx*bank-tz*slope)*weight
      total+=weight
    }
    if(i<0)return

    const w=fade((5.6-Math.sqrt(best))/2.2)*fade(Math.min(i+f,x.length-1-i-f)/7)
    if(!w)return
    sm.h+=w*(sum/total-sm.h)
    sm.nx+=w*(nx/total-sm.nx); sm.nz+=w*(nz/total-sm.nz); sm.ny+=w*(1-sm.ny)
    const inv=1/Math.hypot(sm.nx,sm.ny,sm.nz)
    sm.nx*=inv;sm.ny*=inv;sm.nz*=inv
    if(w>.95 && (sm.type===7||sm.type===0))sm.type=1
  }
}
