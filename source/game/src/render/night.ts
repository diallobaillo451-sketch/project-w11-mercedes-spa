/** Nuit (Marina Bay) : lampadaires lumineux.
 *  - halos : tous les lampadaires dans un seul THREE.Points (sprite additif, taille bornée en pixels, HDR : le bloom fait le reste) ;
 *  - lumières réelles : un nombre FIXE de PointLight (le nombre de lumières est dans la clé de compilation des shaders → jamais
 *    de recompilation en course) posées sur les lampadaires les plus proches de la voiture → flaques de lumière sur la chaussée,
 *    les murs, les bâtiments et la voiture.
 *  Données : lamps.json = { n, p: [x, y, z, …] } (repère du jeu, mètres ; têtes de poteaux extraites du modèle par marina_lamps.py) ;
 *  floods.json = { n, p, a } : mâts de projecteurs LED du vrai circuit (marina_night.py), dessinés en instances (mât + portique + panneau lumineux)
 *  avec un halo blanc par panneau ; leurs positions servent aussi aux lumières réelles. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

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
  /** projecteurs du vrai circuit (floods.json) : intensité des lumières réelles (× lampI), halos (× glow), couleurs LED (0xRRGGBB) */
  floodI?: number; floodGlow?: number; lampColor?: number; floodColor?: number
  /** étalonnage final (saturation, contraste) de la scène de nuit */
  sat?: number; con?: number
}

export interface LampData { n: number; p: number[] }
export interface FloodData { n: number; p: number[]; a: number[] }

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

/** hauteur de la tête de projecteur (m) au-dessus du pied du mât, et avance vers la piste */
const FLOOD_H = 11.2, FLOOD_FWD = 0.9

export class NightLamps {
  readonly group = new THREE.Group()
  /** lumières réelles (nombre fixe) */
  readonly lights: THREE.PointLight[] = []
  readonly n: number
  readonly nFloods: number
  private pos: Float32Array
  private wgt: Float32Array
  private nLamps: number
  private slot: Int32Array
  /** niveau de fondu de chaque lumière réelle (0 → 1) */
  private lvl: Float32Array
  private mats: THREE.ShaderMaterial[] = []
  private lampMat: THREE.ShaderMaterial; private floodMat: THREE.ShaderMaterial | null = null
  private pts: THREE.Points
  private best: number[] = []; private bestD: number[] = []
  private look: NightLook
  private lampC: THREE.Color; private floodC: THREE.Color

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

  constructor(data: LampData, look: NightLook, lightCount: number, floods: FloodData | null = null) {
    this.look = look
    this.lampC = new THREE.Color(look.lampColor ?? 0xffe9cc); this.floodC = new THREE.Color(look.floodColor ?? 0xf4f7ff)
    const nl = Math.min(data.n, Math.floor(data.p.length / 3))
    const nf = floods ? Math.min(floods.n, Math.floor(floods.p.length / 3), floods.a.length) : 0
    this.nLamps = nl; this.nFloods = nf; this.n = nl + nf
    this.pos = new Float32Array(this.n * 3); this.wgt = new Float32Array(this.n).fill(1)
    this.pos.set(data.p.slice(0, nl * 3), 0)
    const fp = new Float32Array(nf * 3), fa = floods?.a ?? []
    for (let i = 0; i < nf; i++) {
      const a = fa[i], x = floods!.p[i * 3] + Math.sin(a) * FLOOD_FWD, y = floods!.p[i * 3 + 1] + FLOOD_H, z = floods!.p[i * 3 + 2] + Math.cos(a) * FLOOD_FWD
      fp[i * 3] = x; fp[i * 3 + 1] = y; fp[i * 3 + 2] = z
      this.pos.set([x, y, z], (nl + i) * 3); this.wgt[nl + i] = look.floodI ?? 3
    }
    const lg = this.glow(this.pos.subarray(0, nl * 3), this.lampC.clone().lerp(new THREE.Color(1, 1, 1), 0.25), look.glowSize, look.glow, 'lamp_glow')
    this.pts = lg.pts; this.lampMat = lg.mat
    if (nf) {
      const fg = this.glow(fp, this.floodC.clone(), look.glowSize * 1.9, look.glow * (look.floodGlow ?? 1.6), 'flood_glow'); this.floodMat = fg.mat
      this.buildPylons(floods!)
    }
    this.group.name = 'night_lamps'
    for (let i = 0; i < lightCount; i++) {
      const l = new THREE.PointLight(0xffe9cc, 0, look.lampRange, 2); l.castShadow = false; l.name = 'lamp_light_' + i
      this.lights.push(l); this.group.add(l)
    }
    this.slot = new Int32Array(lightCount).fill(-1); this.lvl = new Float32Array(lightCount)
  }

