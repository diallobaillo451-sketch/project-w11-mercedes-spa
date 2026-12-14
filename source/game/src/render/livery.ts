/** Livrées 2020 : association des matériaux LOD aux matériaux haute définition.
 *  Le nom exact rate souvent (suffixe .L1, rôle seul). On retombe alors sur le rôle
 *  (peinture, carbone, pneu, jante, décal, feu). Une peinture à metalness 0,8 sous le ciel
 *  HDRI sort argentée : on la ramène à une peinture vernie (métal bas + clearcoat). */
import * as THREE from 'three'

export type Pbr = THREE.MeshStandardMaterial

export function matRole(name: string): string {
  const n = name.toLowerCase()
  if (/paint|merc1|livery/.test(n)) return 'paint'
  if (/carbon/.test(n)) return 'carbon'
  if (/tyre|tire|pneu/.test(n)) return 'tyre'
  if (/hub|rim/.test(n) && !/blur/.test(n)) return 'hub'
  if (/decal|logo|number|stripe|werace/.test(n)) return 'decal'
  if (/light|led|lamp/.test(n)) return 'light'
  if (/disc|brake/.test(n)) return 'disc'
  if (/glass|visor/.test(n)) return 'glass'
  if (/caliper/.test(n)) return 'caliper'
  return 'other'
}
export function normMat(name: string) {
  return name.toLowerCase().replace(/(\.\d+)+$/g, '').replace(/\.l\d+$/i, '').replace(/_l\d+$/i, '')
}

/** Peinture et carbone « ultra » (plan PBR points 1 et 8), appliqués à TOUTES les équipes (joueur et IA, tous LOD) :
 *  - peinture : laque non métallique, base 0,30–0,40 de rugosité, spéculaire 1, vernis plein (clearcoat 1, rugosité 0,03–0,08),
 *    reflets d'environnement à 1, micro-relief « peau d'orange » du vernis (carte normale de vernis) en Haute/Ultra ;
 *  - carbone : trame sergé 2×2 en carte normale (si le modèle n'en a pas), vernis 1 à 0,03 de rugosité, base 0,32–0,45.
 *  Niveau par préréglage (setPaintTier, appelé par le renderer) : Performance garde un vernis un peu plus large (moins de
 *  scintillement sur un écran 6,1"), Haute/Ultra le plus riche. L'ancienne laque mate (rugosité ≥ 0,55, vernis 0,24, spéculaire
 *  0,35) venait d'un albédo noir de la W11 sous HDRI : le spéculaire 1 est maintenant compensé par l'exposition calibrée. */
type Tier = 'low' | 'medium' | 'high' | 'ultra'
let TIER: Tier = 'high'
export function setPaintTier(t: string) { TIER = (['low', 'medium', 'high', 'ultra'].includes(t) ? t : 'high') as Tier }
const rich = () => TIER === 'high' || TIER === 'ultra'
let peel: THREE.DataTexture | null = null, weave: THREE.DataTexture | null = null
/** bruit lisse périodique → carte normale (peau d'orange du vernis) */
function peelTex() {
  if (peel) return peel
  const N = 128, h = new Float32Array(N * N), d = new Uint8Array(N * N * 4)
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let o = 0; o < 3; o++) { const g = 8 << o, G = new Float32Array(g * g).map(() => rnd())
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const fx = x / N * g, fy = y / N * g, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0
      const s = (a: number, b: number) => G[((b % g) * g) + (a % g)], sm = (t: number) => t * t * (3 - 2 * t)
      h[y * N + x] += (s(x0, y0) * (1 - sm(tx)) + s(x0 + 1, y0) * sm(tx)) * (1 - sm(ty)) + (s(x0, y0 + 1) * (1 - sm(tx)) + s(x0 + 1, y0 + 1) * sm(tx)) * sm(ty) } }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x]
    const v = new THREE.Vector3(-dx * 2, -dy * 2, 1).normalize(), i = (y * N + x) * 4
    d[i] = (v.x * 0.5 + 0.5) * 255; d[i + 1] = (v.y * 0.5 + 0.5) * 255; d[i + 2] = (v.z * 0.5 + 0.5) * 255; d[i + 3] = 255 }
  peel = new THREE.DataTexture(d, N, N); peel.wrapS = peel.wrapT = THREE.RepeatWrapping; peel.repeat.set(6, 6); peel.generateMipmaps = true; peel.minFilter = THREE.LinearMipmapLinearFilter; peel.magFilter = THREE.LinearFilter; peel.needsUpdate = true
  return peel
}
/** sergé 2×2 (twill) : brins alternés, bombés → carte normale */
function weaveTex() {
  if (weave) return weave
  const N = 64, C = 8, d = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const cx = Math.floor(x / C), cy = Math.floor(y / C), over = ((cx + cy) >> 1) & 1   // décalage diagonal = sergé
    const u = (x % C + 0.5) / C - 0.5, v = (y % C + 0.5) / C - 0.5
    // brin horizontal (over) ou vertical : bombé dans sa largeur, pincé à ses extrémités
    const nx = over ? u * 0.25 : u * 1.6, ny = over ? v * 1.6 : v * 0.25
    const n = new THREE.Vector3(-nx, -ny, 1).normalize(), i = (y * N + x) * 4
    d[i] = (n.x * 0.5 + 0.5) * 255; d[i + 1] = (n.y * 0.5 + 0.5) * 255; d[i + 2] = (n.z * 0.5 + 0.5) * 255; d[i + 3] = 255 }
  weave = new THREE.DataTexture(d, N, N); weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.repeat.set(40, 40); weave.generateMipmaps = true; weave.minFilter = THREE.LinearMipmapLinearFilter; weave.magFilter = THREE.LinearFilter; weave.needsUpdate = true
  return weave
}
export function glossPaint(mt: Pbr) {
  if (mt.userData.liv) return
  mt.userData.liv = 1
  const role = matRole(mt.name), p = mt as THREE.MeshPhysicalMaterial
  if (role === 'carbon') { carbon(mt); return }
  if (role === 'hub') { rim(mt); return }
  if (role !== 'paint') return
  if (/safety/i.test(mt.name)) { mt.metalness = Math.min(mt.metalness, 0.5); mt.roughness = Math.max(mt.roughness, 0.28); return }
  mt.metalness = 0.02
  mt.roughness = TIER === 'ultra' ? 0.32 : TIER === 'high' ? 0.34 : TIER === 'medium' ? 0.34 : 0.4
  mt.envMapIntensity = TIER === 'low' ? 0.9 : 1
  if (p.isMeshPhysicalMaterial) {
    p.clearcoat = 1
    p.clearcoatRoughness = TIER === 'ultra' ? 0.035 : TIER === 'high' ? 0.045 : TIER === 'medium' ? 0.045 : 0.08
    p.specularIntensity = 1
    if (rich()) { p.clearcoatNormalMap = peelTex(); p.clearcoatNormalScale = new THREE.Vector2(0.06, 0.06) }
  }
  mt.userData.w11Paint = { r: mt.roughness, cr: p.clearcoatRoughness ?? 0 }
}
/** pneus v2 · jantes : magnésium forgé peint (satiné, non métallique sous la peinture), vernis fin en Haute/Ultra, voile de poussière
 *  de frein (base un peu plus mate et plus terne) ; les cache-jantes chromés éventuels gardent leur métal. Toutes les équipes. */
