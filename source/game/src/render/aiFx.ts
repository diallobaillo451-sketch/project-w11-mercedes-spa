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

/** Feu arrière FIA des IA (LED rouge sur la structure anti-crash) : allumé sous la pluie, clignote (4 Hz) en récupération
 *  d'énergie (lever de pied, freinage) et au limiteur de la voie des stands, comme sur les vraies F1 depuis 2014.
 *  Un halo additif orienté caméra par voiture, une seule InstancedMesh (1 appel de rendu). */
const RL_VS = /* glsl */`
attribute float aOn;
varying float vOn; varying vec2 vUv;
void main(){
  vOn = aOn; vUv = position.xy;
  vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float sz = 0.16 + 0.006 * min(80.0, -c.z);
  c.xy += position.xy * sz; c.z += 0.12;
  gl_Position = aOn > 0.01 ? projectionMatrix * c : vec4(2.0, 2.0, 2.0, 1.0);
}`
const RL_FS = /* glsl */`
varying float vOn; varying vec2 vUv;
void main(){
  float r = length(vUv) * 2.0; if (r > 1.0) discard;
  float core = smoothstep(0.35, 0.0, r), halo = pow(1.0 - r, 3.0);
  gl_FragColor = vec4(vec3(1.0, 0.05, 0.03) * (halo * 1.1 + core * 2.4) * vOn, 1.0);
}`
export class AiRearLight {
  mesh: THREE.InstancedMesh
  private on: THREE.InstancedBufferAttribute
  private m = new THREE.Matrix4(); private p = new THREE.Vector3()
  private prevV: Float32Array; private harv: Float32Array
  constructor(nCars: number) {
    const g = new THREE.PlaneGeometry(1, 1)
    this.on = new THREE.InstancedBufferAttribute(new Float32Array(nCars), 1); this.on.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('aOn', this.on)
    const mat = new THREE.ShaderMaterial({ vertexShader: RL_VS, fragmentShader: RL_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    this.mesh = new THREE.InstancedMesh(g, mat, nCars); this.mesh.frustumCulled = false; this.mesh.name = 'ai_rain_light'; this.mesh.renderOrder = 3
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.prevV = new Float32Array(nCars).fill(-1); this.harv = new Float32Array(nCars)
  }
  /** k : voiture ; carM : matrice monde (null = éteint) ; rearZ : position du feu (repère voiture, +z = arrière) */
  set(k: number, carM: THREE.Matrix4 | null, rearZ: number, v: number, dt: number, rain: number, limiter: boolean, t: number) {
    const pv = this.prevV[k]; this.prevV[k] = v
    const dec = pv < 0 || dt <= 0 ? 0 : (pv - v) / dt
    // récupération : décélération sensible à vitesse élevée (lever de pied / freinage), maintenue ~0,4 s
    this.harv[k] = dec > 2.5 && v > 25 ? 0.4 : Math.max(0, this.harv[k] - dt)
    const blink = (Math.floor(t * 8 + k * 0.37) & 1) ? 1 : 0.08
    let on = rain > 0.4 ? 1 : 0
    if (this.harv[k] > 0 || limiter) on = blink
    const a = this.on.array as Float32Array; a[k] = carM ? on : 0
    if (!carM || on <= 0.01) return
    this.p.set(0, 0.43, rearZ).applyMatrix4(carM)
    this.m.makeTranslation(this.p.x, this.p.y, this.p.z); this.mesh.setMatrixAt(k, this.m)
  }
  commit() { this.on.needsUpdate = true; this.mesh.instanceMatrix.needsUpdate = true }
}
