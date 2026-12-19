/** Plan PBR 16 · reflets plans de la piste mouillée (préréglage Ultra seulement) : un Reflector de three jamais affiché, dont la
 *  vue miroir (demi-résolution, plan de coupe oblique au niveau de la chaussée sous la voiture) est lue par le shader d'asphalte
 *  (asphaltU.uPlR / uPlM) dans les zones mouillées et les flaques, mélangée au reflet IBL selon l'eau et la distance. Rendu
 *  seulement quand la piste est mouillée (uWet > 0,2) ; public, herbe, pluie, particules masqués pendant ce rendu. ?planar=0 */
import * as THREE from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { asphaltU } from './asphalt.ts'

export class PlanarWet {
  private refl: Reflector
  private w = 0
  private inv = new THREE.Matrix4()
  constructor(width: number, height: number) {
    this.refl = new Reflector(new THREE.PlaneGeometry(1, 1), { textureWidth: Math.max(256, width >> 1), textureHeight: Math.max(128, height >> 1), clipBias: 0.02, multisample: 0 })
    this.refl.rotation.x = -Math.PI / 2
  }
  get bytes() { const target = this.refl.getRenderTarget(); return target.width*target.height*12 }
  setSize(w: number, h: number) { this.refl.getRenderTarget().setSize(Math.max(256, w >> 1), Math.max(128, h >> 1)) }
  update(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, groundY: number, wet: number, hide: THREE.Object3D[], dt: number) {
    const target = wet > 0.2 ? Math.min(1, (wet - 0.2) / 0.4) : 0
    this.w += (target - this.w) * Math.min(1, dt * 2)
    asphaltU.uPlW.value = this.w
    if (wet <= .2 || this.w < .01) { asphaltU.uPlW.value = 0; return }
    asphaltU.uPlaneY.value = groundY
    this.refl.position.set(0, groundY + 0.02, 0); this.refl.updateMatrixWorld(true)
    const vis = hide.map(o => o.visible); hide.forEach(o => { o.visible = false })
    // The mirror view itself draws road materials. Unbind its colour attachment
    // while drawing to avoid a WebGL feedback loop on the second wet frame.
    asphaltU.uPlR.value = null
    asphaltU.uPlW.value = 0
    const prev = r.getRenderTarget()
    const au = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false
    try {
      this.refl.onBeforeRender(r, scene, cam, this.refl.geometry, this.refl.material as THREE.Material, null as unknown as THREE.Group)
    } finally {
      r.setRenderTarget(prev)
      r.shadowMap.autoUpdate = au; hide.forEach((o, i) => { o.visible = vis[i] })
    }
    asphaltU.uPlW.value = this.w
    asphaltU.uPlR.value = this.refl.getRenderTarget().texture
    // la matrice du Reflector projette des positions LOCALES du plan : on retire sa matrice monde pour lire des positions monde
    asphaltU.uPlM.value.copy((this.refl.material as THREE.ShaderMaterial).uniforms.textureMatrix.value as THREE.Matrix4).multiply(this.inv.copy(this.refl.matrixWorld).invert())
  }
  dispose() {
    asphaltU.uPlW.value = 0
    asphaltU.uPlR.value = null
    this.refl.geometry.dispose()
    this.refl.dispose()
  }
}
