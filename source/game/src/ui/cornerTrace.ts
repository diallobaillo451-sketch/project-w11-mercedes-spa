import type { Racer, RaceSim } from '../race/sim.ts'
import { DRIVING } from '../race/data.ts'

/** Diagnostic only. Plot ground positions, including any excursion beyond
 * the road, instead of re-projecting the car onto the reference curve. */
export class CornerTrace {
  readonly canvas=document.createElement('canvas')
  private ctx=this.canvas.getContext('2d')
  private driver?:Racer
  private last=-Infinity
  private samples=0
  private x=new Float32Array(96)
  private z=new Float32Array(96)
  constructor(){
    const c=this.canvas
    c.width=460;c.height=296
    c.style.cssText='position:absolute;right:max(12px,env(safe-area-inset-right));top:22%;width:min(230px,32vw,46vh);border-radius:14px;background:#091018e8'
    c.setAttribute('aria-label','Virage vu du dessus. Trajectoire de référence en bleu et passage du pilote en jaune.')
  }
  draw(sim:RaceSim,r:Racer){
    const c=this.ctx,car=sim.vehicleOf(r)
    this.canvas.hidden=!car || r.mode==='pit'
    if(!c || !car || this.canvas.hidden)return
    if(r!==this.driver || sim.t<this.last || sim.t-this.last>.45){
      this.driver=r
      this.samples=0
    }else if(sim.t-this.last<1/20)return
    this.last=sim.t
    const x=car.pos[0],z=car.pos[2],n=this.samples,prev=(n+95)%96
    if(!n || (x-this.x[prev])**2+(z-this.z[prev])**2>1){
      this.x[n%96]=x;this.z[n%96]=z
      this.samples++
    }
    const {N,ds,line,track}=sim,idx=sim.idxOf(r.s)
    const tx=track.tx[idx],tz=track.tz[idx]
    const X=(a:number,b:number)=>115+(-tz*(a-x)+tx*(b-z))*.84
    const Y=(a:number,b:number)=>90-(tx*(a-x)+tz*(b-z))*.84
    c.setTransform(2,0,0,2,0,0)
    c.clearRect(0,0,230,148)
    c.save()
    c.beginPath();c.rect(0,24,230,98);c.clip()
    c.lineJoin='round'
    c.beginPath()
    for(const side of [-1,1]){
      for(let j=-54;j<=112;j+=2){
        const i=(idx+Math.round((side<0?j:58-j)/ds)+N)%N
        const d=side<0?-track.wl[i]:track.wr[i]
        const a=track.cx[i]-track.tz[i]*d,b=track.cz[i]+track.tx[i]*d
        c.lineTo(X(a,b),Y(a,b))
      }
    }
    c.closePath();c.fillStyle='#414957';c.fill()
    c.lineWidth=.8;c.strokeStyle='#98a6ba';c.stroke()
    c.beginPath()
    for(let j=-54;j<=112;j+=2){
      const i=(idx+Math.round(j/ds)+N)%N
      c.lineTo(X(line.x[i],line.z[i]),Y(line.x[i],line.z[i]))
    }
    c.lineWidth=1.65;c.strokeStyle='#71ddff';c.stroke()
    c.beginPath()
    for(let j=Math.max(0,this.samples-96);j<this.samples;j++){
      const a=this.x[j%96],b=this.z[j%96]
      c.lineTo(X(a,b),Y(a,b))
    }
    c.strokeStyle='#ffce62';c.lineWidth=2;c.stroke()
    c.beginPath();c.arc(115,90,3.2,0,2*Math.PI);c.fillStyle='#ffce62';c.fill()
    const turn=sim.corners.turns[sim.corners.next[idx]]
    let note='Ligne droite'
    if(turn){
      const i=turn.apex,d=Math.round((i-idx+N)%N*ds)
      note=(turn.direction>0?'Droite':'Gauche')+' · corde à '+d+' m'
      if(d<112){
        c.beginPath();c.arc(X(line.x[i],line.z[i]),Y(line.x[i],line.z[i]),3.2,0,2*Math.PI)
        c.strokeStyle='#fff';c.lineWidth=1.5;c.stroke()
      }
    }
    c.restore()
    c.font='600 11px system-ui';c.fillStyle='white'
    c.fillText(note,10,16)
    const apex=DRIVING[r.id]?.apex??0
    c.textAlign='right';c.fillStyle='#bec9dd'
    c.fillText(apex>.2?'Tardive':apex<-.2?'Arrondie':'Équilibrée',220,16)
    c.textAlign='left'
    c.fillStyle='#71ddff';c.fillText('Référence',10,139)
    c.fillStyle='#ffce62';c.fillText('Passage '+r.code,123,139)
  }
}
