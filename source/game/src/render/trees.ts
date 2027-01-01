/** Arbres de la piste (cartes photo croisées trees1/trees2/bushesB) rendus façon « studio » :
 *  - normales sphériques par arbre (couronne éclairée en volume, plus de cartes plates qui changent de teinte) ;
 *  - alpha-to-coverage + alpha affûté (méthode Ben Golus) avec compensation des mipmaps : bords lisses, sans
 *    scintillement et sans arbres qui « fondent » au loin ;
 *  - translucidité en contre-jour, variation de teinte et vent léger (balancement croissant avec la hauteur).
 *  Tout est calculé au chargement de la tuile (union des sommets par arbre) : aucun fichier de piste modifié. */
import { urlQ } from '../urlq.ts'
import * as THREE from 'three'
export const TREE_RE = /^(trees1|trees2|bushesB|trees_new(?!2)|tree\d|pines1)/
/** gain d'albédo du kit (après correction : l'AO cuite ne remplace plus le shader des arbres) ; ?treek= pour régler */
const TREE_K = (() => { try { const v = urlQ().get('treek'); return v !== null ? +v : 1.9 } catch { return 1.9 } })()
export const treeUniforms = { uTime: { value: 0 }, uSunV: { value: new THREE.Vector3(0, 1, 0) }, uTrans: { value: 0.7 }, uFill: { value: 0.1 }, uSpec: { value: 0.1 }, uDbg: { value: 0 } }
/** prépare la géométrie : normales sphériques + attribut aTree (fraction de hauteur, graine, amplitude du vent) */
export function prepTreeGeometry(g: THREE.BufferGeometry, bush: boolean, boxesOnly = false) {
  if (g.userData.treePrep || (boxesOnly && g.userData.treeBoxes)) return
  if (!boxesOnly) g.userData.treePrep = true
  const pos = g.getAttribute('position') as THREE.BufferAttribute, idx = g.getIndex(), N = pos.count
  const par = new Int32Array(N); for (let i = 0; i < N; i++) par[i] = i
  const find = (a: number) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a }
  const uni = (a: number, b: number) => { a = find(a); b = find(b); if (a !== b) par[a] = b }
  if (idx) { const ia = idx.array; for (let t = 0; t < ia.length; t += 3) { uni(ia[t], ia[t + 1]); uni(ia[t], ia[t + 2]) } }
  const key = new Map<string, number>()
  for (let i = 0; i < N; i++) { const k = Math.round(pos.getX(i) * 2) + ',' + Math.round(pos.getZ(i) * 2); const o = key.get(k); if (o != null && Math.abs(pos.getY(o) - pos.getY(i)) < 0.6) uni(i, o); else key.set(k, i) }
  const box = new Map<number, number[]>()
  for (let i = 0; i < N; i++) { const r = find(i); let c = box.get(r); if (!c) box.set(r, c = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9])
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); if (x < c[0]) c[0] = x; if (y < c[1]) c[1] = y; if (z < c[2]) c[2] = z; if (x > c[3]) c[3] = x; if (y > c[4]) c[4] = y; if (z > c[5]) c[5] = z }
  g.userData.treeBoxes = [...box.values()]
  { const ri = new Map<number, number>(); [...box.keys()].forEach((r, i) => ri.set(r, i)); const of = new Int32Array(N); for (let i = 0; i < N; i++) of[i] = ri.get(find(i))!; g.userData.treeOf = of }
  if (boxesOnly) return   // matériau « arbres » repéré par sa classe (circuits aux noms anonymes) : aspect des cartes lointaines inchangé   // un arbre par composante connexe : [minX, minY, minZ, maxX, maxY, maxZ] (repère du maillage)
  const nrm = new Float32Array(N * 3), at = new Float32Array(N * 3)
  for (let i = 0; i < N; i++) {
    const c = box.get(find(i))!, h = Math.max(0.3, c[4] - c[1]), cx = (c[0] + c[3]) / 2, cz = (c[2] + c[5]) / 2
    const cy = c[1] + h * (bush ? 0.3 : 0.62) // centre de la couronne
    let nx = pos.getX(i) - cx, ny = (pos.getY(i) - cy) * 0.6, nz = pos.getZ(i) - cz
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l
    ny = ny * 0.75 + 0.35; const l2 = Math.hypot(nx, ny, nz) || 1 // léger biais vers le ciel (lumière du dessus)
    nrm[i * 3] = nx / l2; nrm[i * 3 + 1] = ny / l2; nrm[i * 3 + 2] = nz / l2
    const hf = Math.max(0, Math.min(1, (pos.getY(i) - c[1]) / h)), seed = (Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1
    at[i * 3] = hf; at[i * 3 + 1] = Math.abs(seed); at[i * 3 + 2] = bush ? 0.03 : Math.min(0.35, 0.012 * h)
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  g.setAttribute('aTree', new THREE.BufferAttribute(at, 3))
}
export function prepTreeMaterial(mt: THREE.MeshStandardMaterial, a2c: boolean, animate = true) {
  if (mt.userData.tree) return
  mt.userData.tree = true
  // l'atlas photo est DÉJÀ éclairé (pins sRGB ≈ 0,17–0,25) et le glTF le divise encore par 2 (baseColorFactor 0,5) : sous le soleil le feuillage
  // ressortait quasi noir (mesuré : 1/255). On rend la valeur d'une photo exposée à la lumière du jour, la lumière du moteur fait le reste.
  { const k = /^bushes/.test(mt.name) ? 1.9 : 2.5; mt.color.setRGB(k, k, k) }
  mt.alphaToCoverage = a2c
  const cut = mt.alphaTest || 0.5
  if (a2c) mt.alphaTest = 0 // le test alpha est fait dans le shader (affûté) → couverture MSAA
  mt.side = THREE.DoubleSide
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    Object.assign(sh.uniforms, treeUniforms, { uCut: { value: cut } })
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aTree; uniform float uTime; varying vec2 vTree;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      { ${animate ? `vec4 wp = modelMatrix * vec4(transformed, 1.0);
        float ph = aTree.y * 6.2831 + wp.x * 0.05 + wp.z * 0.04, h2 = aTree.x * aTree.x;
        transformed.x += (sin(uTime * 1.15 + ph) * 0.7 + sin(uTime * 2.7 + ph * 1.7) * 0.3) * aTree.z * h2;
        transformed.z += cos(uTime * 0.95 + ph * 1.3) * 0.6 * aTree.z * h2;` : ''}
        vTree = aTree.xy; }`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uCut, uTrans, uFill, uSpec, uDbg; uniform vec3 uSunV; varying vec2 vTree;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.rgb *= mix(vec3(0.86, 0.9, 0.84), vec3(1.16, 1.12, 1.0), vTree.y) * mix(0.85, 1.05, smoothstep(0.0, 0.5, vTree.x));
      // feuillage naturel : l'atlas est très saturé ; on garde 74 % de la saturation (luminance conservée) → vert de photo, pas fluo
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 0.74);`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/normal \*= faceDirection;/g, '')) // normales sphériques : pas d'inversion par face
      .replace('#include <alphatest_fragment>', a2c ? `
      #ifdef USE_MAP
      { vec2 sz = vec2(textureSize(map, 0)); vec2 dx = dFdx(vMapUv * sz), dy = dFdy(vMapUv * sz);
        float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
        // compense la perte de couverture des mipmaps, mais seulement pour les texels déjà en grande partie couverts : un fond quasi transparent
      // (alpha < 0,1 contaminé par le voisinage aux niveaux grossiers) ne devient plus un rectangle opaque « fantôme » autour de l'arbre
      diffuseColor.a *= 1.0 + min(lod, 4.0) * 0.28 * smoothstep(0.1, 0.35, diffuseColor.a); }
      #endif
      diffuseColor.a = clamp((diffuseColor.a - uCut) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);
      if (diffuseColor.a < 0.02) discard;` : '#include <alphatest_fragment>')
      // feuillage mat : sans ça le reflet spéculaire du ciel (Fresnel sur des normales sphériques tournées vers le haut) blanchissait le dessus
      // des couronnes, d'où des arbres « laiteux » gris-bleu (constat du 9 déc.)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n      reflectedLight.directSpecular *= uSpec; reflectedLight.indirectSpecular *= uSpec;')
      .replace('#include <opaque_fragment>', `
      { float bl = pow(max(dot(normalize(-vViewPosition), uSunV), 0.0), 5.0);
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.95, 0.7) * bl * uTrans;
        float upN = clamp(inverseTransformDirection(normal, viewMatrix).y * 0.5 + 0.5, 0.0, 1.0);   // lumière diffuse du ciel dans la couronne : plus de masse noire à l'ombre / à contre-jour
        outgoingLight += diffuseColor.rgb * uFill * mix(0.55, 1.25, upN);
        if (uDbg > 0.5) outgoingLight = uDbg < 1.5 ? diffuseColor.rgb : uDbg < 2.5 ? reflectedLight.directDiffuse : uDbg < 3.5 ? reflectedLight.indirectDiffuse : reflectedLight.indirectSpecular + reflectedLight.directSpecular; }
      #include <opaque_fragment>`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|tree' + (a2c ? 'A' : 'T') + (animate ? 'wind' : 'static')
  mt.needsUpdate = true
}

