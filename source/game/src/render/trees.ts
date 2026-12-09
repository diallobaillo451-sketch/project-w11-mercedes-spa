/** Arbres de la piste (cartes photo croisées trees1/trees2/bushesB) rendus façon « studio » :
 *  - normales sphériques par arbre (couronne éclairée en volume, plus de cartes plates qui changent de teinte) ;
 *  - alpha-to-coverage + alpha affûté (méthode Ben Golus) avec compensation des mipmaps : bords lisses, sans
 *    scintillement et sans arbres qui « fondent » au loin ;
 *  - translucidité en contre-jour, variation de teinte et vent léger (balancement croissant avec la hauteur).
 *  Tout est calculé au chargement de la tuile (union des sommets par arbre) : aucun fichier de piste modifié. */
import * as THREE from 'three'
export const TREE_RE = /^(trees1|trees2|bushesB|trees_new(?!2)|tree\d|pines1)/
export const treeUniforms = { uTime: { value: 0 }, uSunV: { value: new THREE.Vector3(0, 1, 0) }, uTrans: { value: 0.7 }, uFill: { value: 0.1 } }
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
export function prepTreeMaterial(mt: THREE.MeshStandardMaterial, a2c: boolean) {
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
      { vec4 wp = modelMatrix * vec4(transformed, 1.0);
        float ph = aTree.y * 6.2831 + wp.x * 0.05 + wp.z * 0.04, h2 = aTree.x * aTree.x;
        transformed.x += (sin(uTime * 1.15 + ph) * 0.7 + sin(uTime * 2.7 + ph * 1.7) * 0.3) * aTree.z * h2;
        transformed.z += cos(uTime * 0.95 + ph * 1.3) * 0.6 * aTree.z * h2;
        vTree = aTree.xy; }`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uCut, uTrans, uFill; uniform vec3 uSunV; varying vec2 vTree;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.rgb *= mix(vec3(0.86, 0.9, 0.84), vec3(1.16, 1.12, 1.0), vTree.y) * mix(0.85, 1.05, smoothstep(0.0, 0.5, vTree.x));`)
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
      .replace('#include <opaque_fragment>', `
      { float bl = pow(max(dot(normalize(-vViewPosition), uSunV), 0.0), 5.0);
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.95, 0.7) * bl * uTrans;
        float upN = clamp(inverseTransformDirection(normal, viewMatrix).y * 0.5 + 0.5, 0.0, 1.0);   // lumière diffuse du ciel dans la couronne : plus de masse noire à l'ombre / à contre-jour
        outgoingLight += diffuseColor.rgb * uFill * mix(0.55, 1.25, upN); }
      #include <opaque_fragment>`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|tree' + (a2c ? 'A' : 'T')
  mt.needsUpdate = true
}

/** Phase 9 · arbres 3D refaits dans Blender (blender/trees/build_trees.py → assets/trees/trees_w11.glb) : épicéas et hêtres en
 *  cartes de branches (~70–210 triangles), plantés à la place de chaque arbre-carte des tuiles proches (instanciés : 1 appel de
 *  rendu par espèce et par tuile). Les tuiles LOD lointaines gardent les cartes d'origine (imposteurs). ?trees3d=0 pour comparer. */
export interface TreeKit { geos: THREE.BufferGeometry[]; names: string[]; mat: THREE.MeshStandardMaterial; imp: THREE.BufferGeometry[]; impMat: THREE.MeshStandardMaterial | null }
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
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aTree', new THREE.Float32BufferAttribute(A, 3)); g.setIndex(I); return g
}
export async function loadTreeKit(url: string, a2c: boolean, load: (u: string) => Promise<{ scene: THREE.Object3D }>): Promise<TreeKit> {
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
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); geo.setAttribute('aTree', new THREE.BufferAttribute(at, 3))
    geos.push(geo); names.push(m.name)
    if (!mat) { mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.name = 'trees3d'; mat.userData.tree = false; mat.alphaTest = 0.5; prepTreeMaterial(mat, a2c); mat.color.setRGB(1.1, 1.1, 1.05); mat.roughness = 0.9; mat.metalness = 0 }
  })
  if (!mat || !geos.length) throw new Error('kit d’arbres vide')
  let impMat: THREE.MeshStandardMaterial | null = null
  try { const tex = await new THREE.TextureLoader().loadAsync(url.replace(/[^/]+$/, 'trees_imp.png')); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4
    const base = mat as THREE.MeshStandardMaterial, im = base.clone(); im.name = 'trees3d_imp'; im.map = tex; im.userData.tree = false; prepTreeMaterial(im, a2c); im.color.copy(base.color); impMat = im } catch { impMat = null }
  const imp = names.map(n => impostorGeo(Math.max(0, IMP_ORDER.indexOf(n))))
  return { geos, names, mat, imp, impMat }
}
/** part d'épicéas selon la région (Ardennes / Eifel : forêt de résineux ; ailleurs : feuillus) */
/** essences par région (parts) : Ardennes/Eifel/Styrie = épicéas ; Méditerranée = pins parasols ; parcs = feuillus ; désert/tropiques = palmiers.
 *  Yas et Marina Bay : aucun matériau d'arbre repéré dans les tuiles (nuit), cartes d'origine gardées. */
