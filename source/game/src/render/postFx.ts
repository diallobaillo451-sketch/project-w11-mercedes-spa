/** ultra #3 + #10 : passe d'écran unique (composeur, donc Haute / Haute qualité seulement — l'iPhone en Performance n'a pas de composeur).
 *  · brume de chaleur des échappements (joueur + voiture la plus proche devant) : distorsion animée dans un panache qui monte et s'élargit ;
 *  · miroitement de l'asphalte chaud au ras de la piste devant la voiture (complète la brume d'horizon existante) ;
 *  · caméras TV : étalonnage retransmission (sans profondeur de champ : abandonnée) (courbe en S douce, hautes lumières chaudes,
 *    ombres légèrement bleutées, vignettage). Coût : 1 passe plein écran, coupée quand rien n'est actif. */
import * as THREE from 'three'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'

const FS = /* glsl */`
uniform sampler2D tDiffuse; uniform vec4 uEx; uniform vec4 uEx2; uniform float uT; uniform float uBc; uniform float uAsp; uniform float uRoad; uniform vec4 uSun;
varying vec2 vUv;
float plume(vec2 uv, vec4 e) {
  if (e.w <= 0.0) return 0.0;
  vec2 d = uv - e.xy; d.x *= uAsp;
  float up = max(0.0, d.y + e.z * 0.15);
  float w = e.z * (0.35 + up / e.z * 0.9);
  return e.w * exp(-(d.x * d.x) / (w * w)) * exp(-up / (e.z * 2.2)) * step(-e.z * 0.25, d.y);
}
void main() {
  vec2 uv = vUv;
  float k = plume(uv, uEx) + plume(uv, uEx2);
  // miroitement asphalte : bande basse de l'image, plus fort au loin (près de l'horizon de la route)
  k += uRoad * smoothstep(0.05, 0.3, uv.y) * (1.0 - smoothstep(0.3, 0.42, uv.y));
  if (k > 0.0) uv += vec2(sin(uv.y * 420.0 - uT * 23.0) * cos(uv.x * 160.0 + uT * 7.0), cos(uv.y * 300.0 - uT * 17.0)) * k;
  vec4 c = texture2D(tDiffuse, uv);
  // rayons crépusculaires : marche vers le soleil à l'écran ; seul le ciel très clair à moins de 0,22 écran du disque solaire émet
  // (les reflets de carrosserie ne font plus de traînées)
  if (uSun.z > 0.0) {
    vec2 dl = (uSun.xy - vUv) / 16.0; vec2 p = vUv + dl * fract(sin(dot(vUv, vec2(12.9, 78.2))) * 43758.5); float acc = 0.0, w = 1.0;
    for (int i = 0; i < 16; i++) { vec3 s = texture2D(tDiffuse, p).rgb; acc += min(max(dot(s, vec3(0.2126, 0.7152, 0.0722)) - 2.5, 0.0), 1.5) * w * smoothstep(0.22, 0.04, length((p - uSun.xy) * vec2(uAsp, 1.0))); w *= 0.93; p += dl; }
    float fall = 1.0 - smoothstep(0.0, 0.9, length((vUv - uSun.xy) * vec2(uAsp, 1.0)));
    c.rgb += vec3(1.0, 0.86, 0.66) * acc / 16.0 * uSun.z * fall * 0.5;
  }
  if (uBc > 0.0) {
    vec3 t = c.rgb / (1.0 + c.rgb);
    float l = dot(t, vec3(0.2126, 0.7152, 0.0722));
    vec3 s = t * t * (3.0 - 2.0 * t);
    t = mix(t, s, 0.35 * uBc);
    t *= mix(vec3(0.97, 1.0, 1.05), vec3(1.05, 1.0, 0.94), smoothstep(0.15, 0.75, l)) * uBc + (1.0 - uBc);
    vec2 v = vUv - 0.5; t *= 1.0 - uBc * 0.32 * dot(v, v) * 2.0;
    t = clamp(t, 0.0, 0.999); c.rgb = t / (1.0 - t);
  }
  gl_FragColor = c;
}`

export class PostFx {
  pass: ShaderPass
  U: Record<string, THREE.IUniform>
  constructor() {
    this.pass = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uEx: { value: new THREE.Vector4() }, uEx2: { value: new THREE.Vector4() }, uT: { value: 0 }, uBc: { value: 0 }, uAsp: { value: 1 }, uRoad: { value: 0 }, uSun: { value: new THREE.Vector4() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: FS,
    })
    this.U = this.pass.uniforms
  }
  private v = new THREE.Vector3(); private w = new THREE.Vector3()
  /** panache d'un échappement : position monde → écran ; taille selon la distance ; intensité selon chaleur / vitesse */
  exhaust(slot: 'uEx' | 'uEx2', p: THREE.Vector3 | null, cam: THREE.PerspectiveCamera, k: number) {
    const u = this.U[slot].value as THREE.Vector4
    if (!p || k <= 0) { u.w = 0; return }
    this.v.copy(p).applyMatrix4(cam.matrixWorldInverse)
    if (this.v.z > -0.5) { u.w = 0; return }   // derrière la caméra
    const dist = -this.v.z
    this.w.copy(p).project(cam)
    if (Math.abs(this.w.x) > 1.2 || Math.abs(this.w.y) > 1.2) { u.w = 0; return }
    const size = Math.min(0.25, 0.45 / dist / Math.tan(cam.fov * Math.PI / 360))
    u.set(this.w.x * 0.5 + 0.5, this.w.y * 0.5 + 0.5, size * 0.5, k * 0.0035 * Math.min(1, 6 / dist + 0.25))
  }
  sun(x: number, y: number, k: number) { (this.U.uSun.value as THREE.Vector4).set(x, y, k, 0) }
  frame(t: number, aspect: number, road: number, broadcast: number) {
    this.U.uT.value = t; this.U.uAsp.value = aspect; this.U.uRoad.value = road; this.U.uBc.value = broadcast
    const ex1 = this.U.uEx.value as THREE.Vector4, ex2 = this.U.uEx2.value as THREE.Vector4
    this.pass.enabled = ex1.w > 0 || ex2.w > 0 || road > 0 || broadcast > 0 || (this.U.uSun.value as THREE.Vector4).z > 0
  }
}
