import { AiDriver, type DriveCmd } from './driver.ts'
import { GRID_END, launchLine } from './pursuit.ts'
import { wetGrip, type RaceSim } from './sim.ts'
import type { Vehicle } from '../physics/vehicle.ts'

/** Drive the actual player vehicle in automated races. The field still
 * owns timing, penalties and contacts. No ghost car or extra hybrid slot. */
export class AutoRace {
  private driver=new AiDriver()
  private cmd:DriveCmd={vt:0,dT:0}
  reset(){this.driver.reset()}

  control(sim:RaceSim,car:Vehicle,dt:number){
    const r=sim.player, i=car.trackIdx, v=Math.max(0,car.forwardSpeed())
    const age=sim.ctrl.goT<0?Infinity:sim.t-sim.ctrl.goT
    const line=sim.line.e[i]
    let target=line
    if(age<GRID_END && r.laps===0 && !sim.ctrl.sc.active && !sim.ctrl.vsc){
      const t=sim.track
      const left=Math.min(t.wlR[i],t.wl[i]+.15)-1.12
      const right=Math.min(t.wrR[i],t.wr[i]+.15)-1.12
      target=launchLine(line,left,right,r.boxD??car.d,r.column??1,age)
    }

    const drs=r.drs && sim.inZone(car.s)
    const profile=drs?r.prof.vD:r.prof.v, cap=drs?r.prof.vPD:r.prof.vP
    const film=sim.wetness()
    const grip=wetGrip(r.tyre.c,film)
    const rain=grip<.985?sim.wetCap(r.prof,grip,drs):null
    const damage=car.damage
    const loss=Math.min(.25,.18*Math.max(damage.frontWing,damage.rearWing)+.1*damage.floor+
      .14*Math.max(...damage.suspension))
    const travel=(3+v*(.18+loss+.15*Math.min(1,film)))/sim.ds
    const offset=Math.floor(travel), j=(i+offset)%sim.N, next=(j+1)%sim.N
    const now=Math.min(profile[i],cap[i],rain?.[i]??Infinity)
    const ahead=Math.min(profile[j]+(profile[next]-profile[j])*(travel-offset),cap[j],rain?.[j]??Infinity)
    const margin=1-loss*Math.min(1,Math.abs(sim.line.k[j])*130)
    const cmd=this.cmd
    cmd.vt=sim.ctrl.speedCap(r,i,now*margin)
    cmd.vtLook=Math.min(cmd.vt,ahead*margin)
    cmd.dT=target
    return this.driver.control(sim,r,car,cmd,dt)
  }
}