  /** mâts de projecteurs : un mât + portique + boîtier (matériau métal sombre) et le panneau LED (émissif HDR → le bloom fait le halo), en instances */
  private buildPylons(f: FloodData) {
    const n = this.nFloods
    const pole = new THREE.CylinderGeometry(0.14, 0.22, FLOOD_H - 0.6, 8); pole.translate(0, (FLOOD_H - 0.6) / 2, 0)
    const beam = new THREE.BoxGeometry(5.8, 0.26, 0.26); beam.translate(0, FLOOD_H - 0.8, 0.1)
    const box = new THREE.BoxGeometry(5.6, 1.75, 0.34); box.rotateX(0.5); box.translate(0, FLOOD_H, 0.45)
    const led = new THREE.BoxGeometry(5.2, 1.4, 0.08); led.rotateX(0.5); led.translate(0, FLOOD_H - 0.1, 0.45 + 0.19)
    const body = mergeGeometries([pole, beam, box])!
    const bodyM = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.55, metalness: 0.6, emissive: 0x2a2f35, emissiveIntensity: 0.5 }), n)
    const ledM = new THREE.InstancedMesh(led, new THREE.MeshBasicMaterial({ color: new THREE.Color(5.5, 5.5, 5.2), toneMapped: false }), n)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      q.setFromAxisAngle(up, f.a[i]); v.set(f.p[i * 3], f.p[i * 3 + 1], f.p[i * 3 + 2]); m.compose(v, q, one)
      bodyM.setMatrixAt(i, m); ledM.setMatrixAt(i, m)
    }
    for (const im of [bodyM, ledM]) { im.frustumCulled = false; im.instanceMatrix.needsUpdate = true; im.castShadow = false; im.receiveShadow = false; this.group.add(im) }
    bodyM.name = 'flood_pylons'; ledM.name = 'flood_leds'
  }

  /** à chaque image : recale la taille des halos sur la résolution et attribue les lumières aux sources les plus proches du point `focus` */
  update(focus: THREE.Vector3, cam: THREE.PerspectiveCamera, heightPx: number) {
    const k = heightPx / 1080, scale = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2))
    for (const mt of this.mats) { const u = mt.uniforms; u.uScale.value = scale; u.uMinPx.value = Math.max(3, 5 * k); u.uMaxPx.value = 200 * k }
    const K = this.lights.length; if (!K) return
    const P = this.pos, fx = focus.x, fy = focus.y, fz = focus.z
    const best = this.best, bd = this.bestD; best.length = 0; bd.length = 0
    for (let i = 0; i < this.n; i++) {
      // les projecteurs pèsent plus : à distance égale ils gagnent contre un lampadaire
      const dx = P[i * 3] - fx, dy = P[i * 3 + 1] - fy, dz = P[i * 3 + 2] - fz, d = (dx * dx + dy * dy + dz * dz) / this.wgt[i]
      if (best.length === K && d >= bd[K - 1]) continue
      let j = best.length < K ? best.length : K - 1
      while (j > 0 && bd[j - 1] > d) { if (j < K) { best[j] = best[j - 1]; bd[j] = bd[j - 1] } j-- }
      best[j] = i; bd[j] = d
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
    for (let q = 0; q < K; q++) {
      const l = this.lights[q], i = S[q]
      if (i < 0) { l.intensity = 0; continue }
      const want = best.indexOf(i) >= 0 ? 1 : 0
      L[q] += (want - L[q]) * 0.12
      const fl = i >= this.nLamps, dx = P[i * 3] - focus.x, dz = P[i * 3 + 2] - focus.z, dd = Math.sqrt(dx * dx + dz * dz)
      const df = THREE.MathUtils.smoothstep(1.25 * R - dd, 0, 0.8 * R)
      l.position.set(P[i * 3], P[i * 3 + 1] - (fl ? 0.4 : 0.6), P[i * 3 + 2]); l.intensity = this.look.lampI * this.wgt[i] * L[q] * df; l.color.copy(fl ? this.floodC : this.lampC)
    }
  }
  setGlow(v: number) { this.lampMat.uniforms.uI.value = v; if (this.floodMat) this.floodMat.uniforms.uI.value = v * (this.look.floodGlow ?? 1.6) }
  dispose() { this.pts.geometry.dispose(); for (const m of this.mats) m.dispose(); for (const l of this.lights) l.dispose()
    this.group.traverse(o => { const m = o as THREE.InstancedMesh; if (m.isInstancedMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } }) }
}

/** lamps.json (têtes de lampadaires) ; null si absent → pas de halos ni de lumières (la scène reste éclairée par l'émission des matériaux) */
export async function loadLamps(url: string): Promise<LampData | null> {
  try {
    const r = await fetch(url); if (!r.ok) return null
    const d = await r.json() as LampData
    return Array.isArray(d.p) && d.p.length >= 3 ? d : null
  } catch { return null }
}

/** floods.json (mâts de projecteurs LED du vrai circuit) ; null si absent */
export async function loadFloods(url: string): Promise<FloodData | null> {
  try {
    const r = await fetch(url); if (!r.ok) return null
    const d = await r.json() as FloodData
    return Array.isArray(d.p) && Array.isArray(d.a) && d.p.length >= 3 ? d : null
  } catch { return null }
}
