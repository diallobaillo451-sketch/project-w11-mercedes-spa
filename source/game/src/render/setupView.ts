import * as T from 'three'
import { DEG } from '../physics/chassis.ts'
import type { Setup } from '../physics/vehicle.ts'
import type { Part } from '../physics/setupBook.ts'
import type { CarRig } from './carRig.ts'

// Pièces pédagogiques en coupe. Une seule vue de travail existe à la fois.
// Les maillages du jeu restent dans leur hiérarchie d'origine.
type Pose = {o:T.Object3D; p:T.Vector3; q:T.Quaternion; visible:boolean}
export class SetupView {
  stage:HTMLElement
  part:Part = 'nose'
  exploded = false
  overview = false
  zoom = 1
  shot = {yaw:1,pitch:.25,dist:4.2,tgt:[0,.3,0],fov:28}
  private rig:CarRig
  private poses:Pose[]=[]
  private parts = new T.Group()
  private steel = new T.MeshStandardMaterial({color:0xb8c3ce,metalness:.8,roughness:.27})
  private carbon = new T.MeshStandardMaterial({color:0x282e37,metalness:.35,roughness:.52})
  private brass = new T.MeshStandardMaterial({color:0xe6973a,metalness:.7,roughness:.31})
  private accent = new T.MeshStandardMaterial({color:0x2fe6d0,metalness:.48,roughness:.26,emissive:0x075853})
  private guide = new T.LineBasicMaterial({color:0x69f3e5,transparent:true,opacity:.85,depthTest:false,depthWrite:false})
  private old:Setup
  private before = new T.Matrix4()
  private draft?:Setup
  constructor(stage:HTMLElement, rig:CarRig, old:Setup) {
    this.stage=stage;this.rig=rig;this.old=old
    this.parts.name='setup_section'
    this.attach(rig)
  }
  private attach(rig:CarRig) {
    const nodes = [...rig.hubs,...rig.spins,rig.drs,rig.dmgFront,rig.dmgRear,...rig.dmgFrontX,...rig.dmgRearX,
      ...rig.blur.flat(),...rig.sharp.flat()]
    for (const o of new Set(nodes)) if (o) this.poses.push({o,p:o.position.clone(),q:o.quaternion.clone(),visible:o.visible})
    rig.root.updateWorldMatrix(true,true)
    this.before.copy(rig.root.matrixWorld).invert()
    rig.root.add(this.parts)
  }
  // Le modèle de l'écurie peut finir de charger pendant la préparation.
  switchCar(rig:CarRig) {
    this.stage.classList.remove('carPending')
    if(this.rig===rig)return
    this.restore();this.rig.showCompound(this.old.compound)
    this.clear();this.poses.length=0
    this.rig=rig;this.attach(rig)
    const split=this.exploded
    this.exploded=false
    if(this.draft)this.update(this.draft,this.part,split)
  }
  private restore() {
    for(const {o,p,q,visible} of this.poses) {
      o.position.copy(p);o.quaternion.copy(q);o.visible=visible
    }
  }
  private clear() {
    for(const o of this.parts.children) (o as T.Mesh).geometry.dispose()
    this.parts.clear()
  }
  dispose() {
    this.clear();this.parts.removeFromParent()
    for (const m of [this.steel,this.carbon,this.brass,this.accent,this.guide]) m.dispose()
    this.restore()
    this.rig.showCompound(this.old.compound)
  }
  private mesh(g:T.BufferGeometry,mat:T.Material,x:number,y:number,z:number) {
    const m=new T.Mesh(g,mat);m.position.set(x,y,z);this.parts.add(m);return m
  }
  private barrel(x:number,y:number,z:number,r:number,w:number,m:T.Material) {
    return this.mesh(new T.CylinderGeometry(r,r,w,36).rotateZ(Math.PI/2),m,x,y,z)
  }
  private rod(x:number,y:number,z:number,xx:number,yy:number,zz:number,r:number,m:T.Material) {
    const delta=new T.Vector3(xx-x,yy-y,zz-z)
    const b=this.mesh(new T.CylinderGeometry(r,r,delta.length(),12),m,(x+xx)/2,(y+yy)/2,(z+zz)/2)
    b.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize())
  }
  private line(...points:number[]) {
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(points,3))
    const line=new T.Line(g,this.guide);line.renderOrder=10;this.parts.add(line)
  }
  private disc(x:number,y:number,z:number) {
    this.barrel(x,y,z,.139,.036,this.carbon)
    for (const off of [-.02,.02]) {
      this.mesh(new T.RingGeometry(.078,.14,56).rotateY(Math.PI/2),this.steel,x+off,y,z)
    }
    this.barrel(x+.002,y,z,.078,.058,this.carbon)
    this.barrel(x+.026,y,z,.041,.035,this.brass)
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4
      this.barrel(x+.035,y+.061*Math.cos(a),z+.061*Math.sin(a),.007,.014,this.steel)
    }
    this.mesh(new T.TorusGeometry(.124,.032,8,24,1.31).rotateZ(-.5).rotateY(Math.PI/2),this.accent,x,y,z)
  }
  private cutaway(part:Part,x:number,y:number,z:number) {
    if (part==='diff'||part==='engine') {
      this.barrel(x,y,z,.04,.62,this.steel)
      for(let j=0;j<10;j++) this.barrel(x-.17+j*.032,y,z,j%2?.13:.15,.022,j%2?this.carbon:this.brass)
      for(const sign of [-1,1]) {
        this.barrel(x+sign*.2,y,z,.161,.044,this.carbon)
        this.barrel(x+sign*.23,y,z,.106,.017,this.accent)
      }
    } else if (part==='brakesF'||part==='brakesR') {
      this.disc(x,y,z)
    } else {
      this.rod(.24,y+.19,z-.19,x,y,z,.019,this.steel)
      this.rod(.27,y+.22,z-.18,.55,y+.14,z-.127,.038,this.brass)
      this.rod(.4,y+.16,z-.15,.57,y+.12,z-.111,.026,this.accent)
      for(const side of [-1,1]) {
        this.rod(.25,y-.06,z+side*.31,x,y-.07,z,.017,this.carbon)
        this.rod(.25,y+.11,z+side*.22,x,y+.07,z,.016,this.carbon)
      }
      this.barrel(x,y,z,.079,.065,this.accent)
    }
    this.line(x+.13,y,z,x+.45,y,z)
  }
  private wing(o:T.Object3D,angle:number,z:number,dy:number,dz:number) {
    // Ces pivots sont issus du découpage de plusieurs fichiers GLB.
    // Ne jamais tourner une aile autour de l'origine de la voiture.
    const parent=new T.Matrix4().multiplyMatrices(this.before,o.parent!.matrixWorld)
    const pivot=new T.Vector3(0, z<0?.12:.79,z).applyMatrix4(parent.invert())
    o.position.sub(pivot).applyAxisAngle(X,angle).add(pivot)
    o.position.y+=dy;o.position.z+=dz
    o.rotateX(angle);o.visible=true
  }
  update(s:Setup,part:Part,exploded:boolean) {
    this.draft=s
    const r=this.rig, front=['nose','front','brakesF','tyresF'].includes(part)
    const base=r.base[front?1:3]
    if(!base)return
    const {x,y,z}=base
    const split=exploded&&!this.overview
    const wheel = part==='front'||part==='rear'||part.startsWith('brakes')||part==='diff'||part==='engine'
    const change=part!==this.part||this.exploded!==split
    this.part=part;this.exploded=split
    this.restore()
    r.showCompound(s.compound)
    for(const m of r.blur.flat())m.visible=false
    for(const m of r.sharp.flat())m.visible=true
    for(let i=0;i<4;i++) {
      const hub=r.hubs[i],f=i<2,side=i%2?1:-1
      hub.position.copy(r.base[i]);hub.visible=true
      hub.position.y-=(f?s.rideF:s.rideR)*.001
      if(split && f===front && part!=='nose' && part!=='tail' && part!=='floor')hub.position.x+=side*(wheel?.72:.32)
      hub.rotation.set(0,side*(f?-s.toeF:s.toeR)*DEG,-side*(f?s.camberF+3.4:s.camberR+2)*DEG)
      r.spins[i].rotation.x=0
    }
    if (r.drs) r.drs.rotation.x=0
    for(const o of [r.dmgFront,...r.dmgFrontX]) if(o)this.wing(o,(s.wingF-5)*.006,-2.62,split&&part==='nose'?.1:0,split&&part==='nose'?-.25:0)
    for(const o of [r.dmgRear,...r.dmgRearX]) if(o)this.wing(o,(s.wingR-5)*.007,2.38,split&&part==='tail'?.18:0,0)
    if(change || part==='floor') {
      this.clear()
      if(split&&wheel)this.cutaway(part,x,y,z)
      if(part==='floor') {
        for(const [zz,mm] of [[r.base[1].z,30+s.rideF],[r.base[3].z,75+s.rideR]]) {
          const h=mm*.001
          this.line(1,0,zz-.095,1,0,zz+.095,1,0,zz,1,h,zz,1,h,zz-.095,1,h,zz+.095)
        }
        this.line(1,(30+s.rideF)*.001,r.base[1].z,1,(75+s.rideR)*.001,r.base[3].z)
      }
    }
    const pose=(yaw:number,pitch:number,dist:number,xx:number,yy:number,zz:number)=>{
      this.shot={yaw,pitch,dist,tgt:[xx,yy,zz],fov:28}
    }
    if(this.overview)pose(1.02,.29,9.7,0,.4,0)
    else if(part==='nose')pose(.56,.31,2.64,0,.21,split?-2.64:-2.45)
    else if(part==='tail')pose(2.64,.26,2.62,0,split?.84:.68,2.25)
    else if(part==='floor')pose(1.54,.085,6.8,0,.23,0)
    else if(split&&wheel)pose(front?.56:2.55,.39,1.65,x,y,z)
    else if((part==='diff'||part==='engine'))pose(2.85,.46,4,0,.43,z)
    else pose(front?1.06:2.03,.22,2.55,x+(split?.32:0),y,z)
  }
}
const X = new T.Vector3(1,0,0)
