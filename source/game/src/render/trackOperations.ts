import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import { newSample } from '../track/surface.ts'
import { paintLight } from './signals.ts'
import { railAt } from '../track/stations.ts'
import type { Game } from '../core/game.ts'
import type { RaceSim } from '../race/sim.ts'
import type { Panel } from '../race/control.ts'

const clock=(s:number)=>s>0&&s<3600?Math.floor(s/60)+':'+(s%60).toFixed(2).padStart(5,'0'):'–'
const signals: Record<Panel, number>={off:0x101419,red:0xff2717,blue:0x218bff,green:0x18ff57,yellow:0xffca00,double:0xffca00,sc:0xffca00,vsc:0xffca00,chequered:0xffffff}
export function pitTraffic(sim:RaceSim|null) {
  if(!sim?.pit)return false
  const exit=sim.pit.s[sim.pit.iExit]
  return sim.cars.some(r=>{
    if(r.out||!sim.onTrack(r))return false
    const d=sim.road(r.s,exit)
    return d>0 && d<Math.min(210,3*r.v)
  })
}

/** One sRGB atlas per venue. The timing display, the ten native Barcelona
 * slots and speed limit share the upload. No second 3D view. */
export class TrackOperations {
  group=new T.Group()
  private canvas=document.createElement('canvas')
  private ctx:CanvasRenderingContext2D
  private tex:T.CanvasTexture
  private screen:T.MeshBasicMaterial
  private metal=new T.MeshStandardMaterial({color:0x252a30,roughness:.54,metalness:.45})
  private flags:{s:number,mesh:T.Mesh<T.PlaneGeometry,T.MeshBasicMaterial>}[]=[]
  private lamps=new Map<string,T.MeshStandardMaterial>()
  private game:Game
  private spaHead?:T.Object3D
  private elapsed=1
  private key=''
  private lastRelease?:boolean
  private lastLights?:number
  private lastTime=-1
  private lastSim?:RaceSim|null
  private frame(name:string,x:number,y:number,z:number,yaw:number,w:number,h:number,uv:number[],support=false){
    const g=new T.Group()
    g.position.set(x,y,z);g.rotation.y=yaw;g.name=name
    const geo=new T.PlaneGeometry(w,h),a=geo.attributes.uv
    const [u,v,width,height]=uv
    for(let i=0;i<4;i++)a.setXY(i,(u+1+a.getX(i)*(width-2))/512,1-(v+1+(1-a.getY(i))*(height-2))/512)
    const panel=new T.Mesh(geo,this.screen)
    panel.position.z=.036; g.add(panel)
    if(support){
      const body=new T.Mesh(new T.BoxGeometry(w+.1,h+.1,.12),this.metal)
      body.position.z=-.048;g.add(body)
      const pole=new T.Mesh(new T.BoxGeometry(.115,1.9,.115),this.metal)
      pole.position.set(0,-h/2-.92,-.05);g.add(pole)
    }
    this.group.add(g)
    return g
  }
  constructor(scene:T.Scene,game:Game,native:number[][]) {
    this.game=game;this.group.name='circuit_operations'
    const t=game.track,id=game.circuit.id
    this.canvas.width=this.canvas.height=512
    this.ctx=this.canvas.getContext('2d',{alpha:false})!
    this.tex=new T.CanvasTexture(this.canvas);this.tex.colorSpace=T.SRGBColorSpace
    this.tex.anisotropy=4
    this.screen=new T.MeshBasicMaterial({map:this.tex,toneMapped:false})
    this.screen.polygonOffset=true;this.screen.polygonOffsetFactor=-1;this.screen.polygonOffsetUnits=-2
    if(id==='barcelona'){
      // MOTOROLA_91. UV-independent apertures on the upstream face.
      const yaw=Math.atan2(.552,-.834)
      const slots:T.BufferGeometry[]=[]
      for(let j=0;j<10;j++){
        const row=this.frame('rank_'+j,-180.905,21.77-j*1.775,259.977,yaw,2.29,1.43,
          [192+38*(j%5),416+48*Math.floor(j/5),38,48])
        const panel=row.children[0] as T.Mesh
        panel.updateMatrix()
        slots.push(panel.geometry.applyMatrix4(panel.matrix).translate(0,-j*1.775,0))
        row.removeFromParent()
      }
      const ranks=new T.Mesh(mergeGeometries(slots),this.screen)
      for(const slot of slots)slot.dispose()
      ranks.name='timing_numbers';ranks.position.set(-180.905,21.77,259.977);ranks.rotation.y=yaw
      this.group.add(ranks)
      this.frame('timing',-180.075,29.083,259.931,Math.atan2(.56,-.828),6.82,5,[0,0,512,416])
    }else if(id==='nurburgring'){
      this.frame('display_ACE',-447.27,.709,416.232,Math.atan2(1,-.021),5.75,3.75,[0,0,512,416])
    }else{
      // Converted designs without a usable timing face get a display on
      // the spectator side of the home straight, clear of the pit lane.
      const side=-(game.pit?.workSign??1)
      for(const s of [65,110,18,-65,-105]){
        const r=railAt(t,s,side)
        if(!r)continue
        this.frame('pit_wall_timing',r.x+2.85*r.rx,r.y+3.45,r.z+2.85*r.rz,r.yaw,4.7,3.2,[0,0,512,416],true)
        break
      }
    }
    for(const [x,y,z,w,h,nx,nz,s] of native){
      const mesh=new T.Mesh(new T.PlaneGeometry(w*.96,h*.96),new T.MeshBasicMaterial({toneMapped:false}))
      mesh.name='digit_flag';mesh.position.set(x+.025*nx,y,z+.025*nz);mesh.rotation.y=Math.atan2(nx,nz)
      mesh.visible=false
      this.group.add(mesh);this.flags.push({s,mesh})
    }
    const p=game.pit
    if(p){
      const i=Math.max(0,Math.min(p.n-1,p.iIn)),a=Math.max(0,i-1),b=Math.min(p.n-1,i+1)
      const yaw=Math.atan2(p.x[b]-p.x[a],p.z[b]-p.z[a]),d=p.workSign*3.65
      const x=p.x[i]-Math.cos(yaw)*d,z=p.z[i]+Math.sin(yaw)*d
      const y=t.sample(p.x[i],p.z[i],-1,newSample()).h
      this.frame('pit_speed',x,y+2.44,z,yaw+Math.PI,1.06,1.06,[384,416,128,96],true)
    }
    scene.add(this.group)
  }
  adopt(root:T.Object3D){
    if(this.game.circuit.id!=='monza')return
    root.traverse(o=>{
      const mat=(o as T.Mesh).material as T.MeshStandardMaterial
      if(mat?.emissive && /^signal_1_(red_top|red_mid|green)$/.test(mat.name))
        this.lamps.set(mat.name,mat)
    })
  }
  attachSpaHead(root:T.Object3D){
    this.spaHead=root
    this.group.add(root)
  }
  update(dt:number,cam:T.Vector3){
    const g=this.game,sim=g.field??null,ctrl=sim?.ctrl
    const time=sim?.t??g.time
    if(this.lastSim!==sim||time<this.lastTime){this.key='';this.lastSim=sim}
    this.lastTime=time
    const blink=Math.floor(time*5)%2===0
    const release=ctrl?.pitExitGreen()??true
    if(this.spaHead){
      paintLight(this.spaHead,release)
      const blue=this.spaHead.getObjectByName('pitexit_blue') as T.Mesh|undefined
      const lens=blue?.material as T.MeshStandardMaterial|undefined
      if(lens?.emissive){
        lens.emissive.setHex(0x114cff)
        lens.emissiveIntensity=release && blink && pitTraffic(sim)?4:0
      }
    }
    // Monza signal_1 is on the starting gantry, not the pit exit.
    for(const [name,mat] of this.lamps){
      const on=name.endsWith('green') ? ctrl?.phase==='racing' && time-ctrl.goT<2 :
        ctrl?.phase==='lights' && ctrl.lightsN>0
      mat.emissive.setHex(on?(name.endsWith('green')?0x17ff4c:0xff2008):0)
      mat.emissiveIntensity=on?3.5:0
    }
    for(const {mesh,s} of this.flags){
      if(!ctrl||!ctrl.posts.length||mesh.position.distanceToSquared(cam)>220**2){mesh.visible=false;continue}
      const p=ctrl.postBefore(s+.1),state=p.panel
      mesh.visible=state!=='off'&&((state!=='double'&&state!=='sc'&&state!=='vsc')||blink)
      if(mesh.visible)mesh.material.color.setHex(signals[state])
    }
    this.elapsed+=dt
    if(this.elapsed<.25 && this.key && release===this.lastRelease && ctrl?.lightsN===this.lastLights)return
    this.lastRelease=release;this.lastLights=ctrl?.lightsN
    this.elapsed=0
    if(!this.group.children.some(o=>o.visible&&o.name!=='digit_flag'&&o.position.distanceToSquared(cam)<420**2))return
    const speed=Math.round(g.car.speed*3.6)
    const over=g.inPit&&speed>80
    const status=ctrl?.red?'RED FLAG':ctrl?.sc.active?'SAFETY CAR':ctrl?.vsc?'VSC':sim?.chequered?'FINISH':ctrl?.phase==='lights'?'':ctrl?.phase.toUpperCase()??'TIME TRIAL'
    const cars=sim?.ordered()??[]
    const page=cars.length>10?Math.floor(time/8)%Math.ceil(cars.length/10):0
    const lead=sim?.leader()
    const info=sim?.kind==='race'?'LAP '+Math.min(sim.laps,(lead?.laps??0)+1)+' / '+sim.laps:clock(sim?.sessionLen?Math.max(0,sim.sessionLen-time):Math.floor(time))
    const lines=cars.slice(page*10,page*10+10).map((r,i)=>{
      const gap=r.out?'OUT':r.inPit||r.mode==='pit'?'PIT':sim?.kind!=='race'?clock(r.best):r.pos===1?'LEADER':'+'+Math.max(0,r.gap).toFixed(2)
      return [String(page*10+i+1).padStart(2,'0'),r.code,String(r.num),gap]
    })
    const key=[over?speed:0,info,status,ctrl?.lightsN,lines,g.storedBest,cars.slice(0,10).map(r=>r.num)].join('|')
    if(key===this.key)return
    this.key=key
    const c=this.ctx
    const rect=(color:string,x:number,y:number,w:number,h:number)=>{c.fillStyle=color;c.fillRect(x,y,w,h)}
    const text=(str:string,x:number,y:number,size:number,color='#f4f6fd')=>{
      c.font='bold '+size+'px monospace';c.fillStyle=color;c.textBaseline='middle';c.fillText(str,x,y)
    }
    // Restrained trackside timing feed, also legible at the lower mip levels.
    rect('#080a0c',0,0,512,512)
    text(info,17,26,26)
    text(status.replaceAll('_',' '),264,26,20,'#ffc251')
    rect('#757b7e',15,49,480,2)
    const amber='#ffbb43'
    lines.forEach(([pos,code,num,gap],i)=>{
      const y=70+i*36
      text(pos.padStart(2,'0'),20,y,28,amber)
      text(num.padStart(2,'0'),100,y,27,'#c7cacc')
      text(code,194,y,29)
      text(gap,316,y,26,amber)
    })
    if(!lines.length){
      text('01',20,77,28,amber)
      text('BEST',100,77,27)
      text(clock(g.storedBest??0),305,77,26,amber)
    }
    // The position labels are already painted on the original tower.
    cars.slice(0,10).forEach((r,j)=>{
      const x=192+38*(j%5),y=416+48*Math.floor(j/5)
      rect('#0c1012',x,y,38,48)
      c.font='bold 28px monospace';c.fillStyle='#ffcb48'
      c.fillText(String(r.num).padStart(2,'0'),x+2,y+24,34)
    })
    rect(over?'#ef311d':'#fafafa',386,418,124,92)
    text(over?String(speed):'80',401,468,49,over?'white':'#16191d')
    this.tex.needsUpdate=true
  }
  dispose(){
    this.group.removeFromParent()
    this.group.traverse(o=>{
      if(!(o instanceof T.Mesh))return
      o.geometry.dispose()
      if(this.spaHead && o.material!==this.screen && o.material!==this.metal)
        for(const m of [o.material].flat()){m.map?.dispose();m.dispose()}
    })
    for(const f of this.flags)f.mesh.material.dispose()
    this.lamps.clear()
    this.screen.dispose();this.metal.dispose();this.tex.dispose()
  }
}
