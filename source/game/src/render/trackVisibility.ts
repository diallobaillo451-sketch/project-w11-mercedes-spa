import * as T from 'three'

// Three tests a bounding sphere per mesh. Barriers and grandstands can have
// enormous spheres even when the entire strip is behind the camera.
export class TrackVisibility {
  private entries = new WeakMap<T.Object3D, {mesh:T.Mesh; box:T.Box3; sphere:T.Sphere}[]>()
  private hidden:T.Mesh[] = []
  private frustum = new T.Frustum()
  private clip = new T.Matrix4()
  skipped = 0
  triangles = 0

  register(tile:T.Object3D) {
    const entries:{mesh:T.Mesh; box:T.Box3; sphere:T.Sphere}[] = []
    tile.updateWorldMatrix(true,true)
    tile.traverse(o => {
      const m = o as T.Mesh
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
      entries.push({mesh:m,box,sphere})
    })
    this.entries.set(tile,entries)
  }

  begin(track:T.Object3D, camera:T.Camera) {
    this.skipped = this.triangles = 0
    camera.updateWorldMatrix(true,false)
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for (const tile of track.children) {
      const entries = this.entries.get(tile)
      if (!tile.visible || !entries) continue
      for (const {mesh,box,sphere} of entries) {
        if (!mesh.visible || !this.frustum.intersectsSphere(sphere) || this.frustum.intersectsBox(box)) continue
        this.hidden.push(mesh)
        mesh.visible = false
        this.skipped++
        this.triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count)/3
      }
    }
  }

  end() {
    for (const m of this.hidden) m.visible = true
    this.hidden.length = 0
  }
}