/** Phase 9 · arbres 3D refaits dans Blender (blender/trees/build_trees.py → assets/trees/trees_w11.glb) : épicéas et hêtres en
 *  cartes de branches (~70–210 triangles), plantés à la place de chaque arbre-carte des tuiles proches (instanciés : 1 appel de
 *  rendu par espèce et par tuile). Les tuiles LOD lointaines gardent les cartes d'origine (imposteurs). ?trees3d=0 pour comparer. */
export interface TreeKit { geos: THREE.BufferGeometry[]; names: string[]; mat: THREE.MeshStandardMaterial; imp: THREE.BufferGeometry[]; impMat: THREE.MeshStandardMaterial | null; impOff: number[][] }
/** ordre des cases de l'atlas d'imposteurs (blender/trees/build_trees.py, IMP_DIR) : 4 × 2 cases de 256², cadre x ±0,7, y −0,2..1,2 */
const IMP_ORDER = ['spruce_a', 'spruce_b', 'broad_a', 'broad_b', 'pine_a', 'pine_b', 'palm_a', 'palm_b']
/** imposteur : deux cartes croisées texturées par le rendu Blender de l'essence (4 triangles) */
function impostorGeo(i: number): THREE.BufferGeometry {
  const u0 = (i % 4) / 4, vT = 1 - Math.floor(i / 4) * 0.5, P: number[] = [], U: number[] = [], N: number[] = [], A: number[] = [], I: number[] = []
  for (const ax of [0, 1]) { const b = P.length / 3
    for (const [x, y] of [[-0.7, -0.2], [0.7, -0.2], [0.7, 1.2], [-0.7, 1.2]]) {
      P.push(ax ? 0 : x, y, ax ? x : 0); U.push(u0 + (x + 0.7) / 1.4 * 0.25, vT - (1.2 - y) / 1.4 * 0.5)
      const nx = ax ? 0 : x, nz = ax ? x : 0, ny = (y - 0.6) * 0.6 * 0.75 + 0.35, l = Math.hypot(nx, ny, nz) || 1; N.push(nx / l, ny / l, nz / l)
      A.push(Math.max(0, Math.min(1, y)), 0.5, 0.02) }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aTree', new THREE.Float32BufferAttribute(A, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(P.length).fill(1), 3)); g.setIndex(I); return g
}
export async function loadTreeKit(url: string, a2c: boolean, load: (u: string) => Promise<{ scene: THREE.Object3D }>, animate = true): Promise<TreeKit> {
  const g = await load(url), geos: THREE.BufferGeometry[] = [], names: string[] = []
  let mat: THREE.MeshStandardMaterial | null = null
  g.scene.updateMatrixWorld(true)
  g.scene.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return
    const geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld)
    const pos = geo.getAttribute('position') as THREE.BufferAttribute, n = pos.count, bb = new THREE.Box3().setFromBufferAttribute(pos)
    const cy = bb.min.y + (bb.max.y - bb.min.y) * (/palm/.test(m.name) ? 0.86 : /pine/.test(m.name) ? 0.84 : /broad/.test(m.name) ? 0.66 : 0.5)
    const nrm = new Float32Array(n * 3), at = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      let nx = pos.getX(i), ny = (pos.getY(i) - cy) * 0.6, nz = pos.getZ(i); const l = Math.hypot(nx, ny, nz) || 1
      nx /= l; ny = ny / l * 0.75 + 0.35; nz /= l; const l2 = Math.hypot(nx, ny, nz) || 1
      nrm[i * 3] = nx / l2; nrm[i * 3 + 1] = ny / l2; nrm[i * 3 + 2] = nz / l2
      at[i * 3] = Math.max(0, Math.min(1, pos.getY(i))); at[i * 3 + 1] = 0.5; at[i * 3 + 2] = 0.02
    }
    // occlusion dans la couronne : le cœur et le dessous du feuillage plus sombres, l'écorce sous la couronne aussi (comme l'imposteur cuit)
    const rad = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2 || 1, ao = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { const rr = Math.min(1, Math.hypot(pos.getX(i), pos.getZ(i)) / rad), hf = (pos.getY(i) - bb.min.y) / (bb.max.y - bb.min.y || 1)
      const a = 0.5 + 0.5 * THREE.MathUtils.smoothstep(rr, 0.1, 0.85) * (0.75 + 0.25 * hf) + 0.12 * THREE.MathUtils.smoothstep(hf, 0.75, 1)
      ao[i * 3] = ao[i * 3 + 1] = ao[i * 3 + 2] = Math.min(1, a) }
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); geo.setAttribute('aTree', new THREE.BufferAttribute(at, 3)); geo.setAttribute('color', new THREE.BufferAttribute(ao, 3))
    geos.push(geo); names.push(m.name)
    if (!mat) { mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.name = 'trees3d'; mat.userData.tree = false; mat.alphaTest = 0.5; prepTreeMaterial(mat, a2c, animate); { const k = TREE_K; mat.color.setRGB(k, k, k * 0.96) } mat.roughness = 0.9; mat.metalness = 0; mat.vertexColors = true }
  })
  if (!mat || !geos.length) throw new Error('kit d’arbres vide')
  let impMat: THREE.MeshStandardMaterial | null = null
  try { const tex = await new THREE.TextureLoader().loadAsync(url.replace(/[^/]+$/, 'trees_imp.png')); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4
    const base = mat as THREE.MeshStandardMaterial, im = base.clone(); im.name = 'trees3d_imp'; im.map = tex; im.userData.tree = false; prepTreeMaterial(im, a2c, animate); im.color.copy(base.color); impMat = im } catch { impMat = null }
  ;(mat as THREE.MeshStandardMaterial).userData.w11_class = 'tree'; if (impMat) impMat.userData.w11_class = 'tree'   // nuit : carte de lumière des projecteurs
  const imp = names.map(() => impostorGeo(0))   // case 0 ; décalage d'atlas par instance (aImp) → un seul lot d'imposteurs par tuile, toutes essences
  const impOff = names.map(n => { const i = Math.max(0, IMP_ORDER.indexOf(n)); return [(i % 4) / 4, -Math.floor(i / 4) * 0.5] })
  if (impMat) { const prev = impMat.onBeforeCompile, pk = impMat.customProgramCacheKey
    impMat.onBeforeCompile = (sh, r) => { prev.call(impMat, sh, r)
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aImp;').replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv += aImp;\n#endif') }
    impMat.customProgramCacheKey = () => (pk ? pk.call(impMat) : '') + '|imp'; impMat.needsUpdate = true }
  return { geos, names, mat, imp, impMat, impOff }
}
/** part d'épicéas selon la région (Ardennes / Eifel : forêt de résineux ; ailleurs : feuillus) */
/** essences par région (parts) : Ardennes/Eifel/Styrie = épicéas ; Méditerranée = pins parasols ; parcs = feuillus ; désert/tropiques = palmiers.
 *  Yas / Marina : classe « tree » ; Shanghai : détourés repérés par leur texture. */
