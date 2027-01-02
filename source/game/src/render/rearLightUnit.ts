/** Feux arrière modélisés (FIA, depuis 2019) — identiques sur TOUTES les voitures, joueur et IA, à tous les LOD :
 *  - feu de pluie central sur la structure anti-crash : boîtier carbone à chanfrein + cadre, lentille rouge en retrait
 *    avec une matrice de LED (3 rangées) ; - deux bandeaux LED verticaux au bord de fuite des dérives d'aileron arrière.
 *  Chaque feu = boîtier (géométrie réelle, matériau carbone noir partagé) + lentille (géométrie en retrait, matériau
 *  émissif PBR propre à chaque voiture : lentille rouge sombre réfléchissante éteinte, matrice de LED allumée) + halo
 *  discret orienté vers l'arrière (directivité d'une LED : invisible de face, doux de dos ; pas de sprite flottant).
 *  Position mesurée sur la géométrie de chaque modèle (pointe de la structure anti-crash, bord de fuite des dérives),
 *  donc même rendu sur les 10 modèles d'équipe. ≈ 260 triangles par voiture, 3 appels de rendu par LOD visible. */
import * as THREE from 'three'

export interface RearAnchors { cx: number; cy: number; cz: number; ex: number; ey: number; ez: number; eh: number }
/** repère des modèles glTF : +z = arrière, y = haut, origine au sol */
export const DEFAULT_ANCHORS: RearAnchors = { cx: 0, cy: 0.44, cz: 2.63, ex: 0.5, ey: 0.86, ez: 2.665, eh: 0.22 }

/** relève la pointe de la structure anti-crash et le bord de fuite des dérives sur les sommets du modèle (repère racine) */
export function measureRear(root: THREE.Object3D): RearAnchors {
  root.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), v = new THREE.Vector3(), M = new THREE.Matrix4()
  const P: number[] = []
  root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || !o.visible || /helmet|rear_light|wheel|tyre|tire|rim/i.test(o.name)) return
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute; if (!pos) return
    M.multiplyMatrices(inv, m.matrixWorld); const step = Math.max(1, Math.floor(pos.count / 40000))
    for (let i = 0; i < pos.count; i += step) { v.fromBufferAttribute(pos, i).applyMatrix4(M); P.push(v.x, v.y, v.z) } })
  const A = { ...DEFAULT_ANCHORS }; if (P.length < 300) return A
  // structure anti-crash : sommets proches de l'axe, entre 0,25 et 0,62 m, le plus en arrière
  let cz = -1e9; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i]) < 0.07 && P[i + 1] > 0.25 && P[i + 1] < 0.62 && P[i + 2] > cz) cz = P[i + 2]
  if (cz > 1.5) { let sy = 0, n = 0; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i]) < 0.07 && P[i + 1] > 0.25 && P[i + 1] < 0.62 && P[i + 2] > cz - 0.05) { sy += P[i + 1]; n++ }
    A.cz = cz; A.cy = n ? sy / n : A.cy }
  // dérives d'aileron : sommets hauts (0,55–1,15 m) dans les 0,6 derniers mètres, |x| maximal
  const zr = Math.max(A.cz, cz); let ex = 0
  for (let i = 0; i < P.length; i += 3) if (P[i + 1] > 0.55 && P[i + 1] < 1.15 && P[i + 2] > zr - 0.75 && Math.abs(P[i]) > ex && Math.abs(P[i]) < 0.62) ex = Math.abs(P[i])
  if (ex > 0.3) {
    let ez = -1e9, y0 = 1e9, y1 = -1e9
    for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i]) > ex - 0.035 && P[i + 1] > 0.5 && P[i + 1] < 1.15 && P[i + 2] > ez) ez = P[i + 2]
    for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i]) > ex - 0.035 && P[i + 1] > 0.5 && P[i + 1] < 1.15 && P[i + 2] > ez - 0.06) { y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]) }
    A.ex = ex - 0.012; A.ez = ez; const h = Math.max(0.12, Math.min(0.3, (y1 - y0) * 0.62)); A.eh = h; A.ey = Math.max(0.62, Math.min(1.0, (y0 + y1) / 2))
  }
  return A
}

// ---------- géométries et matériaux partagés ----------
let shared: { housingC: THREE.BufferGeometry; lensC: THREE.BufferGeometry; housingE: THREE.BufferGeometry; lensE: THREE.BufferGeometry; glowC: THREE.BufferGeometry; glowE: THREE.BufferGeometry; carbon: THREE.MeshPhysicalMaterial; ledTexC: THREE.Texture; ledTexE: THREE.Texture } | null = null

