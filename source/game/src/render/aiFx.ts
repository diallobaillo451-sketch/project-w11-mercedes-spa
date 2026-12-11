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

/** Feux arrière FIA (joueur et IA) : la LED centrale de pluie sur la structure anti-crash + les deux LED des dérives
 *  d'aileron arrière. Trois halos par voiture, orientés caméra, dans UNE InstancedMesh (1 appel de rendu) :
 *  - noyau opaque rouge/blanc chaud (mélange normal) → lisible en plein jour, pas seulement de nuit ;
 *  - halo large (« bloom » factice, sans passe de post-traitement) → lisible à travers les gerbes d'eau ;
 *  - dessiné après les particules, légèrement avancé vers la caméra, mais testé en profondeur (la caisse le masque de face).
 *  Positions dans le repère de la voiture : la mesh est soit enfant de la voiture (joueur), soit placée par la matrice
 *  monde de la voiture (IA) → les feux suivent exactement la voiture, à tous les LOD et dans toutes les caméras.
 *  Allumage : continu sous la pluie (pas de clignotement), clignote à 4 Hz en récupération d'énergie sur le sec et au
 *  limiteur de la voie des stands. */
const RL_VS = /* glsl */`
attribute float aOn; attribute float aSize;
varying float vOn; varying vec2 vUv;
void main(){
  vOn = aOn; vUv = position.xy;
  vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float sz = aSize * (1.0 + 0.045 * min(120.0, -c.z));
  c.xy += position.xy * sz; c.z += 0.12;
  gl_Position = aOn > 0.01 ? projectionMatrix * c : vec4(2.0, 2.0, 2.0, 1.0);
}`
const RL_FS = /* glsl */`
varying float vOn; varying vec2 vUv;
void main(){
  float r = length(vUv) * 2.0; if (r > 1.0) discard;
  float core = smoothstep(0.26, 0.08, r), halo = pow(1.0 - r, 2.2);
  vec3 col = mix(vec3(1.0, 0.03, 0.02), vec3(1.0, 0.55, 0.45), core * 0.7);
  gl_FragColor = vec4(col * (1.0 + core), clamp(core + halo * 0.8, 0.0, 1.0) * vOn);
}`
/** positions des 3 feux dans le repère voiture (+z = arrière) */
export interface RearLightPos { cz: number; cy: number; ex: number; ey: number; ez: number }
export const W11_REAR: RearLightPos = { cz: 2.63, cy: 0.44, ex: 0.5, ey: 0.85, ez: 2.665 }
export function rearLightOn(rain: number, harvesting: boolean, limiter: boolean, t: number, phase = 0) {
  const blink = (Math.floor(t * 8 + phase) & 1) ? 1 : 0.12
  if (limiter) return blink
  if (rain > 0.4) return 1
  return harvesting ? blink : 0
}
export class RearLights {
  mesh: THREE.InstancedMesh
  private on: THREE.InstancedBufferAttribute
  private m = new THREE.Matrix4(); private p = new THREE.Vector3()
  private prevV: Float32Array; private harv: Float32Array
  constructor(nCars: number) {
    const g = new THREE.PlaneGeometry(1, 1), n = nCars * 3
    this.on = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); this.on.setUsage(THREE.DynamicDrawUsage)
    const size = new Float32Array(n); for (let k = 0; k < n; k++) size[k] = k % 3 === 0 ? 0.2 : 0.15
    g.setAttribute('aOn', this.on); g.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 1))
    const mat = new THREE.ShaderMaterial({ vertexShader: RL_VS, fragmentShader: RL_FS, transparent: true, depthWrite: false, toneMapped: false })
    this.mesh = new THREE.InstancedMesh(g, mat, n); this.mesh.frustumCulled = false; this.mesh.name = 'rear_rain_lights'; this.mesh.renderOrder = 12
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.prevV = new Float32Array(nCars).fill(-1); this.harv = new Float32Array(nCars)
  }
  /** récupération d'énergie déduite de la décélération (IA) : maintenue ≈ 0,4 s */
  harvest(k: number, v: number, dt: number) {
    const pv = this.prevV[k]; this.prevV[k] = v
    const dec = pv < 0 || dt <= 0 ? 0 : (pv - v) / dt
    this.harv[k] = dec > 2.5 && v > 25 ? 0.4 : Math.max(0, this.harv[k] - dt)
    return this.harv[k] > 0
  }
  /** carM : matrice monde de la voiture (null = éteint), ou identité si la mesh est enfant de la voiture */
  set(k: number, carM: THREE.Matrix4 | null, P: RearLightPos, on: number) {
    const a = this.on.array as Float32Array, lit = carM && on > 0.01 ? on : 0
    a[k * 3] = a[k * 3 + 1] = a[k * 3 + 2] = lit
    if (!lit || !carM) return
    for (let j = 0; j < 3; j++) {
      if (j === 0) this.p.set(0, P.cy, P.cz); else this.p.set(j === 1 ? -P.ex : P.ex, P.ey, P.ez)
      this.p.applyMatrix4(carM); this.m.makeTranslation(this.p.x, this.p.y, this.p.z); this.mesh.setMatrixAt(k * 3 + j, this.m)
    }
  }
  commit() { this.on.needsUpdate = true; this.mesh.instanceMatrix.needsUpdate = true }
}