export const TREE_MIX: Record<string, Record<string, number>> = {
  spa: { spruce: 0.97, broad: 0.03 }, nurburgring: { spruce: 0.94, broad: 0.06 }, redbull: { spruce: 0.7, broad: 0.3 },
  monza: { broad: 0.85, pine: 0.15 }, barcelona: { pine: 0.6, broad: 0.4 }, imola: { pine: 0.5, broad: 0.5 },
  silverstone: { broad: 1 }, hungaroring: { broad: 0.9, pine: 0.1 }, albertpark: { broad: 1 }, shanghai: { broad: 1 },
  interlagos: { broad: 0.65, palm: 0.35 }, bahrain: { palm: 1 }, sepang: { palm: 0.5, broad: 0.5 } }
/** matériau d'arbres « anonyme » (classe extras.w11_class = trees), hors Imola où la classe englobe aussi grillages et tribunes */
export const isClassTree = (mt: THREE.Material, cid: string) => cid === 'imola' ? /^(it_pines|trees_new2)/.test(mt.name) : (mt.userData as { w11_class?: string }).w11_class === 'trees' && !/bush|hedge/i.test(mt.name)
/** remplace les arbres-cartes d'un maillage par des arbres 3D instanciés ; retourne le nombre d'arbres plantés */
export const TREE3D_NEAR = 150   // m : arbres 3D en deçà, cartes d'origine (imposteurs) au-delà — budget iPhone 13
export function plantTrees(m: THREE.Mesh, kit: TreeKit, mix: Record<string, number>, opt: { strict?: boolean; farOnly?: boolean } = {}): number {
  const g = m.geometry, boxes = g.userData.treeBoxes as number[][] | undefined, of = g.userData.treeOf as Int32Array | undefined
  if (!boxes?.length || !of || !m.parent) return 0
  const sp = Object.entries(mix).map(([k, w]) => ({ w, ids: kit.names.map((n, i) => n.startsWith(k) ? i : -1).filter(i => i >= 0) })).filter(e => e.ids.length && e.w > 0)
  const tot = sp.reduce((a, e) => a + e.w, 0); if (!sp.length) return 0
  const CELL = 90, cells = new Map<string, { per: THREE.Matrix4[][]; tint: number[][]; trees: Set<number>; bb: THREE.Box3 }>()
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3()
  boxes.forEach((c, ti) => {
    const h = c[4] - c[1], wd = Math.max(c[3] - c[0], c[5] - c[2])
    // matériau nommé « arbres » : chaque arbre-carte est remplacé (même nombre, même place) ; matériau repéré par sa classe
    // (circuits anonymes) : forme d'arbre seulement, grillages / haies / panneaux restent tels quels
    if (opt.strict ? (h < 1.5 || wd < 0.15 * h || wd > 2.2 * h) : (h < 0.8 || wd > 3 * h)) return
    const x = (c[0] + c[3]) / 2, z = (c[2] + c[5]) / 2
    const hh = Math.imul((Math.imul(Math.round(x * 8), 73856093) ^ Math.imul(Math.round(z * 8), 19349663)) >>> 0, 2654435761) >>> 0, seed = (hh % 65521) / 65521
    const key = Math.floor(x / CELL) + ',' + Math.floor(z / CELL)
    let cell = cells.get(key); if (!cell) cells.set(key, cell = { per: kit.geos.map(() => []), tint: kit.geos.map(() => []), trees: new Set(), bb: new THREE.Box3() })
    let r = seed * tot, e = sp[0]; for (const x of sp) { e = x; if ((r -= x.w) < 0) break }
    const pool = e.ids, k = pool[Math.floor(((seed * 7.31) % 1) * pool.length)], isBroad = /broad/.test(kit.names[k])
    const wide = Math.max(c[3] - c[0], c[5] - c[2]) / h, sw = h * Math.max(0.85, Math.min(1.3, wide * 1.6))
    q.setFromAxisAngle(up, seed * 6.2832); P.set(x, c[1], z); S.set(sw, h * 1.04, sw)
    if (isBroad) S.multiplyScalar(0.9)
    cell.per[k].push(M.compose(P, q, S).clone()); cell.tint[k].push(0.82 + ((seed * 13.7) % 1) * 0.26)
    cell.trees.add(ti); cell.bb.expandByPoint(P.set(c[0], c[1], c[2])).expandByPoint(P.set(c[3], c[4], c[5]))
  })
  // triangles des cartes d'origine regroupés par cellule (index seul : attributs partagés, aucune copie de sommets)
  const idx = g.getIndex(), nT = idx ? idx.count / 3 : g.getAttribute('position').count / 3, tri: Map<string, number[]> = new Map()
  const rest: number[] = [], cellOfTree = new Map<number, string>(); cells.forEach((c, k) => c.trees.forEach(t => cellOfTree.set(t, k)))
  for (let t = 0; t < nT; t++) { const v = idx ? idx.getX(t * 3) : t * 3, k = cellOfTree.get(of[v]); if (k === undefined) { rest.push(v, idx ? idx.getX(t * 3 + 1) : t * 3 + 1, idx ? idx.getX(t * 3 + 2) : t * 3 + 2); continue }
    let l = tri.get(k); if (!l) tri.set(k, l = []); l.push(v, idx ? idx.getX(t * 3 + 1) : t * 3 + 1, idx ? idx.getX(t * 3 + 2) : t * 3 + 2) }
  const root = new THREE.Group(); root.name = 'trees3d'; root.position.copy(m.position); root.quaternion.copy(m.quaternion); root.scale.copy(m.scale)
  let n = 0; const col = new THREE.Color(), sph = new THREE.Sphere()
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], tint: number[], k: number, c: THREE.Vector3, name: string) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length), isB = /broad|palm|pine/.test(kit.names[k]); im.name = name
    const off = new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z)
    list.forEach((mm, i) => { im.setMatrixAt(i, off.clone().multiply(mm)); const v = tint[i]; if (isB) col.setRGB(0.82 * v, 0.86 * v, 0.74 * v); else col.setRGB(v, v * 1.02, v * 0.98); im.setColorAt(i, col) })
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true
    im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere(); return im }
  cells.forEach((cell, key) => {
    cell.bb.getBoundingSphere(sph)
    // loin : imposteurs cuits dans Blender depuis les mêmes modèles (4 triangles), mêmes arbres, même place ; repli : cartes d'origine
    const far = new THREE.Group()
    if (kit.impMat) cell.per.forEach((list, k) => { if (list.length) far.add(inst(kit.imp[k], kit.impMat!, list, cell.tint[k], k, sph.center, 'trees3d_imp_' + kit.names[k])) })
    else { const l = tri.get(key)
      if (l?.length) { const cg = new THREE.BufferGeometry(); for (const [a, at] of Object.entries(g.attributes)) cg.setAttribute(a, at); cg.setIndex(l)
        cg.boundingSphere = new THREE.Sphere(sph.center.clone(), sph.radius); cg.boundingBox = cell.bb.clone()
        const cm = new THREE.Mesh(cg, m.material); cm.name = m.name + '_far'; cm.castShadow = m.castShadow; cm.receiveShadow = m.receiveShadow; cm.position.copy(sph.center).negate(); far.add(cm) } }
    cell.per.forEach(list => { n += list.length })
    if (opt.farOnly) { far.position.copy(sph.center); root.add(far); return }
    const lod = new THREE.LOD(), near = new THREE.Group(); lod.position.copy(sph.center)
    cell.per.forEach((list, k) => { if (list.length) near.add(inst(kit.geos[k], kit.mat, list, cell.tint[k], k, sph.center, 'trees3d_' + kit.names[k])) })
    lod.addLevel(near, 0); lod.addLevel(far, TREE3D_NEAR)
    root.add(lod)
  })
  if (n && rest.length) { const rg = new THREE.BufferGeometry(); for (const [a, at] of Object.entries(g.attributes)) rg.setAttribute(a, at); rg.setIndex(rest)
    rg.boundingSphere = g.boundingSphere?.clone() ?? null; if (!rg.boundingSphere) rg.computeBoundingSphere()
    const rm = new THREE.Mesh(rg, m.material); rm.name = m.name + '_rest'; rm.castShadow = m.castShadow; rm.receiveShadow = m.receiveShadow; root.add(rm) }
  if (n) { m.parent.add(root); m.visible = false }
  return n
}