export const TREE_MIX: Record<string, Record<string, number>> = {
  spa: { spruce: 1 }, nurburgring: { spruce: 0.97, broad: 0.03 }, redbull: { spruce: 0.7, broad: 0.3 },
  monza: { broad: 0.85, pine: 0.15 }, barcelona: { pine: 0.6, broad: 0.4 }, imola: { pine: 0.5, broad: 0.5 },
  silverstone: { broad: 1 }, hungaroring: { broad: 0.9, pine: 0.1 }, albertpark: { broad: 1 }, shanghai: { broad: 1 },
  interlagos: { broad: 0.65, palm: 0.35 }, bahrain: { palm: 1 }, sepang: { palm: 0.5, broad: 0.5 },
  yas: { palm: 1 }, marina: { palm: 0.7, broad: 0.3 } }
/** matériau d'arbres « anonyme » (classe extras.w11_class = trees), hors Imola où la classe englobe aussi grillages et tribunes */
export const isClassTree = (mt: THREE.Material, cid: string) => {
  if (cid === 'redbull' && mt.name === 'Acuredbullring1051Mtl.003_90') return false
  if (cid === 'imola') return /^(it_pines|trees_new2)/.test(mt.name)
  if (cid === 'shanghai') return /^advert_side_a_2[567]$/.test(mt.name)   // détourés d'arbres repérés par leur texture (feuillus photo, fond alpha)
  const c = (mt.userData as { w11_class?: string }).w11_class; return (c === 'trees' || c === 'tree') && !/bush|hedge/i.test(mt.name) }
