/** Phase 10 · rôle des matériaux de sol d'après la PHYSIQUE, pas d'après leur nom.
 *  Beaucoup de circuits convertis nomment leurs matériaux « Sepang691Mtl_86 », « tentrail_32 », « PAT_rolex.004_24 »… :
 *  les règles par nom (asphalt.ts, detail.ts) ne les reconnaissent pas → piste lisse et floue, herbe sans détail.
 *  Ici on échantillonne le centre des triangles horizontaux de chaque matériau et on lit le type de sol de la grille physique
 *  (1 asphalte, 2 vibreur, 3 zone peinte, 4 herbe, 5 gravier) : le type majoritaire donne le rôle. Les votes s'additionnent
 *  d'une tuile à l'autre (même nom de matériau). Hors de la grille, le plus grand matériau horizontal = « terrain ».
 *  Ensuite : teinte d'albédo calibrée par circuit (herbe selon le climat, sable de Bahreïn, dégagements Yas en Pantone 321).
 *  Coût : uniquement au chargement (≤ 240 triangles lus par mesh), aucune passe de rendu en plus. */
import * as THREE from 'three'
import { newSample, type TrackSurface } from '../track/surface.ts'

export type GroundRole = 'track' | 'runoff' | 'kerb' | 'paint' | 'grass' | 'gravel' | 'terrain'
/** circuits de référence : surfaces déjà bonnes, on n'y touche pas (Spa, Barcelone, Silverstone) */
export const GROUND_KEEP = new Set(['spa', 'barcelona', 'silverstone'])

type Votes = { kerb?: boolean; n: number; t: number[]; ro: number; off: number; area: number; mean: THREE.Color | null }
const VOTES = new Map<string, Map<string, Votes>>()   // circuit → nom de matériau → votes
const base = (n: string) => n.replace(/\.\d+$/, '')
// Small horizontal surfaces on barriers and infrastructure can sit less
// than 60 cm above the physical track. Their centres are not road samples.
// In particular, Interlagos shares the base name "props" across 8 atlases.
const nonGround = new Set(['props','building','houses','barrier','stand','grandstand',
  'fence','glass','banner','tree','trees','treesline','crowd','bush','bushes','lamp','ledshow','seats'])

/** teintes cibles (sRGB, moyenne vue de loin), calibrées sur photos réelles ; s = force du rapprochement (0 = inchangé) */
type Tint = { c: number; s: number }
const T = (c: number, s: number): Tint => ({ c, s })
export const GROUND_TINT: Record<string, Partial<Record<'grass' | 'terrain' | 'gravel' | 'runoff' | 'paint', Tint>>> = {
  // tempéré humide : vert profond, un peu bleuté
  monza: { grass: T(0x56683a, 0.45) }, imola: { grass: T(0x55683a, 0.45) }, nurburgring: { grass: T(0x506438, 0.4) },
  redbull: { grass: T(0x56693a, 0.45), gravel: T(0x9a9587, 0.35) },
  // tropical : vert dense et chaud (Sepang, Interlagos — herbe grise corrigée), Shanghai plus terne
  sepang: { grass: T(0x566d34, 0.5), gravel: T(0xa8916c, 0.3) },
  interlagos: { grass: T(0x587035, 0.85), terrain: T(0x5d6a3c, 0.7) },
  shanghai: { grass: T(0x5a6838, 0.45) }, montreal: { grass: T(0x54683a, 0.45) }, magnycours: { grass: T(0x57693a, 0.45), gravel: T(0x9c968a, 0.3) }, marina: { grass: T(0x4f6234, 0.4) },
  // méditerranéen / continental sec : vert jaunâtre
  hungaroring: { grass: T(0x66693c, 0.5), gravel: T(0xa39a86, 0.3) }, albertpark: { grass: T(0x646b3c, 0.5) },
  // désert : pelouse irriguée, sable beige pâle (Bahreïn), dégagements « Yas blue » Pantone 321
  bahrain: { grass: T(0x587236, 0.25), terrain: T(0xcdb894, 0.85), gravel: T(0xc8b38c, 0.6) },
  yas: { grass: T(0x587236, 0.25), gravel: T(0xc9b48e, 0.5) },
}
/** dégagements peints : couleur cible (Yas : Pantone 321 C ≈ #008C95, mesuré sur le site du peintre Roadgrip) */
// valeur d'albédo compensée : de nuit, l'éclairage bleuté des projecteurs et de la lune décale le rendu vers le bleu ;
// 0x00a487 donne à l'écran le turquoise du Pantone 321 (mesuré sur capture : vert ≈ bleu)
const PAINT_TARGET: Record<string, number> = { yas: 0x00a487 }

