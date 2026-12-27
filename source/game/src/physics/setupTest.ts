import { Vehicle, type Setup } from './vehicle.ts'
import { FlatSurface } from '../track/surface.ts'

/** Essai comparatif en ligne droite, à la demande dans le garage uniquement.
 * Pas de joueur, d'aspiration, de trafic ou d'état de session partagé.
 * Même commande de pédale et boîte auto pour les deux configurations. */
export function* testSetup(s:Setup,kg:number,blanketF:number,blanketR:number) {
  const hz=240, dt=1/hz
  const trial=(kmh:number)=>{
    const v=new Vehicle(new FlatSurface())
    Object.assign(v.setup,s,{autoGear:true})
    v.fuel=kg
    v.fitTyres(s.compound,blanketF,blanketR)
    v.placeAt(0,0,kmh/3.6)
    return v
  }
  const brake=trial(250), accel=trial(100)
  const hard={throttle:0,brake:1,steer:0}, full={throttle:1,brake:0,steer:0}
  brake.step(dt,hard)
  const first=(250/3.6+brake.forwardSpeed())*dt*.5
  const down=brake.downforce, drag=brake.drag, balance=100*brake.mechanics.frontLoad/down
  function* run(c:Vehicle,ctl:typeof hard,target:number,sign:number){
    target/=3.6
    let speed=c.forwardSpeed(), dist=0
    for(let i=0;i<6*hz;i++) {
      if(i%16===0)yield
      c.step(dt,ctl)
      const next=c.forwardSpeed()
      if (sign*(next-target)>=0) {
        const f=(target-speed)/(next-speed)
        return { time:(i+f)*dt, distance:dist+f*dt*(speed+target)*.5 }
      }
      dist+=dt*(speed+next)*.5
      speed=next
    }
    return {time:NaN,distance:NaN}
  }
  const stopping=yield* run(brake,hard,100,-1)
  const pull=yield* run(accel,full,200,1)
  return {down:down/1000,drag:drag/1000,balance,
    braking:stopping.distance+first,accel:pull.time}
}