/** remplace les arbres-cartes d'un maillage par des arbres 3D instanciés ; retourne le nombre d'arbres plantés */
/** albédo par essence, calé sur des photos de référence (verts un peu désaturés) : épicéa sombre et bleuté, feuillu vert moyen,
 *  pin parasol olive / gris-vert, palmier vert-jaune ; multiplié par l'atlas, identique pour le 3D et l'imposteur (aucun saut de couleur) */
/** teintes par essence, calées sur des photos réelles (verts naturels, ni laiteux ni fluo) : épicéa vert-bleu sombre, feuillu vert moyen,
 *  pin vert olive-gris, palmier vert-jaune. Le rouge relevé désature légèrement l'atlas (très saturé). */
const SPECIES_TINT: Record<string, [number, number, number]> = { spruce: [0.92, 0.82, 0.84], broad: [1.04, 0.92, 0.74], pine: [1.06, 0.94, 0.82], palm: [1.14, 1.0, 0.74] }
export const TREE3D_NEAR = (() => { try { const v = urlQ().get("treenear"); return v !== null ? +v : 150 } catch { return 150 } })()   // m : arbres 3D en deçà, imposteurs au-delà — budget iPhone 13
/** Lot d'arbres d'une tuile : UN InstancedMesh par essence pour le 3D proche et UN pour les imposteurs (au lieu d'un par
 *  maillage × cellule × essence) ; la répartition proche / loin est refaite sur le processeur quand la caméra a bougé de 8 m.
 *  → 2 appels de rendu par essence et par tuile au plus. */
