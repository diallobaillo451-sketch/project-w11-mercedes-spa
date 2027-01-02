import * as T from 'three'

// r187 WebGLShadowMap uses the light camera layers when a non-default
// bit is set. Keep layer zero for all ordinary circuit and moving casters.
const depthLayer = 29
const scale = new T.Vector3()

/** Cluster only referenced vertices. The same source attribute can feed
 * several independently moving panels after the front/rear wing split.
 * A cell diagonal is the maximum displacement of any point on a triangle,
 * including the triangles collapsed onto an edge. Coordinates are local. */
export function* shadowHull(g:T.BufferGeometry, cell:number): Generator<void,T.BufferGeometry|null> {
  const p=g.attributes.position, indices=g.index
  if(!p || !indices || !Number.isFinite(cell) || cell<=0 ||
    indices.count<3000 || indices.count>600000 || p.count>200000 ||
    g.groups.length || g.drawRange.start || g.drawRange.count<indices.count ||
    g.morphAttributes.position?.length || indices.count%3) return null
  const count=indices.count
  const ids=new Uint32Array(p.count), points=new Float32Array(3*Math.min(count,p.count))
  const bins=new Map<number,number>()
  const result=new Uint32Array(count)
  let length=0
  for(let i=0;i<count;i+=3){
    if(i && i%3072===0)yield
    for(let k=0;k<3;k++){
      const v=indices.getX(i+k)
      let id=ids[v]
      if(!id){
        const x=p.getX(v),y=p.getY(v),z=p.getZ(v)
        const a=Math.floor(x/cell),b=Math.floor(y/cell),c=Math.floor(z/cell)
        if(!(Math.max(Math.abs(a),Math.abs(b),Math.abs(c))<65536))return null
        const key=(a*131072+b)*131072+c
        id=bins.get(key)??0
        if(!id){
          const j=bins.size*3
          points[j]=x;points[j+1]=y;points[j+2]=z
          id=bins.size+1
          bins.set(key,id)
        }
        ids[v]=id
      }
      result[length+k]=id-1
    }
    if(result[length]!==result[length+1] && result[length]!==result[length+2] &&
       result[length+1]!==result[length+2])length+=3
  }
  if(length<36 || length>count*.78 || bins.size>65535)return null
  const hull=new T.BufferGeometry()
  hull.setAttribute('position',new T.BufferAttribute(points.slice(0,bins.size*3),3))
  hull.setIndex(new T.BufferAttribute(new Uint16Array(result.subarray(0,length)),1))
  if(g.boundingSphere)hull.boundingSphere=g.boundingSphere.clone()
  return hull
}

function* prepare(root:T.Object3D,texel:number) {
  root.updateWorldMatrix(true,true)
  const targets:T.Mesh[]=[]
  root.traverse(o=>{
    const m=o as T.Mesh
    if(!m.isMesh || !m.castShadow || (m as T.SkinnedMesh).isSkinnedMesh ||
      (m as T.InstancedMesh).isInstancedMesh || m.customDepthMaterial ||
      Array.isArray(m.material) || m.material.transparent || m.material.alphaTest ||
      (m.material as T.MeshStandardMaterial).displacementMap ||
      !m.geometry.index || m.geometry.index.count<3000)return
    targets.push(m)
  })
  targets.sort((a,b)=>b.geometry.index!.count-a.geometry.index!.count)
  for(const m of targets){
    const size=m.getWorldScale(scale)
    const maxScale=Math.max(Math.abs(size.x),Math.abs(size.y),Math.abs(size.z))
    const hull=yield* shadowHull(m.geometry,Math.min(.018,texel*.41)/maxScale)
    if(!hull)continue
    if(!m.castShadow || !m.parent){hull.dispose();continue}
    // The parent carries steering, spin, cockpit visibility, DRS and
    // damage. This child never enters the main view, mirror or probe.
    const source=m.material as T.Material
    const depth=new T.MeshBasicMaterial({side:source.side})
    depth.shadowSide=source.shadowSide
    const mesh=new T.Mesh(hull,depth)
    mesh.name='depth_only'
    mesh.layers.set(depthLayer)
    mesh.matrixAutoUpdate=false
    mesh.castShadow=true
    m.add(mesh)
    m.castShadow=false
    yield
  }
}

/** A complete original shadow stays live until each replacement is ready.
 * Jobs and hulls follow the existing rig cache and disposeTree lifetime. */
export class CarShadow {
  private jobs=new WeakMap<T.Object3D,Generator<void>|null>()
  advance(root:T.Object3D,light:T.DirectionalLight,budget=.55){
    if(!light.castShadow)return
    let task=this.jobs.get(root)
    if(task===null)return
    const end=performance.now()+budget
    if(!task){
      const {camera,mapSize}=light.shadow
      camera.layers.enable(depthLayer)
      task=prepare(root,(camera.right-camera.left)/mapSize.x)
      this.jobs.set(root,task)
    }
    do {
      if(task.next().done){this.jobs.set(root,null);break}
    } while(performance.now()<end)
  }
}
