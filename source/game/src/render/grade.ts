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
// The LUT runs after OutputPass, in display sRGB. Anchor black and white
// and vary the midtones without clipping the graphite paint or white ink.
type Grade = readonly [saturation: number, contrast: number, shadowR: number, shadowB: number, highR: number, highB: number]
const grades: Record<keyof Mood, Grade> = {
  sun: [1.035, .08, -.009, .012, .021, -.016],
  cloud: [.975, -.03, -.006, .010, .002, .005],
  rain: [.91, -.09, -.009, .019, -.004, .011],
  night: [1.035, .045, -.012, .024, .027, -.015],
}
const moods = ['sun','cloud','rain','night'] as const
function blendedGrade(mood: Mood) {
  const out = new Float32Array(6)
  const total = mood.sun + mood.cloud + mood.rain + mood.night || 1
  for (const key of moods) {
    for (let i = 0; i < out.length; i++) out[i] += grades[key][i] * mood[key] / total
  }
  return out
}
function gradeRGB(r: number, g: number, b: number, grade: Float32Array, out: number[]) {
  const y = .2126*r + .7152*g + .0722*b
  const shoulder = sm(.38, .94, y), toe = 1 - sm(.03,.46,y)
  const shape = 4*y*(1-y)
  const contrast = grade[1]*shape*(y-.5)
  const warmR = shape*(toe*grade[2]+shoulder*grade[4])
  const warmB = shape*(toe*grade[3]+shoulder*grade[5])
  out[0] = y + (r-y)*grade[0] + contrast + warmR
  out[1] = y + (g-y)*grade[0] + contrast - (.2126*warmR + .0722*warmB)/.7152
  out[2] = y + (b-y)*grade[0] + contrast + warmB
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
    const grade = blendedGrade(M)
    const d = this.tex.image.data as Uint8Array, o = [0, 0, 0]
    for (let bz = 0; bz < N; bz++) for (let gy = 0; gy < N; gy++) for (let rx = 0; rx < N; rx++) {
      gradeRGB(rx / (N - 1), gy / (N - 1), bz / (N - 1), grade, o); const i = ((bz * N + gy) * N + rx) * 4
      d[i] = Math.round(Math.min(1, Math.max(0, o[0])) * 255); d[i + 1] = Math.round(Math.min(1, Math.max(0, o[1])) * 255); d[i + 2] = Math.round(Math.min(1, Math.max(0, o[2])) * 255) }
    this.tex.needsUpdate = true
  }
}