/** boîte chanfreinée (boîtier) : profil arrondi extrudé, face avant ouverte en retrait pour la lentille */
function bevelBox(w: number, h: number, d: number, r: number, seg = 2) {
  const s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r
  s.moveTo(-x, -h / 2); s.lineTo(x, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -y); s.lineTo(w / 2, y); s.quadraticCurveTo(w / 2, h / 2, x, h / 2)
  s.lineTo(-x, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, y); s.lineTo(-w / 2, -y); s.quadraticCurveTo(-w / 2, -h / 2, -x, -h / 2)
  const hole = new THREE.Path(), iw = w / 2 - r * 0.9, ih = h / 2 - r * 0.9
  hole.moveTo(-iw, -ih); hole.lineTo(-iw, ih); hole.lineTo(iw, ih); hole.lineTo(iw, -ih); hole.lineTo(-iw, -ih); s.holes.push(hole)
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: r * 0.35, bevelSize: r * 0.3, bevelSegments: seg, curveSegments: seg })
  g.translate(0, 0, -d)   // face arrière (z = 0) = plan de la lentille ; le boîtier s'enfonce vers l'avant de la voiture
  // fond du boîtier (cuvette) derrière la lentille
  const back = new THREE.PlaneGeometry(iw * 2, ih * 2).rotateY(Math.PI).translate(0, 0, -d * 0.8)
  const geo = mergeSimple([g.index ? g.toNonIndexed() : g, back.toNonIndexed()]); geo.computeVertexNormals(); return geo
}
function mergeSimple(gs: THREE.BufferGeometry[]) {
  const pos: number[] = [], nor: number[] = []
  for (const g of gs) { const p = g.getAttribute('position'), n = g.getAttribute('normal'); for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n ? n.getX(i) : 0, n ? n.getY(i) : 0, n ? n.getZ(i) : 1) } }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return out
}
/** lentille légèrement bombée (5 × 3 sommets), orientée +z, UV 0..1 pour la matrice de LED */
function lens(w: number, h: number, bulge: number) {
  const g = new THREE.PlaneGeometry(w, h, 6, 3), p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / (w / 2), v = p.getY(i) / (h / 2); p.setZ(i, -0.004 + bulge * (1 - u * u) * (1 - v * v)) }
  g.computeVertexNormals(); return g
}
/** matrice de LED (émissif) : points ronds sur fond sombre, le dégradé donne le « grain » des vrais feux */
function ledTex(cols: number, rows: number, px = 8) {
  const W = cols * px, H = rows * px, d = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = (x % px) / px - 0.5, fy = (y % px) / px - 0.5, r = Math.hypot(fx, fy) * 2
    const led = Math.max(0, 1 - r * r * 1.15), base = 0.16
    const k = Math.min(1, base + led * 0.95), i = (y * W + x) * 4
    d[i] = 255 * k; d[i + 1] = 255 * Math.min(1, led * led * 0.55 + base * 0.15); d[i + 2] = 255 * Math.min(1, led * led * 0.4 + base * 0.1); d[i + 3] = 255
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true
  return t
}
/** sphère englobante élargie (le halo est agrandi dans le nuanceur) : le test de frustum reste sûr */
function grow(g: THREE.BufferGeometry) { g.computeBoundingSphere(); g.boundingSphere!.radius *= 4; return g }
function getShared() {
  if (shared) return shared
  const carbon = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: 0.38, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.08 })
  carbon.name = 'rear_light_housing'
  shared = {
    housingC: bevelBox(0.118, 0.058, 0.05, 0.012), lensC: lens(0.098, 0.04, 0.003),
    housingE: bevelBox(0.024, 1, 0.03, 0.006), lensE: lens(0.015, 1, 0.0015),
    glowC: grow(new THREE.PlaneGeometry(0.62, 0.36)), glowE: grow(new THREE.PlaneGeometry(0.16, 1.5)),
    carbon, ledTexC: ledTex(12, 3), ledTexE: ledTex(1, 14),
  }
  return shared
}

const GLOW_VS = /* glsl */`
varying vec2 vUv; varying float vFace;
void main(){
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
  vFace = dot(n, normalize(cameraPosition - wp.xyz));
  vec4 mv = viewMatrix * wp; mv.z += 0.05;   // passe devant la lentille sans traverser la caisse
  gl_Position = projectionMatrix * mv;
}`
const GLOW_FS = /* glsl */`
uniform float uOn; uniform float uGain; varying vec2 vUv; varying float vFace;
void main(){
  vec2 q = (vUv - 0.5) * 2.0; float r = length(q);
  float a = exp(-r * r * 5.5) * 0.85 + exp(-r * r * 40.0) * 0.6;
  float dir = smoothstep(0.05, 0.65, vFace);            // directivité d'une LED : rien de face, plein de dos
  gl_FragColor = vec4(vec3(1.0, 0.07, 0.03) * a * uOn * dir * uGain, 1.0);
}`

