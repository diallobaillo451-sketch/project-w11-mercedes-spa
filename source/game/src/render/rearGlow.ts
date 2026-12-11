/** Feux arrière sous la pluie : reflet allongé du feu sur la piste mouillée (ce qu'on voit sur piste humide dans les
 *  simulateurs et à la TV). Un quad additif posé au sol sous chaque feu, orienté du feu vers la caméra et étiré dans cette
 *  direction (le reflet d'une source dans une surface plane se projette « vers » l'observateur). Intensité : piste mouillée ×
 *  (feu de pluie permanent + freinage) × visibilité (la caméra doit être derrière la voiture). 20 emplacements : 1 joueur + 19 IA.
 *  Aucune lumière dynamique ajoutée (pas de recompilation des shaders). Inactif tant que la piste est sèche. */
import * as THREE from 'three'

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
const FS = /* glsl */`
uniform float uI; varying vec2 vUv;
void main(){
  float x = abs(vUv.x - 0.5) * 2.0, y = vUv.y;
  float a = exp(-x * x * 7.0) * exp(-y * 3.2) * (1.0 - y) * smoothstep(0.0, 0.05, y);   // trait étroit (reflet d'une source ponctuelle sur l'eau)
  gl_FragColor = vec4(vec3(1.0, 0.06, 0.03) * a * uI * 1.1, 1.0);
}`

export class RearGlow {
  group = new THREE.Group()
  private m: THREE.Mesh[] = []; private u: { value: number }[] = []
  constructor(n = 20) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 0, 1, -0.5, 0, 1], 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 2, 1, 0, 3, 2])
    for (let i = 0; i < n; i++) {
      const u = { value: 0 }
      const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { uI: u }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })
      const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 4
      this.group.add(mesh); this.m.push(mesh); this.u.push(u)
    }
    this.group.visible = false
  }
  /** emplacement i : (x, y, z) = feu au sol ; (fx, fz) = cap de la voiture (vers l'avant) ; k = intensité ; cam = position de la caméra */
  set(i: number, x: number, y: number, z: number, fx: number, fz: number, k: number, cam: THREE.Vector3) {
    const mesh = this.m[i]; if (!mesh) return
    const dx = cam.x - x, dz = cam.z - z, d = Math.hypot(dx, dz) || 1
    const cosT = (dx * fx + dz * fz) / d                       // −1 : caméra pile derrière la voiture
    const vis = THREE.MathUtils.smoothstep(-cosT, 0.0, 0.55) * (1 - THREE.MathUtils.smoothstep(d, 60, 140))
    // plan PBR 12 · Fresnel de la pellicule d'eau : reflet bien plus fort en regard rasant (caméra basse / lointaine) qu'en vue plongeante
    const sinE = THREE.MathUtils.clamp((cam.y - y) / Math.hypot(d, cam.y - y), 0, 1), fres = 0.04 + 0.96 * Math.pow(1 - sinE, 5)
    const I = k * vis * (0.35 + 1.4 * fres)
    if (I < 0.02) { mesh.visible = false; return }
    this.u[i].value = I
    mesh.visible = true; mesh.position.set(x, y, z); mesh.rotation.y = Math.atan2(dx, dz)
    mesh.scale.set(0.5 + 0.02 * d, 1, THREE.MathUtils.clamp(d * 0.5, 1.6, 7))
  }
  /** masque les emplacements ≥ from */
  hideFrom(from: number) { for (let i = from; i < this.m.length; i++) this.m[i].visible = false }
}