const lin = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
let cv: HTMLCanvasElement | null = null
/** moyennes sRGB précalculées par texture (tex/means.json, tools/tex_means.py) : seules lisibles avec KTX2 sur iPhone */
let MEANS: Record<string, [number, number, number]> = {}
export function setTexMeans(m: Record<string, [number, number, number]>) { MEANS = m || {} }
export function resetGround(cid: string) { VOTES.delete(cid); setTexMeans({}) }
function meanColor(mt: THREE.MeshStandardMaterial): THREE.Color | null {
  const c = mt.color.clone(), im = mt.map?.image as CanvasImageSource & { width?: number } | undefined
  if (!mt.map) return c
  const pre = MEANS[mt.map.userData.texHash as string]
  if (pre) return new THREE.Color().setRGB(pre[0] / 255, pre[1] / 255, pre[2] / 255, THREE.SRGBColorSpace).multiply(c)
  try {
    if (!im || !(im as { width?: number }).width) return null
    cv ??= document.createElement('canvas'); cv.width = cv.height = 8
    const x = cv.getContext('2d', { willReadFrequently: true })!; x.clearRect(0, 0, 8, 8); x.drawImage(im, 0, 0, 8, 8)
    const d = x.getImageData(0, 0, 8, 8).data; const a = [0, 0, 0]
    for (let i = 0; i < 256; i += 4) { a[0] += d[i]; a[1] += d[i + 1]; a[2] += d[i + 2] }
    const t = new THREE.Color().setRGB(a[0] / 64 / 255, a[1] / 64 / 255, a[2] / 64 / 255, THREE.SRGBColorSpace)
    return t.multiply(c)
  } catch { return null }
}

/** vote des matériaux d'une tuile (à appeler avant applyAsphalt / applyDetail) */
export function classifyGround(root: THREE.Object3D, surf: TrackSurface, cid: string) {
  let V = VOTES.get(cid); if (!V) VOTES.set(cid, V = new Map())
  const smp = newSample(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3()
  const dMax = surf.D0 + surf.ND * surf.DS
  root.updateMatrixWorld(true)
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return
    const g = m.geometry as THREE.BufferGeometry, pos = g.getAttribute('position'); if (!pos) return
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]
    const idx = g.getIndex(), nTri = (idx ? idx.count : pos.count) / 3
    const groups = g.groups.length ? g.groups : [{ start: 0, count: nTri * 3, materialIndex: 0 }]
    let hint = -1
    for (const gr of groups) {
      const mt = mats[gr.materialIndex ?? 0]; if (!mt || !mt.isMeshStandardMaterial) continue
      if(nonGround.has(mt.userData.w11_class))continue
      const k = base(mt.name || '?'); let e = V.get(k); if (!e) V.set(k, e = { n: 0, t: [0, 0, 0, 0, 0, 0, 0, 0], ro: 0, off: 0, area: 0, mean: null })
      // Kerbs are narrower than the sampling grid on some imported circuits.
      if (mt.userData.w11_class === 'kerb') e.kerb = true
      if (!e.mean) e.mean = meanColor(mt)
      const nt = Math.floor(gr.count / 3), step = Math.max(1, Math.floor(nt / 240))
      for (let t = 0; t < nt; t += step) {
        const i0 = gr.start + t * 3, v = (q: number) => idx ? idx.getX(i0 + q) : i0 + q
        a.fromBufferAttribute(pos, v(0)).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(pos, v(1)).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(pos, v(2)).applyMatrix4(m.matrixWorld)
        u.subVectors(b, a); w.subVectors(c, a); u.cross(w); const ar = u.length() / 2; if (ar < 1e-4 || Math.abs(u.y) / (2 * ar) < 0.85) continue
        const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3
        const s = surf.sample(x, z, hint, smp); hint = s.i
        if (Math.abs(s.d) > dMax - surf.DS) { e.off++; e.area += ar * step; continue }
        if (Math.abs(y - s.h) > 0.6) continue   // passerelles, toits, tribunes au-dessus de la piste
        e.t[s.type]++; e.n++; e.area += ar * step
        if (s.type === 1 && Math.abs(s.d) > (s.d > 0 ? surf.wr[s.i] : surf.wl[s.i]) + 1.5) e.ro++
      }
    }
  })
}

