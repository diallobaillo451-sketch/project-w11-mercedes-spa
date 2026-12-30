import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import type { Material, Mesh, Object3D } from 'three'

function cutout(material: Material) {
  return material.alphaTest > 0 || material.alphaToCoverage || material.transparent || !material.depthWrite
}

/** Three r187 builds its AO G-buffer with a solid normal override. Thin
 * cutouts retain baked occlusion and do not write solid rectangles into it. */
export class CircuitAO extends GTAOPass {
  private hidden: Object3D[] = []
  _overrideVisibility() {
    this.scene.traverseVisible(obj => {
      const mesh = obj as Mesh
      // The crowd selects seats, poses arms and faces cards in its vertex
      // shader. A normal override would draw BOTH levels at their rest pose.
      // Retain stand geometry for depth and the per-seat baked occlusion.
      if (obj.userData.seatOcclusion || obj.type === 'Points' || obj.type === 'Line' || obj.type === 'LineSegments' ||
          (mesh.isMesh && (Array.isArray(mesh.material) ? mesh.material.some(cutout) : cutout(mesh.material)))) {
        mesh.visible = false
        this.hidden.push(mesh)
      }
    })
  }
  _restoreVisibility() {
    for (const obj of this.hidden) obj.visible = true
    this.hidden.length = 0
  }
  override render(...args: Parameters<GTAOPass['render']>) {
    const original = this.scene.overrideMaterial
    // This pass immediately follows RenderPass with the same camera. The
    // transforms and the sun map are already current. Never regenerate the
    // map with cutouts hidden, or leave the next frame with a frozen light.
    const shadow=args[0].shadowMap
    const auto=shadow.autoUpdate, dirty=shadow.needsUpdate, matrices=this.scene.matrixWorldAutoUpdate
    shadow.autoUpdate=shadow.needsUpdate=this.scene.matrixWorldAutoUpdate=false
    try { super.render(...args) }
    finally {
      shadow.autoUpdate=auto
      shadow.needsUpdate=dirty
      this.scene.matrixWorldAutoUpdate=matrices
      this._restoreVisibility()
      this.scene.overrideMaterial = original
    }
  }
}
