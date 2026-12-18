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
      if (obj.type === 'Points' || obj.type === 'Line' || obj.type === 'LineSegments' ||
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
    try { super.render(...args) }
    finally { this._restoreVisibility(); this.scene.overrideMaterial = original }
  }
}
