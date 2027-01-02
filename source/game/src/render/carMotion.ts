import { Matrix4, NoBlending, ShaderLib, ShaderMaterial } from 'three'
import type { Object3D } from 'three'

const MAX_CARS=20
const matrices=()=>Array.from({length:MAX_CARS},()=>new Matrix4())

/** Use the spare half-float alpha channel of the existing AO normal pass.
 * Negative IDs distinguish cars from the clear value and static geometry.
 * Assign per object, never per geometry or material (shared by teammates). */
export class CarMotion {
  readonly normals=new ShaderMaterial({
    vertexShader:ShaderLib.normal.vertexShader,
    fragmentShader:ShaderLib.normal.fragmentShader.replace(/#ifdef OPAQUE[\s\S]*?#endif/,''),
    uniforms:{opacity:{value:1}},blending:NoBlending,
  })
  readonly transforms=matrices()
  private readonly last=new WeakMap<Object3D,{world:Matrix4,frame:number}>()
  private readonly roots=new WeakMap<Object3D,Object3D|null>()
  private readonly visible:Object3D[]=[]
  private readonly inverse=new Matrix4()
  private frame=0
  vehicles=0
  constructor(player:Object3D) {
    this.normals.name='Circuit normals and chassis ID'
    this.normals.onBeforeRender=(_renderer,_scene,_camera,_geometry,mesh)=>{
      let root=this.roots.get(mesh)
      if(root===undefined) {
        root=mesh
        while(root && root!==player && !root.userData.team60)root=root.parent
        this.roots.set(mesh,root)
      }
      const id=this.register(root)
      const opacity=this.normals.uniforms.opacity
      if(opacity.value!==id) {
        opacity.value=id
        this.normals.uniformsNeedUpdate=true
      }
    }
  }
  register(root:Object3D|null) {
    if(!root)return 1
    let i=this.visible.indexOf(root)
    if(i<0) {
      if(this.visible.length>=MAX_CARS)return 1
      i=this.visible.push(root)-1
    }
    return -1-i
  }
  reset() { this.frame++; this.visible.length=0; this.vehicles=0 }
  /** One rigid transform per visible chassis. The resolve derives a distinct
   * velocity at every sample from its depth. Never reuse a hidden or reset car. */
  resolve(oldVP:Matrix4,inverseVP:Matrix4) {
    this.vehicles=0
    for(let i=0;i<this.visible.length;i++) {
      const root=this.visible[i], now=root.matrixWorld, m=this.transforms[i]
      let prev=this.last.get(root)
      if(!prev) {
        prev={world:new Matrix4(),frame:-2}
        this.last.set(root,prev)
      }
      const a=prev.world.elements,b=now.elements
      const moved=(a[12]-b[12])**2+(a[13]-b[13])**2+(a[14]-b[14])**2
      if(prev.frame===this.frame-1 && moved<64 && a[8]*b[8]+a[9]*b[9]+a[10]*b[10]>.9) {
        m.multiplyMatrices(oldVP,prev.world).multiply(this.inverse.copy(now).invert()).multiply(inverseVP)
        this.vehicles++
      } else m.elements.fill(0) // w=0 rejects first frame, reset or teleport
      prev.world.copy(now)
      prev.frame=this.frame
    }
    this.visible.length=0
    this.frame++
  }
}
