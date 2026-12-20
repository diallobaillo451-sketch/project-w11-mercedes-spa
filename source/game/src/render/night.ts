/** Nuit (Marina Bay) : lampadaires lumineux.
 *  - halos : tous les lampadaires dans un seul THREE.Points (sprite additif, taille bornée en pixels, HDR : le bloom fait le reste) ;
 *  - lumières réelles : un nombre FIXE de PointLight (le nombre de lumières est dans la clé de compilation des shaders → jamais
 *    de recompilation en course) posées sur les lampadaires les plus proches de la voiture → flaques de lumière sur la chaussée,
 *    les murs, les bâtiments et la voiture.
 *  Données : lamps.json = { n, p: [x, y, z, …] } (repère du jeu, mètres ; têtes de poteaux extraites du modèle par marina_lamps.py) ;
 *  Aucun pylône synthétique. Le champ statique reste indépendant des sources locales. */
import * as THREE from 'three'
/** réglages d'une scène de nuit (circuit.ts) ; chacun reste surchargeable par l'URL dans renderer.ts (?exp= ?sun= ?env= ?hemi= ?skyI= ?fog=…) */
export interface NightLook {
  /** lumière de lune : intensité (lux de la DirectionalLight) et teinte (0xRRGGBB) */
  moon: number; moonColor: number
  /** exposition (ACES), IBL du dôme, hémisphère, intensité du dôme de ciel, densité du brouillard exponentiel */
  exp: number; env: number; hemi: number; skyI: number; fog: number
  /** intensité du disque lunaire du dôme (uSunI ; 0 = pas de disque) */
  moonDisk: number
  /** halos : intensité (HDR) et rayon (m) ; lumières réelles : intensité (cd), portée (m) */
  glow: number; glowSize: number; lampI: number; lampRange: number
  lampColor?: number
  /** Segment lumineux de toiture en coordonnées monde, sans ajouter de mât. */
  canopy?: { a: [number, number, number]; b: [number, number, number]; intensity: number }
  /** étalonnage final (saturation, contraste) de la scène de nuit */
  sat?: number; con?: number
}