/** matériaux propres à une voiture (lentilles + halos) : un jeu par voiture, partagé par ses LOD */
export interface RearLightMats { lensC: THREE.MeshStandardMaterial; lensE: THREE.MeshStandardMaterial; glow: THREE.ShaderMaterial; on: number }
export function makeRearLightMats(gain = 1): RearLightMats {
  const S = getShared()
  const mk = (tex: THREE.Texture) => { const m = new THREE.MeshStandardMaterial({ color: 0x3a0503, roughness: 0.12, metalness: 0.0, emissive: 0xff1608, emissiveMap: tex, emissiveIntensity: 0 }); m.name = 'rear_light_lens'; return m }
  const glow = new THREE.ShaderMaterial({ vertexShader: GLOW_VS, fragmentShader: GLOW_FS, uniforms: { uOn: { value: 0 }, uGain: { value: gain } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
  glow.name = 'rear_light_glow'
  return { lensC: mk(S.ledTexC), lensE: mk(S.ledTexE), glow, on: -1 }
}
/** allume (0..1) : lentilles émissives (HDR → bloom en Haute/Ultra) + halo */
export function setRearLights(m: RearLightMats, on: number, night = 0) {
  if (Math.abs(on - m.on) < 0.004) return
  m.on = on
  const I = on * (14 + night * 10)
  m.lensC.emissiveIntensity = I; m.lensE.emissiveIntensity = I
  ;(m.glow.uniforms.uOn as { value: number }).value = on * (0.55 + night * 0.45)
  m.glow.visible = on > 0.004   // v37 : halo éteint → aucun appel de rendu (avant : quad additif dessiné à 0)
}

/** construit l'ensemble des 3 feux (groupe enfant de la racine du modèle). lite = LOD lointain (pas de halo de dérive) */
export function buildRearLights(A: RearAnchors, mats: RearLightMats, lite = false) {
  const S = getShared(), g = new THREE.Group(); g.name = 'rear_lights'
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sy = 1, order = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.y = sy; m.name = 'rear_light_part'; m.castShadow = false; m.receiveShadow = false; m.renderOrder = order; m.frustumCulled = true; g.add(m); return m }
  // v37 : feux soumis au frustum (avant : frustumCulled = false → 19 voitures × 7 à 10 appels même hors champ / derrière la caméra)
  // LOD lointain (lite) : lentille + halo central seulement (les LED de dérive et le boîtier ne se voient plus à cette distance)
  // central : collé à la pointe de la structure anti-crash, juste en dessous (règlement : sous la poutre d'aileron)
  const cz = A.cz + 0.018
  if (!lite) add(S.housingC, S.carbon, A.cx, A.cy, cz)
  add(S.lensC, mats.lensC, A.cx, A.cy, cz)
  add(S.glowC, mats.glow, A.cx, A.cy, cz + 0.02, 1, 12)
  const ep = new THREE.Group(); ep.name = 'rear_light_endplates'; g.add(ep)
  if (lite) return g
  for (const sx of [-1, 1]) {
    const x = sx * A.ex, z = A.ez + 0.006
    const h = new THREE.Mesh(S.housingE, S.carbon); h.position.set(x, A.ey, z); h.scale.y = A.eh; ep.add(h)
    const l = new THREE.Mesh(S.lensE, mats.lensE); l.position.set(x, A.ey, z); l.scale.y = A.eh; ep.add(l)
    if (!lite) { const gl = new THREE.Mesh(S.glowE, mats.glow); gl.position.set(x, A.ey, z + 0.015); gl.scale.y = A.eh / 1.1; gl.renderOrder = 12; ep.add(gl) }
    for (const m of [h, l]) { m.name = 'rear_light_part'; m.castShadow = false; m.frustumCulled = true }
  }
  return g
}
/** remplace, dans un clone, les matériaux de lentille/halo partagés par ceux de la voiture */
export function bindRearLightMats(root: THREE.Object3D, mats: RearLightMats) {
  root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; const n = (m.material as THREE.Material).name
    if (n === 'rear_light_lens') m.material = (m.geometry === getShared().lensC) ? mats.lensC : mats.lensE
    else if (n === 'rear_light_glow') m.material = mats.glow })
}
/** feu de pluie FIA : allumé fixe sous la pluie / piste mouillée ; clignote (4 Hz) en récupération d'énergie et au limiteur */
export function rainLightState(wet: boolean, harvesting: boolean, limiter: boolean, t: number, phase = 0) {
  const blink = (Math.floor(t * 8 + phase) & 1) ? 1 : 0.1
  if (limiter) return blink
  if (wet) return 1
  return harvesting ? blink : 0
}