const ROLE_OF_TYPE: (GroundRole | null)[] = [null, 'track', 'kerb', 'paint', 'grass', 'gravel', null, null]
/** rôle décidé (≥ 60 % des échantillons sur un même type, ≥ 12 échantillons) ; « runoff » = asphalte surtout hors des bords */
export function groundRole(cid: string | undefined, name: string): GroundRole | null {
  if (!cid) return null
  const e = VOTES.get(cid)?.get(base(name)); if (!e) return null
  if (e.kerb) return 'kerb'
  if (e.n < 12) {
    // terrain : grand matériau horizontal hors de la grille physique (désert de Bahreïn, collines d'Interlagos)
    return e.off > 60 && e.area > 2e5 ? 'terrain' : null
  }
  let best = 1; for (let k = 2; k < 6; k++) if (e.t[k] > e.t[best]) best = k
  if (e.t[best] < 0.6 * e.n) return e.off > 60 && e.area > 2e5 ? 'terrain' : null
  if (best === 1 && e.ro > 0.6 * e.t[1]) return 'runoff'
  return ROLE_OF_TYPE[best]
}

/** teinte calibrée par rôle et par circuit, appliquée une fois sur la couleur du matériau (pas de coût de rendu) */
export function tintGround(mt: THREE.MeshStandardMaterial, cid: string) {
  if (mt.userData.gtint || GROUND_KEEP.has(cid)) return
  const role = groundRole(cid, mt.name); if (!role) return
  const e = VOTES.get(cid)?.get(base(mt.name)), M = e?.mean
  if (!M || lin(M) < 0.004) return
  let tgt: THREE.Color | null = null, s = 0, keepLum = 0.5
  if (role === 'paint' && PAINT_TARGET[cid] !== undefined) {
    // zone peinte : seulement si elle est déjà colorée (pas les zébras blancs ni l'asphalte gris)
    const hsl = { h: 0, s: 0, l: 0 }; M.clone().convertLinearToSRGB().getHSL(hsl)
    if (hsl.s > 0.18 && hsl.h > 0.42 && hsl.h < 0.72) { tgt = new THREE.Color(PAINT_TARGET[cid]); s = 1.0; keepLum = 0.15 }
  } else if (role === 'grass' || role === 'terrain' || role === 'gravel') {
    // herbe : luminance d'origine entièrement conservée (seules teinte et saturation bougent → pas d'herbe jaunie ni fluo) ;
    // terrain et gravier : la clarté suit en partie la cible (sable pâle de Bahreïn)
    const t = GROUND_TINT[cid]?.[role]; if (t) { tgt = new THREE.Color(t.c); s = t.s; keepLum = role === 'grass' ? 1 : 0.5 }
  }
  if (!tgt || s <= 0) return
  mt.userData.gtint = role
  // multiplicateur = cible / moyenne actuelle (linéaire), luminance d'origine en partie conservée → pas de sursaturation
  const tl = lin(tgt), ml = lin(M), adj = Math.pow(ml / Math.max(tl, 1e-4), keepLum)
  const k = new THREE.Color(tgt.r * adj / Math.max(M.r, 1e-3), tgt.g * adj / Math.max(M.g, 1e-3), tgt.b * adj / Math.max(M.b, 1e-3))
  const f = (x: number) => Math.min(2.2, Math.max(0.4, 1 + (x - 1) * s))
  mt.color.setRGB(mt.color.r * f(k.r), mt.color.g * f(k.g), mt.color.b * f(k.b))
}
/** journal (debug) : rôles décidés pour le circuit */
export function groundReport(cid: string) {
  const V = VOTES.get(cid); if (!V) return {}
  const out: Record<string, string> = {}; for (const k of V.keys()) { const r = groundRole(cid, k); if (r) out[k] = r }
  return out
}
;(globalThis as unknown as { __groundRoles: typeof groundReport }).__groundRoles = groundReport
