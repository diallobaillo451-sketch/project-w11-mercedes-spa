/** Étalonnage par météo (plan PBR point 7) : LUT 3D (24³) générée à la volée et mélangée selon la météo réelle de la course —
 *  soleil (hautes lumières chaudes, ombres légèrement sarcelle, +8 % de saturation), couvert (plus froid, plus doux), pluie (bleu-gris,
 *  saturation −15 %, noirs relevés comme sous un ciel bas), nuit (ombres bleu nuit / lumières sodium orangées, noirs profonds :
 *  l'équilibre chaud / froid des courses de nuit). Recalculée seulement quand la météo change (≈ 14 k texels, < 2 ms).
 *  Appliquée en Haute/Ultra (après la passe de sortie du composeur) ; Performance/Équilibré gardent l'étalonnage analytique du
 *  shader (même humeur jour/nuit, figée au chargement). ?lut=0 pour comparer. */
import * as THREE from 'three'
import { LUTPass } from 'three/addons/postprocessing/LUTPass.js'

export interface Mood { sun: number; cloud: number; rain: number; night: number }
const N = 24
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
function gradeRGB(r: number, g: number, b: number, M: Mood, out: number[]) {
  const W = M.sun + M.cloud + M.rain + M.night || 1
  let R = 0, G = 0, B = 0
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, sh = 1 - sm(0.0, 0.5, Y), hi = sm(0.45, 1.0, Y)
  const apply = (w: number, sat: number, con: number, lift: number, shT: number[], hiT: number[]) => {
    if (w <= 0) return
    let x = Y + (r - Y) * sat, y = Y + (g - Y) * sat, z = Y + (b - Y) * sat
    x += shT[0] * sh + hiT[0] * hi; y += shT[1] * sh + hiT[1] * hi; z += shT[2] * sh + hiT[2] * hi
    const c = (v: number) => { v = Math.max(0, v); const s = 0.5 + (v - 0.5) * con; return lift + (1 - lift) * Math.min(1, Math.max(0, s)) }
    R += c(x) * w; G += c(y) * w; B += c(z) * w
  }
  apply(M.sun / W, 1.08, 1.06, 0.0, [-0.012, 0.004, 0.018], [0.03, 0.012, -0.022])
  apply(M.cloud / W, 0.97, 1.02, 0.008, [-0.006, 0.002, 0.014], [0.0, 0.004, 0.012])
  apply(M.rain / W, 0.85, 0.97, 0.02, [-0.01, 0.006, 0.026], [-0.01, 0.0, 0.018])
  apply(M.night / W, 1.1, 1.1, 0.0, [-0.02, 0.0, 0.04], [0.045, 0.018, -0.03])
  out[0] = R; out[1] = G; out[2] = B
}
export class WeatherGrade {
  pass: LUTPass
  private tex: THREE.Data3DTexture
  private last: Mood = { sun: -1, cloud: -1, rain: -1, night: -1 }
  constructor(intensity = 1) {
    const d = new Uint8Array(N * N * N * 4).fill(255)
    this.tex = new THREE.Data3DTexture(d, N, N, N); this.tex.format = THREE.RGBAFormat; this.tex.type = THREE.UnsignedByteType
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.wrapS = this.tex.wrapT = this.tex.wrapR = THREE.ClampToEdgeWrapping; this.tex.unpackAlignment = 1
    this.pass = new LUTPass({ lut: this.tex, intensity })
  }
  disposeTexture() { this.tex.dispose() }
  static mood(env: { rainRate: number; cloud: number }, night: boolean): Mood {
    if (night) return { sun: 0, cloud: 0, rain: Math.min(1, env.rainRate / 4) * 0.5, night: 1 }
    const rain = Math.min(1, env.rainRate / 3), cloud = Math.max(0, Math.min(1, (env.cloud - 0.3) / 0.6)) * (1 - rain)
    return { sun: Math.max(0, 1 - cloud - rain), cloud, rain, night: 0 }
  }
  update(M: Mood) {
    const L = this.last
    if (Math.abs(M.sun - L.sun) + Math.abs(M.cloud - L.cloud) + Math.abs(M.rain - L.rain) + Math.abs(M.night - L.night) < 0.04) return
    this.last = { ...M }
    const d = this.tex.image.data as Uint8Array, o = [0, 0, 0]
    for (let bz = 0; bz < N; bz++) for (let gy = 0; gy < N; gy++) for (let rx = 0; rx < N; rx++) {
      gradeRGB(rx / (N - 1), gy / (N - 1), bz / (N - 1), M, o); const i = ((bz * N + gy) * N + rx) * 4
      d[i] = Math.round(Math.min(1, Math.max(0, o[0])) * 255); d[i + 1] = Math.round(Math.min(1, Math.max(0, o[1])) * 255); d[i + 2] = Math.round(Math.min(1, Math.max(0, o[2])) * 255) }
    this.tex.needsUpdate = true
  }
}
