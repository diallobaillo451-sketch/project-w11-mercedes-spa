const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v))

/** Signed pedal demand. Positive drives the rear axle, negative brakes.
 * Derivative on measured speed avoids a kick at a yellow flag or a new target.
 * All time constants are in seconds, independent of the physics substeps. */
export class Pedals {
  private sum=0
  private rate=0
  private speed=NaN
  private last=0
  private corner=1

  reset(){
    this.speed=NaN
    this.sum=this.rate=this.last=0
    this.corner=1
  }

  cornerLimit(slip:number,load:number,dt:number){
    if(load<3)this.corner=Math.min(1,this.corner+dt*.22)
    else if(slip>1.18)this.corner=Math.min(this.corner,1-clamp((slip-1.18)*.048,0,.065))
    return this.corner
  }

  demand(v:number,error:number,dt:number,brakingGain:number,limited:boolean){
    const h=clamp(dt,.001,.1)
    if(!Number.isFinite(this.speed) || Math.abs(v-this.speed)>6){
      this.rate=this.sum=0
      this.speed=v
    }
    this.rate+=(clamp((v-this.speed)/h,-60,28)-this.rate)*h/(.08+h)
    this.speed=v
    // At equilibrium supply the power needed to overcome drag. Blend out
    // that feed-forward term as the driver lifts, before applying brake.
    const hold=Math.min(.85,Math.pow(.62*Math.pow(v/80,3),.8))
    const e=Math.sign(error)*Math.max(0,Math.abs(error)-.12)
    const feed=e>0 ? hold+(.55-hold)*clamp(e/.24,0,1) : hold*clamp((1.1+e)/.55,0,1)
    const accelerating=e>0
    const p=accelerating ? e*.59 : e*brakingGain
    const d=-this.rate*(accelerating?.003:.0018)
    if(limited || Math.abs(error)>3 || this.sum*error<0)this.sum*=Math.max(0,1-h*12)
    else if(Math.abs(p+feed+this.sum+d)<1)this.sum=clamp(this.sum+.14*e*h,-.09,.09)
    const cmd=clamp(feed+p+this.sum+d,-1,1)
    return Math.abs(cmd)<.035 ? 0 : cmd
  }

  // Limit reapplication only. A lift or an emergency stop acts immediately.
  apply(throttle:number,dt:number,turning:boolean,wet:number){
    const rate=wet>.04?4:9
    this.last=turning ? Math.min(throttle,this.last+dt*rate) : throttle
    return this.last
  }
}
