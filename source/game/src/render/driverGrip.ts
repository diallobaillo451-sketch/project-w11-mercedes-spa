import { layouts } from './steering.ts'
import { Object3D, Quaternion, Vector3 } from 'three'

// GLTFLoader sanitizes periods in bone names. Keep the unmodified form for
// loaders which preserve Blender's bone names.
export function steeringArm(root:Object3D, wheel:Object3D, side:'L'|'R'){
  const bone=(name:string)=>root.getObjectByName(name+'.'+side)??root.getObjectByName(name+side)
  const h=bone('hand'),f=bone('fingers'),lower=bone('forearm'),upper=bone('upperarm')
  if(!h||!f||!lower||!upper||h.parent!==lower||lower.parent!==upper||f.parent!==h)return
  const sg=side==='R'?1:-1
  const wrist=wheel.worldToLocal(h.getWorldPosition(new Vector3()))
  const layout=layouts[wheel.userData.team]
  if(layout){
    wrist.x+=((layout.half-143)*sg+(layout.x??0))*.001
    wrist.z+=(layout.depth-22)*.001
  }
  const handQ=wheel.getWorldQuaternion(new Quaternion()).invert().multiply(h.getWorldQuaternion(new Quaternion()))
  // The Blender neutral pose places the knuckles inside the rim. Turn the
  // palm out, then curl the fingers back around the outside of the grip.
  handQ.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0,1,0),-sg*Math.PI/10))
  const fingerQ=handQ.clone().multiply(f.quaternion)
  fingerQ.premultiply(new Quaternion().setFromUnitVectors(
    new Vector3(0,1,0).applyQuaternion(fingerQ),new Vector3(-.6*sg,-.1,-.75).normalize()))
  const curl=handQ.clone().invert().multiply(fingerQ)
  return {upper,lower,h,f,sg,wrist,handQ,curl}
}
export type Arm=NonNullable<ReturnType<typeof steeringArm>>

// Two bone IK. Compute in world space so cockpit offsets, chassis roll and
// axial movement of the column all move the wrists without stretching bones.
export class DriverGrip {
  private shoulder=new Vector3()
  private wrist=new Vector3()
  private elbow=new Vector3()
  private ray=new Vector3()
  private direction=new Vector3()
  private from=new Vector3()
  private to=new Vector3()
  private base=new Quaternion()
  private delta=new Quaternion()
  private rot=new Quaternion()
  private aim(joint:Object3D,end:Object3D,goal:Vector3){
    const origin=joint.getWorldPosition(this.direction)
    end.getWorldPosition(this.from).sub(origin).normalize()
    this.to.subVectors(goal,origin).normalize()
    joint.getWorldQuaternion(this.rot).premultiply(this.delta.setFromUnitVectors(this.from,this.to))
    joint.parent!.getWorldQuaternion(this.base).invert()
    joint.quaternion.multiplyQuaternions(this.base,this.rot)
    joint.updateMatrixWorld(true)
  }
  solve(a:Arm,wheel:Object3D){
    const {upper,lower,h,f,sg}=a
    wheel.updateWorldMatrix(true,false)
    const s=upper.getWorldPosition(this.shoulder)
    const w=this.wrist.copy(a.wrist).applyMatrix4(wheel.matrixWorld)
    const u=lower.getWorldPosition(this.from).distanceTo(s)
    const v=h.getWorldPosition(this.to).distanceTo(this.from)
    const axis=this.ray.subVectors(w,s)
    const d=Math.min(u+v-.00001,Math.max(Math.abs(u-v)+.00001,axis.length()))
    axis.normalize()
    const mid=(u*u-v*v+d*d)/(2*d)
    // Keep elbows down inside the narrow monocoque. Avoid switching sides
    // near full lock by projecting a wheel-independent bend direction.
    const pole=this.elbow.set(.12*sg,-1,.16).transformDirection(upper.parent!.matrixWorld)
    pole.addScaledVector(axis,-pole.dot(axis)).normalize()
    pole.multiplyScalar(Math.sqrt(Math.max(0,u*u-mid*mid))).addScaledVector(axis,mid).add(s)
    this.aim(upper,lower,pole)
    this.aim(lower,h,w)
    lower.getWorldQuaternion(this.base).invert()
    h.quaternion.copy(this.base).multiply(wheel.getWorldQuaternion(this.rot)).multiply(a.handQ)
    f.quaternion.copy(a.curl)
    h.updateMatrixWorld(true)
  }
}