function rim(mt: Pbr) {
  const p = mt as THREE.MeshPhysicalMaterial
  if (mt.metalness < 0.6) { mt.metalness = Math.min(mt.metalness, 0.1); mt.roughness = THREE.MathUtils.clamp(mt.roughness, 0.36, 0.6) }
  else mt.roughness = THREE.MathUtils.clamp(mt.roughness, 0.22, 0.45)
  mt.color.multiplyScalar(0.94); mt.envMapIntensity = 1
  if (p.isMeshPhysicalMaterial && TIER !== 'low') { p.clearcoat = 0.35; p.clearcoatRoughness = 0.18 }
}
function carbon(mt: Pbr) {
  const p = mt as THREE.MeshPhysicalMaterial
  mt.metalness = 0
  mt.roughness = THREE.MathUtils.clamp(mt.roughness, 0.32, 0.45)
  mt.envMapIntensity = 1
  if (!mt.normalMap && TIER !== 'low') { mt.normalMap = weaveTex(); mt.normalScale = new THREE.Vector2(0.22, 0.22) }
  if (p.isMeshPhysicalMaterial) { p.clearcoat = 1; p.clearcoatRoughness = TIER === 'low' ? 0.08 : 0.03; p.specularIntensity = 1 }
  mt.userData.w11Paint = { r: mt.roughness, cr: p.clearcoatRoughness ?? 0 }
}
/** voitures mouillées (point 11, toutes les équipes) : la pellicule d'eau lisse la base (rugosité ↓) et le vernis */
const wetMats = new Set<Pbr>()
let lastWet = -1
function applyWetness(mt: Pbr, w: number) {
  const dry = mt.userData.w11Paint as { r: number; cr: number }
  mt.roughness = dry.r * (1 - 0.55 * w)
  const p = mt as THREE.MeshPhysicalMaterial
  if (p.isMeshPhysicalMaterial) p.clearcoatRoughness = dry.cr * (1 - 0.6 * w)
}
function forgetWetMaterial(event: { target: THREE.Material }) {
  wetMats.delete(event.target as Pbr)
  event.target.removeEventListener('dispose', forgetWetMaterial)
}
export function trackWetMaterial(mt: Pbr) {
  if (!mt.userData.w11Paint || wetMats.has(mt)) return
  wetMats.add(mt)
  mt.addEventListener('dispose', forgetWetMaterial)
  if (lastWet >= 0) applyWetness(mt, lastWet)
}
export function setCarWetness(w: number) {
  if (Math.abs(w - lastWet) < 0.02) return
  lastWet = w
  for (const mt of wetMats) applyWetness(mt, w)
}
export function readableLivery(mt: Pbr) { glossPaint(mt); trackWetMaterial(mt) }

export function bindLivery(root: THREE.Object3D, mats: Pbr[], shared: Set<THREE.Material>) {
  const byName = new Map<string, Pbr>()
  const byRole = new Map<string, Pbr>()
  for (const m of mats) {
    if (!m) continue
    byName.set(m.name, m)
    byName.set(normMat(m.name), m)
    const role = matRole(m.name)
    const prev = byRole.get(role)
    if (!prev || (!!m.map && !prev.map)) byRole.set(role, m)
  }
  const trash = new Set<THREE.Material>()
  let hit = 0, miss = 0
  root.traverse(o => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const cur = mesh.material as Pbr
    if (!cur?.isMeshStandardMaterial) return
    const hi = byName.get(cur.name) ?? byName.get(normMat(cur.name)) ?? (matRole(cur.name) !== 'other' ? byRole.get(matRole(cur.name)) : undefined)
    if (hi && hi !== cur) {
      if (!shared.has(cur)) trash.add(cur)
      mesh.material = hi
      hit++
    } else miss++
    const now = mesh.material as Pbr
    if (now?.isMeshStandardMaterial && !shared.has(now)) readableLivery(now)
  })
  for (const mt of trash) mt.dispose()
  return { hit, miss }
}
