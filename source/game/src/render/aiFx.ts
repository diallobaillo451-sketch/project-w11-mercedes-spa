/** Effets des voitures IA, tous en un seul appel de rendu :
 *  - disques de frein incandescents : un halo additif orienté caméra au centre de chaque roue (InstancedMesh de 4 × N
 *    quads, intensité par instance). Température de disque simulée par voiture : chauffe ∝ puissance de freinage
 *    (décélération × vitesse), refroidit par convection (plus vite à haute vitesse) — comme les disques carbone réels
 *    qui rougissent au freinage de La Source ou des Combes et s'éteignent dans la ligne droite.
 *  Fonctionne pour toutes les équipes (les LOD1 des IA n'ont pas de matériau « disque » séparé, sauf Mercedes).
 *  Aucune allocation par image. */
import * as THREE from 'three'

const VS = /* glsl */`
attribute float aGlow;
varying float vGlow; varying vec2 vUv;
void main(){
  vGlow = aGlow; vUv = position.xy;
  vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  // halo un peu plus grand de loin pour rester visible ; recul vers la caméra pour passer devant la jante
  float sz = 0.36 + 0.004 * min(60.0, -c.z);
  c.xy += position.xy * sz; c.z += 0.18;
  gl_Position = aGlow > 0.003 ? projectionMatrix * c : vec4(2.0, 2.0, 2.0, 1.0);
}`
const FS = /* glsl */`
varying float vGlow; varying vec2 vUv;
void main(){
  float r = length(vUv) * 2.0; if (r > 1.0) discard;
  float core = smoothstep(0.55, 0.0, r), halo = (1.0 - r) * (1.0 - r);
  vec3 col = mix(vec3(1.0, 0.22, 0.02), vec3(1.0, 0.62, 0.22), core * vGlow);
  gl_FragColor = vec4(col * (halo * 0.9 + core * 1.6) * vGlow, 1.0);
}`
export class AiBrakeGlow {
  mesh: THREE.InstancedMesh
  private glow: THREE.InstancedBufferAttribute
  private discT: Float32Array
  private prevV: Float32Array
  private m = new THREE.Matrix4(); private p = new THREE.Vector3()
  constructor(nCars: number) {
    const g = new THREE.PlaneGeometry(1, 1)
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(nCars * 4), 1); this.glow.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('aGlow', this.glow)
    const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    this.mesh = new THREE.InstancedMesh(g, mat, nCars * 4); this.mesh.frustumCulled = false; this.mesh.name = 'ai_brake_glow'; this.mesh.renderOrder = 3
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.discT = new Float32Array(nCars); this.prevV = new Float32Array(nCars).fill(-1)
  }
  /** température de disque (0 froid … 1 ≈ 1 000 °C) ; décélération déduite de la vitesse */
  step(k: number, v: number, dt: number) {
    const pv = this.prevV[k]; this.prevV[k] = v
    if (pv < 0 || dt <= 0) return this.discT[k]
    const dec = Math.max(0, (pv - v) / dt)
    let T = this.discT[k]
    if (dec > 9) T += (dec - 9) * Math.max(0, v) * 2.2e-5 * dt * 60 * (1 - T * 0.6)
    T -= T * (0.35 + v * 0.006) * dt
    this.discT[k] = T = Math.max(0, Math.min(1, T))
    return T
  }
  /** place les 4 halos de la voiture k (repère carM, roues wheelXZ, hauteur hubY) ou les éteint (carM = null) */
  set(k: number, carM: THREE.Matrix4 | null, wheelXZ: number[], hubY: number, T: number) {
    const a = this.glow.array as Float32Array
    const gl = carM ? Math.max(0, (T - 0.32) / 0.68) : 0, gv = gl * gl
    for (let w = 0; w < 4; w++) {
      // freins avant plus chauds (≈ 60 % du freinage)
      a[k * 4 + w] = gv * (w < 2 ? 1 : 0.7)
      if (!carM || gv <= 0.003) continue
      const lx = wheelXZ[w * 2], lz = wheelXZ[w * 2 + 1]
      // un peu vers l'intérieur de la roue : le disque est derrière les rayons de la jante
      this.p.set(lx * 0.86, hubY, lz).applyMatrix4(carM)
      this.m.makeTranslation(this.p.x, this.p.y, this.p.z); this.mesh.setMatrixAt(k * 4 + w, this.m)
    }
  }
  commit() { this.glow.needsUpdate = true; this.mesh.instanceMatrix.needsUpdate = true }
}
