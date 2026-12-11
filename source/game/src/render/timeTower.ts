/** Tours de chronométrage du décor rendues vivantes : la texture d'origine est redessinée dans un canvas et les cases
 *  (n° des 10 premiers, tour en cours) reçoivent les chiffres du classement réel, façon afficheur à LED jaunes.
 *  Seulement là où le circuit en possède une (Nürburgring « timetower ») ; coût : un canvas 512², redessiné quand l'ordre change. */
import { urlQ } from '../urlq.ts'
import * as THREE from 'three'
import type { RaceSim } from '../race/sim.ts'
type Box = [number, number, number, number]   // x0, y0, x1, y1 (pixels de la texture d'origine)
interface Panel { lap: Box; rows: Box[]; digits: number; color: string; bg: string }
interface Spec { mat: RegExp; img: string; size: number; panels: Panel[]; base?: number; emi?: number; extra?: (c: CanvasRenderingContext2D, k: number, sim: RaceSim | null) => void }
const rowsL: Box[] = [[163, 189], [195, 222], [229, 256], [262, 290], [295, 323], [328, 357], [361, 390], [395, 422], [429, 456], [462, 490]].map(([a, b]) => [77, a, 181, b])
const rowsR: Box[] = [[107, 133], [139, 165], [173, 199], [205, 231], [238, 264], [267, 296], [304, 330], [335, 361], [369, 396], [401, 427]].map(([a, b]) => [276, a, 326, b])
export const TOWERS: Record<string, Spec> = {
  nurburgring: { mat: /^timetower/i, img: 'tex/fefd2e65f22688a1.webp', size: 512, panels: [
    { lap: [77, 115, 181, 141], rows: rowsL, digits: 3, color: '#ffd23a', bg: '#141414' },
    { lap: [276, 59, 326, 85], rows: rowsR, digits: 3, color: '#ffd23a', bg: '#0c0f12' }] },
  // Imola : vérifié en jeu, le « Main_board » n'est que le portique de départ (cadre noir + boîtiers des feux) ; les cases TIME/LAP et le logo
  // d'Austin de son atlas ne sont pas visibles sur le modèle → pas de tableau à animer
}
class Live {
  cv = document.createElement('canvas'); cx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; base: HTMLImageElement | null = null; key = ''; acc = 1
  spec: Spec
  constructor(spec: Spec, dir: string) {
    this.spec = spec
    this.cv.width = this.cv.height = spec.size; this.cx = this.cv.getContext('2d')!
    this.tex = new THREE.CanvasTexture(this.cv); this.tex.flipY = false; this.tex.colorSpace = THREE.SRGBColorSpace
    this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping; this.tex.anisotropy = 4
    const im = new Image(); im.onload = () => { this.base = im; this.key = ''; this.draw(null) }; im.src = dir + spec.img
  }
  draw(sim: RaceSim | null) {
    if (!this.base) return
    const A = sim ? sim.ordered().slice(0, 10) : [], lap = sim ? Math.min(sim.laps, sim.leader().laps + 1) : 0
    const key = A.map(r => r.num).join(',') + '|' + lap + '|' + (sim ? sim.leader().last : 0); if (key === this.key) return; this.key = key
    const c = this.cx, S = this.spec.size; c.drawImage(this.base, 0, 0, S, S)
    if (this.spec.extra) this.spec.extra(c, S / (this.spec.base ?? S), sim)
    for (const P of this.spec.panels) {
      const put = ([x0, y0, x1, y1]: Box, txt: string) => {
        c.fillStyle = P.bg; c.fillRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1)
        const h = y1 - y0 + 1; c.font = `bold ${Math.round(h * 0.86)}px "DejaVu Sans Mono", Menlo, monospace`; c.textAlign = 'right'; c.textBaseline = 'middle'
        c.fillStyle = 'rgba(255,210,58,0.10)'; c.fillText('8'.repeat(P.digits), x1 - 2, y0 + h * 0.54)   // segments éteints
        c.shadowColor = P.color; c.shadowBlur = 3; c.fillStyle = P.color; c.fillText(txt, x1 - 2, y0 + h * 0.54); c.shadowBlur = 0
      }
      put(P.lap, lap ? String(lap) : '')
      P.rows.forEach((b, i) => put(b, A[i] ? String(A[i].num) : ''))
    }
    this.tex.needsUpdate = true
  }
}
const live = new Map<string, Live>()
/** à appeler sur chaque tuile chargée : remplace la texture des tours de chronométrage du circuit */
export function hookTimeTower(root: THREE.Object3D, cid: string, sceneDir: string) {
  const spec = TOWERS[cid]; if (!spec || urlQ().get('ttower') === '0') return
  root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
    for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
      if (!spec.mat.test(mt.name || '') || mt.userData.ttower) continue
      let L = live.get(cid); if (!L) { L = new Live(spec, sceneDir); live.set(cid, L) }
      mt.userData.ttower = true; mt.map = L.tex; mt.emissive = new THREE.Color(1, 1, 1); mt.emissiveMap = L.tex; mt.emissiveIntensity = spec.emi ?? 0.18; mt.needsUpdate = true } })
}
/** classement en direct (4 Hz) */
export function updateTimeTowers(sim: RaceSim | null, dt: number) { for (const L of live.values()) { L.acc += dt; if (L.acc < 0.25) continue; L.acc = 0; L.draw(sim) } }
export function resetTimeTowers() { for (const L of live.values()) L.tex.dispose(); live.clear() }