export interface LampData { n: number; p: number[] }
const VS = /* glsl */`
uniform float uScale, uSize, uMinPx, uMaxPx;
varying float vFade;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = max(-mv.z, 1.0);
  float px = 2.0 * uSize * uScale / d;
  gl_PointSize = clamp(px, uMinPx, uMaxPx);
  // plus petit que le plancher : même taille mais moins brillant (point lointain) ; tout près de la caméra : moins éblouissant
  vFade = clamp(px / uMinPx, 0.35, 1.0) * mix(0.3, 1.0, smoothstep(3.0, 16.0, d));
  gl_Position = projectionMatrix * mv;
}`
const FS = /* glsl */`
uniform vec3 uColor; uniform float uI;
varying float vFade;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 34.0), halo = exp(-r2 * 6.0) * 0.16;
  float f = (core * 5.0 + halo) * vFade * (1.0 - smoothstep(0.7, 1.0, r2));
  vec3 c = mix(uColor, vec3(1.0), clamp(core, 0.0, 1.0)) * f * uI;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

export class NightLamps {
  readonly group = new THREE.Group()
  /** lumières réelles (nombre fixe) */
  readonly lights: THREE.PointLight[] = []
  readonly n: number
  private pos: Float32Array
  private slot: Int32Array
  /** niveau de fondu de chaque lumière réelle (0 → 1) */
  private lvl: Float32Array
  private mats: THREE.ShaderMaterial[] = []
  private lampMat: THREE.ShaderMaterial
  private pts: THREE.Points
  private best: number[] = []; private bestD: number[] = []
  private look: NightLook
  private lampC: THREE.Color

  private glow(P: Float32Array, color: THREE.Color, size: number, intensity: number, name: string) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3))
    const mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uScale: { value: 900 }, uSize: { value: size }, uMinPx: { value: 5 }, uMaxPx: { value: 200 }, uColor: { value: color }, uI: { value: intensity } },
    })
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 5; pts.name = name
    this.group.add(pts); this.mats.push(mat)
    return { pts, mat }
  }

  constructor(data: LampData, look: NightLook, lightCount: number) {
    this.look = look
    this.lampC = new THREE.Color(look.lampColor ?? 0xffe9cc)
    const nl = Math.min(data.n, Math.floor(data.p.length / 3))
    this.n = nl
    this.pos = new Float32Array((nl + (look.canopy ? 1 : 0)) * 3)
    this.pos.set(data.p.slice(0, nl * 3))
    const lg = this.glow(this.pos.subarray(0, nl * 3), this.lampC.clone().lerp(new THREE.Color(1, 1, 1), 0.25), look.glowSize, look.glow, 'lamp_glow')
    this.pts = lg.pts; this.lampMat = lg.mat
    this.group.name = 'night_lamps'
    for (let i = 0; i < lightCount; i++) {
      const l = new THREE.PointLight(0xffe9cc, 0, look.lampRange, 2); l.castShadow = false; l.name = 'lamp_light_' + i
      this.lights.push(l); this.group.add(l)
    }
    this.slot = new Int32Array(lightCount).fill(-1); this.lvl = new Float32Array(lightCount)
  }

  update(focus: THREE.Vector3, cam: THREE.PerspectiveCamera, heightPx: number, dt = 1 / 60, banks?: THREE.Vector4[]) {
    const k = heightPx / 1080, scale = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2))
    for (const mt of this.mats) { const u = mt.uniforms; u.uScale.value = scale; u.uMinPx.value = Math.max(3, 5 * k); u.uMaxPx.value = 200 * k }
    const K = this.lights.length; if (!K) return
    const P = this.pos, fx = focus.x, fy = focus.y, fz = focus.z
    const best = this.best, bd = this.bestD; best.length = 0; bd.length = 0
    // A broad linear emitter is approximated by its closest point. It competes
    // for a slot, never spawns a halo or a light outside the fixed budget.
    const roof = this.look.canopy
    if (roof) {
      const { a, b } = roof, x = b[0]-a[0], z = b[2]-a[2]
      const t = THREE.MathUtils.clamp(((fx-a[0])*x+(fz-a[2])*z) / Math.max(1,x*x+z*z), 0, 1)
      P[this.n*3] = a[0]+x*t; P[this.n*3+1] = a[1]+(b[1]-a[1])*t; P[this.n*3+2] = a[2]+z*t
    }
    const limit = banks ? Math.max(K,banks.length+1) : K
    for (let i = 0; i < P.length / 3; i++) {
      const dx = P[i * 3] - fx, dy = P[i * 3 + 1] - fy, dz = P[i * 3 + 2] - fz, d = (dx * dx + dy * dy + dz * dz)
      if (best.length === limit && d >= bd[limit - 1]) continue
      let j = best.length < limit ? best.length : limit - 1
      while (j > 0 && bd[j - 1] > d) { if (j < limit) { best[j] = best[j - 1]; bd[j] = bd[j - 1] } j-- }
      best[j] = i; bd[j] = d
    }
    // Fade to zero at the next closest emitter, so swapping slots does not
    // cause a moving specular highlight to jump. Reuse the punctual sort.
    if (banks) {
      const cutoff = Math.min(42*42,bd[banks.length] ?? Infinity)
      for (let j=0;j<banks.length;j++) {
        const i=best[j]
        if (i===undefined) { banks[j].set(0,0,0,0); continue }
        const attenuation = 1-THREE.MathUtils.smoothstep(bd[j],cutoff*.42,Math.max(1,cutoff))
        banks[j].set(P[3*i],P[3*i+1],P[3*i+2],attenuation*Math.min(.8,100/Math.max(1,bd[j])))
      }
      best.length=Math.min(best.length,K)
    }
    // les sources déjà éclairées gardent leur lumière ; les nouvelles prennent les lumières libres (pas de saut de lumière, pas d'allocation)
    // phase 14 : plus de saut de lumière. Une source qui sort des plus proches s'éteint en fondu (≈ 0,4 s) avant de libérer sa lumière ;
    // une nouvelle s'allume en fondu ; l'intensité suit aussi la distance à la voiture (pleine à 0,45 × portée, nulle à 1,25 × portée).
    const S = this.slot, L = this.lvl, R = this.look.lampRange
    for (let s = 0; s < K; s++) if (S[s] >= 0 && best.indexOf(S[s]) < 0 && L[s] < 0.03) S[s] = -1
    for (const i of best) {
      if (S.includes(i)) continue
      const f = S.indexOf(-1); if (f < 0) break
      S[f] = i; L[f] = 0
    }
    const blend = 1 - Math.exp(-7.67 * Math.min(.1, Math.max(0, dt)))
    for (let q = 0; q < K; q++) {
      const l = this.lights[q], i = S[q]
      if (i < 0) { l.intensity = 0; continue }
      const want = best.indexOf(i) >= 0 ? 1 : 0
      L[q] += (want - L[q]) * blend
      const dx = P[i * 3] - focus.x, dz = P[i * 3 + 2] - focus.z, dd = Math.sqrt(dx * dx + dz * dz)
      const df = THREE.MathUtils.smoothstep(1.25 * R - dd, 0, 0.8 * R)
      l.position.set(P[i * 3], P[i * 3 + 1] - 0.6, P[i * 3 + 2]); l.intensity = (roof && i === this.n ? roof.intensity : this.look.lampI) * L[q] * df; l.color.copy(this.lampC)
    }
  }
  setGlow(v: number) { this.lampMat.uniforms.uI.value = v }
  dispose() { this.pts.geometry.dispose(); for (const m of this.mats) m.dispose(); for (const l of this.lights) l.dispose()
  }
}

/** lamps.json (têtes de lampadaires) ; null si absent → pas de halos ni de lumières (la scène reste éclairée par l'émission des matériaux) */
export async function loadLamps(url: string): Promise<LampData | null> {
  try {
    const r = await fetch(url); if (!r.ok) return null
    const d = await r.json() as LampData
    return Number.isInteger(d.n) && d.n > 0 && Array.isArray(d.p) && d.p.length === 3 * d.n && d.p.every(Number.isFinite) ? d : null
  } catch { return null }
}