interface Batch { root: THREE.Object3D; mat: Float32Array[]; col: Float32Array[]; xz: Float32Array[]; n: number[]; near: (THREE.InstancedMesh | null)[]; far: THREE.InstancedMesh | null; farOff: Float32Array; last: THREE.Vector3; farOnly: boolean; inv: THREE.Matrix4 }
const batches: Batch[] = []
type Pending = { mats: number[][]; cols: number[][] }
const pending = new WeakMap<THREE.Object3D, Pending>()
/** recense les arbres-cartes d'un maillage (ils seront remplacés par le lot de la tuile) ; retourne le nombre d'arbres */
/** arbres retirés par la règle de dégagement (diagnostic) */
export const REMOVED = { n: 0 }
export function plantTrees(m: THREE.Mesh, kit: TreeKit, mix: Record<string, number>, opt: { strict?: boolean; farOnly?: boolean; root: THREE.Object3D; allow?: (x: number, z: number, r: number) => boolean }): number {
  const g = m.geometry, boxes = g.userData.treeBoxes as number[][] | undefined, of = g.userData.treeOf as Int32Array | undefined
  if (!boxes?.length || !of || !m.parent) return 0
  const sp = Object.entries(mix).map(([k, w]) => ({ w, ids: kit.names.map((n, i) => n.startsWith(k) ? i : -1).filter(i => i >= 0) })).filter(e => e.ids.length && e.w > 0)
  const tot = sp.reduce((a, e) => a + e.w, 0); if (!sp.length) return 0
  let pd = pending.get(opt.root); if (!pd) pending.set(opt.root, pd = { mats: kit.geos.map(() => []), cols: kit.geos.map(() => []) })
  opt.root.updateMatrixWorld(true)
  const rel = new THREE.Matrix4().copy(opt.root.matrixWorld).invert().multiply(m.matrixWorld)
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), col = new THREE.Color()
  const kept = new Uint8Array(boxes.length); let n = 0
  boxes.forEach((c, ti) => {
    const h = c[4] - c[1], wd = Math.max(c[3] - c[0], c[5] - c[2])
    // matériau nommé « arbres » : tout arbre-carte remplacé (même nombre, même place) ; matériau repéré par sa classe : formes d'arbre
    if (opt.strict ? (h < 0.6 || wd < 0.12 * h || wd > 4 * h) : h < 0.25) return
    const x = (c[0] + c[3]) / 2, z = (c[2] + c[5]) / 2
    const hh = Math.imul((Math.imul(Math.round(x * 8), 73856093) ^ Math.imul(Math.round(z * 8), 19349663)) >>> 0, 2654435761) >>> 0, seed = (hh % 65521) / 65521
    let r = seed * tot, e = sp[0]; for (const x2 of sp) { e = x2; if ((r -= x2.w) < 0) break }
    const pool = e.ids, k = pool[Math.floor(((seed * 7.31) % 1) * pool.length)], isBroad = /broad/.test(kit.names[k])
    // touffe large (plusieurs arbres collés) : un arbre par tranche de largeur ≈ hauteur, alignés sur le grand axe
    // arbre de l'ancien GLB sur la piste, un dégagement, un vibreur, le gravier ou contre un mur : retiré (ni arbre neuf, ni carte d'origine)
    if (opt.allow) { const W = new THREE.Vector3(x, c[1], z).applyMatrix4(m.matrixWorld), sx = new THREE.Vector3().setFromMatrixScale(m.matrixWorld).x
      if (!opt.allow(W.x, W.z, wd * 0.5 * sx)) { kept[ti] = 1; REMOVED.n++; return } }
    const nClump = wd > 1.6 * h ? Math.min(6, Math.round(wd / h)) : 1, alongX = (c[3] - c[0]) >= (c[5] - c[2])
    for (let a = 0; a < nClump; a++) {
      const t = nClump > 1 ? (a + 0.5) / nClump - 0.5 : 0, cx = alongX ? x + t * (c[3] - c[0]) : x, cz = alongX ? z : z + t * (c[5] - c[2])
      const wide = Math.min(wd / nClump, wd) / h, sw = h * Math.max(0.85, Math.min(1.3, wide * 1.6))
      if (opt.allow && nClump > 1) { const W = new THREE.Vector3(cx, c[1], cz).applyMatrix4(m.matrixWorld); if (!opt.allow(W.x, W.z, h * 0.5)) { REMOVED.n++; continue } }
      q.setFromAxisAngle(up, (seed + a * 0.37) * 6.2832); P.set(cx, c[1], cz); S.set(sw, h * 1.04, sw); if (isBroad) S.multiplyScalar(0.9)
      M.compose(P, q, S).premultiply(rel); pd.mats[k].push(...M.elements)
      const v = 0.86 + (((seed + a * 0.29) * 13.7) % 1) * 0.24, hu = (((seed + a * 0.17) * 29.3) % 1) - 0.5, base = SPECIES_TINT[kit.names[k].split('_')[0]] ?? SPECIES_TINT.broad
      col.setRGB(base[0] * v * (1 + 0.10 * hu), base[1] * v, base[2] * v * (1 - 0.08 * hu))   // variation de teinte (jaune ↔ bleu) et de valeur par arbre
      pd.cols[k].push(col.r, col.g, col.b); n++ }
    kept[ti] = 1
  })
  // triangles des cartes NON remplacées (grillages, panneaux… repérés par la classe) : gardés tels quels
  const idx = g.getIndex(), nT = idx ? idx.count / 3 : g.getAttribute('position').count / 3, rest: number[] = []
  for (let t = 0; t < nT; t++) { const v = idx ? idx.getX(t * 3) : t * 3; if (!kept[of[v]]) rest.push(v, idx ? idx.getX(t * 3 + 1) : t * 3 + 1, idx ? idx.getX(t * 3 + 2) : t * 3 + 2) }
  if (!n) return 0
  if (rest.length) { const rg = new THREE.BufferGeometry(); for (const [a, at] of Object.entries(g.attributes)) rg.setAttribute(a, at); rg.setIndex(rest)
    rg.boundingSphere = g.boundingSphere?.clone() ?? null; if (!rg.boundingSphere) rg.computeBoundingSphere()
    const rm = new THREE.Mesh(rg, m.material); rm.name = m.name + '_rest'; rm.castShadow = m.castShadow; rm.receiveShadow = m.receiveShadow; rm.position.copy(m.position); rm.quaternion.copy(m.quaternion); rm.scale.copy(m.scale); m.parent.add(rm) }
  m.visible = false
  return n
}
/** crée le lot de la tuile (après plantTrees sur tous ses maillages) */
export function finishTreeBatch(root: THREE.Object3D, kit: TreeKit, farOnly: boolean) {
  const pd = pending.get(root); if (!pd) return; pending.delete(root)
  const tot = pd.mats.reduce((a, m) => a + m.length / 16, 0); if (!tot) return
  const b: Batch = { root, mat: [], col: [], xz: [], n: [], near: [], far: null, farOff: new Float32Array(tot * 2), last: new THREE.Vector3(1e9, 0, 0), farOnly, inv: new THREE.Matrix4() }
  const bs = new THREE.Sphere(), box = new THREE.Box3(), v = new THREE.Vector3()
  const allM = new Float32Array(tot * 16), allC = new Float32Array(tot * 3); let o = 0
  box.makeEmpty()
  pd.mats.forEach((ml, k) => { const N = ml.length / 16
    const mat = new Float32Array(ml), col = new Float32Array(pd.cols[k]), xz = new Float32Array(N * 2)
    for (let i = 0; i < N; i++) { xz[i * 2] = mat[i * 16 + 12]; xz[i * 2 + 1] = mat[i * 16 + 14]; box.expandByPoint(v.set(mat[i * 16 + 12], mat[i * 16 + 13], mat[i * 16 + 14]))
      b.farOff[(o + i) * 2] = kit.impOff[k][0]; b.farOff[(o + i) * 2 + 1] = kit.impOff[k][1] }
    allM.set(mat, o * 16); allC.set(col, o * 3); o += N
    b.mat.push(mat); b.col.push(col); b.xz.push(xz); b.n.push(N) })
  box.getBoundingSphere(bs); bs.radius += 40
  const mk = (geo: THREE.BufferGeometry, mt: THREE.Material, n: number, name: string) => { const im = new THREE.InstancedMesh(geo, mt, n); im.name = name
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)
    im.boundingSphere = bs.clone(); im.castShadow = false; im.receiveShadow = true; root.add(im); return im }
  if (kit.impMat) { const geo = kit.imp[0].clone(); geo.setAttribute('aImp', new THREE.InstancedBufferAttribute(new Float32Array(b.farOff), 2))
    const f = b.far = mk(geo, kit.impMat, tot, 'trees3d_imp'); (f.instanceMatrix.array as Float32Array).set(allM); (f.instanceColor!.array as Float32Array).set(allC) }
  pd.mats.forEach((_, k) => { const N = b.n[k]
    const ne = N && !farOnly && kit.impMat ? mk(kit.geos[k], kit.mat, N, 'trees3d_' + kit.names[k]) : (N && !kit.impMat ? mk(kit.geos[k], kit.mat, N, 'trees3d_' + kit.names[k]) : null)
    if (ne && kit.impMat) { ne.count = 0; ne.visible = false } else if (ne) { (ne.instanceMatrix.array as Float32Array).set(b.mat[k]); (ne.instanceColor!.array as Float32Array).set(b.col[k]) }
    b.near.push(ne) })
  batches.push(b)
}
const camL = new THREE.Vector3()
/** à chaque image : répartition proche (3D, un lot par essence) / loin (un seul lot d'imposteurs), refaite si la caméra a bougé de 8 m */
export function updateTreeBatches(cam: THREE.Vector3) {
  for (const b of batches) {
    if (b.farOnly || !b.far || !b.root.parent) continue
    b.inv.copy(b.root.matrixWorld).invert(); camL.copy(cam).applyMatrix4(b.inv)
    if (camL.distanceToSquared(b.last) < 64) continue
    b.last.copy(camL); const R2 = TREE3D_NEAR * TREE3D_NEAR, fa = b.far
    const fm = fa.instanceMatrix.array as Float32Array, fc = fa.instanceColor!.array as Float32Array, fo = (fa.geometry.getAttribute('aImp') as THREE.InstancedBufferAttribute), foa = fo.array as Float32Array
    let f = 0, base = 0
    for (let k = 0; k < b.mat.length; k++) { const N = b.n[k], ne = b.near[k], src = b.mat[k], sc = b.col[k], xz = b.xz[k]
      const nm = ne ? ne.instanceMatrix.array as Float32Array : null, nc = ne ? ne.instanceColor!.array as Float32Array : null
      let a = 0
      for (let i = 0; i < N; i++) { const dx = xz[i * 2] - camL.x, dz = xz[i * 2 + 1] - camL.z
        if (nm && nc && dx * dx + dz * dz < R2) { nm.set(src.subarray(i * 16, i * 16 + 16), a * 16); nc[a * 3] = sc[i * 3]; nc[a * 3 + 1] = sc[i * 3 + 1]; nc[a * 3 + 2] = sc[i * 3 + 2]; a++ }
        else { fm.set(src.subarray(i * 16, i * 16 + 16), f * 16); fc[f * 3] = sc[i * 3]; fc[f * 3 + 1] = sc[i * 3 + 1]; fc[f * 3 + 2] = sc[i * 3 + 2]
          foa[f * 2] = b.farOff[(base + i) * 2]; foa[f * 2 + 1] = b.farOff[(base + i) * 2 + 1]; f++ } }
      base += N
      if (ne) { ne.count = a; ne.visible = a > 0; ne.instanceMatrix.needsUpdate = true; ne.instanceColor!.needsUpdate = true } }
    fa.count = f; fa.visible = f > 0; fa.instanceMatrix.needsUpdate = true; fa.instanceColor!.needsUpdate = true; fo.needsUpdate = true
  }
}
/** tuile déchargée : retire son lot */
export function dropTreeBatch(root: THREE.Object3D) { const i = batches.findIndex(b => b.root === root); if (i >= 0) batches.splice(i, 1) }
// réglages de diagnostic par l'URL (?treespec, ?treetrans, ?treedbg), appliqués dès le chargement (indépendants de la boucle météo)
try { const q = urlQ(), sp = q.get('treespec'), tr = q.get('treetrans'), db = q.get('treedbg')
  if (sp !== null) treeUniforms.uSpec.value = +sp; if (tr !== null) treeUniforms.uTrans.value = +tr; if (db !== null) treeUniforms.uDbg.value = +db } catch { /* hors navigateur */ }
