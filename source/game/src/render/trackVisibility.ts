import * as T from 'three'

const span = 3*512
type Entry = { mesh:T.Mesh; box:T.Box3; sphere:T.Sphere; parts:T.Box3[] | null; runs:T.Box3[] | null }

// A long L-shaped barrier or a batch of separate stands often surrounds
// empty space. Partition bounds only, never the geometry or the draw call.
// Include all THREE vertices in the same box, even for long crossing faces.
function* partition(entry:Entry): Generator<void,T.Box3[] | null> {
  const {mesh,sphere}=entry
  const g = mesh.geometry, p = g.attributes.position, index = g.index
  const count = index?.count ?? p.count
  if (sphere.radius < 35 || count < 900 || count % 3 || !p.array || (index && !index.array)) return null
  const boxes = Array.from({length:4}, () => new T.Box3())
  // Meshopt already groups neighbouring faces. Record conservative bounds
  // for consecutive triangles so long, partially visible strips can still
  // be submitted in a single draw. No reordered indices or copied buffers.
  const runs=count>=span*6 && !g.groups.length && g.drawRange.start===0 && g.drawRange.count===Infinity
    ? Array.from({length:Math.ceil(count/span)},()=>new T.Box3()) : null
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  const origin = g.boundingBox!.getCenter(new T.Vector3()).multiplyScalar(3)
  for (let i=0; i<count; i+=3) {
    if (i && i % 3072 === 0) yield
    a.fromBufferAttribute(p, index ? index.getX(i) : i)
    b.fromBufferAttribute(p, index ? index.getX(i+1) : i+1)
    c.fromBufferAttribute(p, index ? index.getX(i+2) : i+2)
    const cell = (a.x+b.x+c.x > origin.x ? 1 : 0) + (a.z+b.z+c.z > origin.z ? 2 : 0)
    boxes[cell].expandByPoint(a).expandByPoint(b).expandByPoint(c)
    if(runs)runs[Math.floor(i/span)].expandByPoint(a).expandByPoint(b).expandByPoint(c)
  }
  if(runs){
    for (const box of runs) box.applyMatrix4(mesh.matrixWorld).expandByScalar(2)
    entry.runs=runs
  }
  const parts = boxes.filter(box => !box.isEmpty())
  if (parts.length < 2) return null
  for (const box of parts) box.applyMatrix4(mesh.matrixWorld).expandByScalar(2)
  return parts
}

function* refine(entries:Entry[]) {
  for (const entry of entries) {
    // Publish only complete bounds. During construction use the full box.
    entry.parts = yield* partition(entry)
    yield
  }
}

// Three tests a bounding sphere per mesh. Barriers and grandstands can have
// enormous spheres even when the entire strip is behind the camera.
export class TrackVisibility {
  private entries = new WeakMap<T.Object3D, Entry[]>()
  private work = new WeakMap<T.Object3D, Generator<void>>()
  private hidden:T.Mesh[] = []
  private owners=new WeakMap<T.BufferGeometry,T.Mesh|null>()
  private trimmed:T.BufferGeometry[]=[]
  private frustum = new T.Frustum()
  private clip = new T.Matrix4()
  skipped = 0
  triangles = 0

  register(tile:T.Object3D) {
    const entries:Entry[] = []
    tile.updateWorldMatrix(true,true)
    tile.traverse(o => {
      const m = o as T.Mesh
      if(m.isMesh){
        const owner=this.owners.get(m.geometry)
        this.owners.set(m.geometry,owner===undefined || owner===m ? m : null)
      }
      if (!m.isMesh || !m.frustumCulled || m.castShadow || m.children.length ||
          m.matrixAutoUpdate || (m as T.InstancedMesh).isInstancedMesh || (m as T.SkinnedMesh).isSkinnedMesh ||
          m.morphTargetInfluences || m.geometry.attributes.instanceMatrix || (m.geometry as T.InstancedBufferGeometry).isInstancedBufferGeometry) return
      const g = m.geometry
      if (!g.boundingBox) g.computeBoundingBox()
      if (!g.boundingSphere) g.computeBoundingSphere()
      const sphere = g.boundingSphere!.clone().applyMatrix4(m.matrixWorld)
      if (sphere.radius < 8) return
      // Quantisation, grass and foliage displacement. Dynamic and shadow casters stay in Three.
      const box = g.boundingBox!.clone().applyMatrix4(m.matrixWorld).expandByScalar(2)
      entries.push({mesh:m,box,sphere,parts:null,runs:null})
    })
    this.entries.set(tile,entries)
    this.work.set(tile,refine(entries))
  }

  // Shared budget for the entire view. Evicted tiles retain no strong references.
  prepare(track:T.Object3D, budgetMs = .4) {
    let deadline = 0
    for (const tile of track.children) {
      const job = this.work.get(tile)
      if (!job || !tile.visible) continue
      if (!deadline) deadline = performance.now() + budgetMs
      while (performance.now() < deadline) {
        if (job.next().done) { this.work.delete(tile); break }
      }
      if (this.work.has(tile)) return
    }
  }

  begin(track:T.Object3D, camera:T.Camera) {
    this.prepare(track)
    this.skipped = this.triangles = 0
    camera.updateWorldMatrix(true,false)
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for (const tile of track.children) {
      const entries = this.entries.get(tile)
      if (!tile.visible || !entries) continue
      for (const {mesh,box,sphere,parts,runs} of entries) {
        if (!mesh.visible || !this.frustum.intersectsSphere(sphere)) continue
        if (this.frustum.intersectsBox(box)) {
          let visible = !parts
          if(parts)for (const part of parts) {
            if (this.frustum.intersectsBox(part)) { visible = true; break }
          }
          if(visible) {
            const g=mesh.geometry
            if(!runs || this.owners.get(g)!==mesh || g.drawRange.start!==0 || g.drawRange.count!==Infinity) continue
            let first=0,last=runs.length-1
            while(first<=last && !this.frustum.intersectsBox(runs[first]))first++
            while(last>=first && !this.frustum.intersectsBox(runs[last]))last--
            if(first<=last){
              if(first!==0 || last!==runs.length-1){
                const total=g.index?.count??g.attributes.position.count
                const count=Math.min(total,(last+1)*span)-first*span
                this.triangles+=(total-count)/3
                this.trimmed.push(g)
                g.setDrawRange(first*span,count)
              }
              continue
            }
          }
        }
        this.hidden.push(mesh)
        mesh.visible = false
        this.skipped++
        this.triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count)/3
      }
    }
  }

  end() {
    for(const g of this.trimmed)g.setDrawRange(0,Infinity)
    this.trimmed.length=0
    for (const m of this.hidden) m.visible = true
    this.hidden.length = 0
  }
}
