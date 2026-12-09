#!/usr/bin/env node
/**
 * Convertit un GLB de voiture « brut » (export Sketchfab : tourné, 400 000 triangles, 36 textures, 50 Mo) en voiture du jeu :
 *  - repère voiture : avant = −Z, X = droite, sol à y = 0, origine au milieu de l'empattement (comme les F1 et la safety car) ;
 *  - nœuds de roues au format de carRig.ts : W_FL/FR/RL/RR (moyeu, braque + suspension) → W_xx_spin (pneu, jante, disque : tournent),
 *    étriers et plaquettes dans le moyeu mais hors rotation ;
 *  - matériaux nommés pour les rôles du moteur de rendu (…_PAINT, …_Tyre, …_wheel_rim, …_brake_disc, …_caliper, …_glass…) ;
 *  - allègement par pièce (simplification meshopt) et textures redimensionnées en WebP, puis compression meshopt.
 *
 * Usage : node tools/build_gt_car.mjs <brut.glb> <sortie_hi.glb> <sortie.json> [id=gt296]
 * Les noms de maillages / matériaux de CFG sont propres au modèle Ferrari 296 GT3 (vecarz) : à adapter pour un autre GLB.
 */
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { transformMesh, weld, dedup, prune, reorder, simplifyPrimitive, getBounds } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { writeFileSync } from 'node:fs'

const [inp, out, outMeta, id = 'gt296'] = process.argv.slice(2)
if (!inp || !out || !outMeta) { console.error('usage: node tools/build_gt_car.mjs <brut.glb> <sortie_hi.glb> <sortie.json> [id]'); process.exit(1) }

const CFG = {
  tireMat: 'mat_235', rimMat: 'mat_75', coverMat: 'mat_36', brakeMat: 'mat_232', carbonMat: 'mat_236', blurMat: 'mat_57',
  paintMat: 'mat_220', glassMat: 'Window', lightMat: 'AR3DMat_PBR_Light_Cool_White',
  steeringWheel: 'Object_149',                    // volant Ferrari : devient le nœud STEERING_WHEEL (axe = normale du volant), tourné par carRig
  helmet: ['Object_68', 'Object_71'],             // casque + HANS du modèle (masqués en vue cockpit grâce à leur nom)
  // taux de simplification par maillage (sinon règle par nombre de triangles) : intérieur et pièces cachées très allégés
  ratio: {
    Object_122: 0.28, Object_116: 0.4, Object_110: 0.5, Object_113: 0.5, Object_206: 0.4, Object_119: 0.6,
    Object_146: 0.1, Object_143: 0.1, Object_155: 0.12, Object_137: 0.12, Object_134: 0.3,
    Object_98: 0.15, Object_149: 0.15, Object_68: 0.12, Object_218: 0.15, Object_101: 0.3, Object_104: 0.4,
  },
  texMax: 1024, paintTexMax: 2048, webpQuality: 80,
}

// --- algèbre 4×4 (colonnes d'abord, comme glTF)
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s } return o }
const T4 = (x, y, z) => { const m = I4(); m[12] = x; m[13] = y; m[14] = z; return m }
const pt = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]
const r3 = v => v.map(x => +x.toFixed(4))
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l) }
const basis4 = (x, y, z) => [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, 0, 0, 0, 1]      // colonnes x, y, z
const basisT4 = (x, y, z) => [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1]     // transposée = inverse
function quatFromBasis(x, y, z) {
  const m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2], tr = m00 + m11 + m22
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4] }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s] }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s] }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2; return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]
}
/** axes principaux d'un nuage de points (Jacobi sur la covariance 3×3) : renvoie [centre, vecteurs propres triés par variance croissante] */
function pca(points) {
  const n = points.length / 3, c = [0, 0, 0]
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += points[i * 3 + k] / n
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  for (let i = 0; i < n; i++) { const d = [0, 1, 2].map(k => points[i * 3 + k] - c[k]); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) A[a][b] += d[a] * d[b] / n }
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 40; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(A[p][q]) < 1e-14) continue
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), cs = 1 / Math.sqrt(t * t + 1), sn = t * cs
      for (let k = 0; k < 3; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = cs * akp - sn * akq; A[k][q] = sn * akp + cs * akq }
      for (let k = 0; k < 3; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = cs * apk - sn * aqk; A[q][k] = sn * apk + cs * aqk }
      for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = cs * vkp - sn * vkq; V[k][q] = sn * vkp + cs * vkq }
    }
  }
  const ev = [0, 1, 2].map(k => ({ val: A[k][k], vec: [V[0][k], V[1][k], V[2][k]] })).sort((a, b) => a.val - b.val)
  return [c, ev.map(e => e.vec)]
}

await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(inp)
const root = doc.getRoot(), scene = root.listScenes()[0]
const triCount = mesh => mesh.listPrimitives().reduce((s, p) => s + (p.getIndices() ? p.getIndices().getCount() / 3 : 0), 0)
const matNames = mesh => [...new Set(mesh.listPrimitives().map(p => p.getMaterial()?.getName() ?? '-'))]
const meshNodes = root.listNodes().filter(n => n.getMesh())
console.log('maillages', meshNodes.length, 'triangles', meshNodes.reduce((s, n) => s + triCount(n.getMesh()), 0))

// un accessor ne doit appartenir qu'à un maillage (sinon transformMesh l'appliquerait deux fois)
{ const seen = new Set(); for (const n of meshNodes) for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'); if (seen.has(a)) throw new Error('accessor partagé : ' + n.getName()); seen.add(a) } }

// --- repère voiture à partir des 4 pneus
const tires = meshNodes.filter(n => matNames(n.getMesh()).includes(CFG.tireMat))
if (tires.length !== 4) throw new Error('4 pneus attendus, trouvés ' + tires.length)
const tb = tires.map(n => { const b = getBounds(n); return { n, c: [0, 1, 2].map(k => (b.min[k] + b.max[k]) / 2), d: b.max[1] - b.min[1], minY: b.min[1] } })
tb.sort((a, b) => a.d - b.d)                                   // les 2 plus petits = essieu AV
const front = [0, 1, 2].map(k => (tb[0].c[k] + tb[1].c[k]) / 2), rear = [0, 1, 2].map(k => (tb[2].c[k] + tb[3].c[k]) / 2)
let fx = front[0] - rear[0], fz = front[2] - rear[2]; const wheelbase = Math.hypot(fx, fz); fx /= wheelbase; fz /= wheelbase
const Ry = [-fz, 0, -fx, 0, 0, 1, 0, 0, fx, 0, -fz, 0, 0, 0, 0, 1] // envoie l'avant sur −Z
const mid = [(front[0] + rear[0]) / 2, 0, (front[2] + rear[2]) / 2], groundY = Math.min(...tb.map(t => t.minY))
const C = mul(T4(0, -groundY, 0), mul(Ry, T4(-mid[0], 0, -mid[2])))
console.log('empattement', wheelbase.toFixed(3), 'rotation Y', (Math.atan2(fx, -fz) * 180 / Math.PI).toFixed(2) + '°', 'sol', groundY.toFixed(3))

// --- cuisson du repère voiture dans la géométrie
const baked = meshNodes.map(n => { const mesh = n.getMesh(); transformMesh(mesh, mul(C, n.getWorldMatrix())); return { name: n.getName(), mesh } })
const bounds = mesh => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of mesh.listPrimitives()) { const a = p.getAttribute('POSITION'), mn = a.getMin([0, 0, 0]), mx = a.getMax([0, 0, 0]); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], mn[k]); hi[k] = Math.max(hi[k], mx[k]) } } return { lo, hi, c: lo.map((v, k) => (v + hi[k]) / 2), d: hi.map((v, k) => v - lo[k]) } }
const wheel = {}
for (const t of tb) { const c = pt(C, t.c); const key = (c[2] < 0 ? 'F' : 'R') + (c[0] < 0 ? 'L' : 'R'); wheel[key] = { c, r: t.d / 2 } }
for (const k of ['FL', 'FR', 'RL', 'RR']) if (!wheel[k]) throw new Error('roue manquante ' + k)
const nearest = c => Object.entries(wheel).map(([k, w]) => [k, Math.hypot(w.c[0] - c[0], w.c[1] - c[1], w.c[2] - c[2])]).sort((a, b) => a[1] - b[1])[0][0]

// --- matériaux : noms de rôles du moteur de rendu ; étrier = copie du matériau de frein (le disque seul rougeoie)
const mat = name => root.listMaterials().find(m => m.getName() === name)
const paint = mat(CFG.paintMat).setName(`${id}_PAINT`)
mat(CFG.tireMat).setName(`${id}_Tyre`); mat(CFG.rimMat).setName(`${id}_wheel_rim`)
const disc = mat(CFG.brakeMat).setName(`${id}_brake_disc`), caliper = disc.clone().setName(`${id}_caliper`)
mat(CFG.glassMat)?.setName(`${id}_glass`); mat(CFG.lightMat)?.setName(`${id}_light_led`); mat(CFG.carbonMat)?.setName(`${id}_carbon`)

// --- classement des maillages
const rootNode = doc.createNode(`${id}_root`), body = doc.createNode(`${id}_body`)
rootNode.addChild(body)
const hub = {}, spin = {}
for (const k of ['FL', 'FR', 'RL', 'RR']) { hub[k] = doc.createNode('W_' + k).setTranslation(r3([wheel[k].c[0], wheel[k].r, wheel[k].c[2]])); spin[k] = doc.createNode(`W_${k}_spin`); hub[k].addChild(spin[k]); rootNode.addChild(hub[k]) }
const keep = []
for (const { name, mesh } of baked) {
  const m = matNames(mesh), b = bounds(mesh)
  let place = 'body', drop = false
  if (m.includes(CFG.blurMat)) drop = true
  else if (name === CFG.steeringWheel) place = 'wheel'
  else if (CFG.helmet.includes(name)) place = 'helmet'
  else if (m.includes(`${id}_Tyre`)) place = 'spin'
  else if (m.includes(CFG.rimMat) || m.includes(`${id}_wheel_rim`)) place = 'spin'
  else if (m.includes(CFG.coverMat)) place = 'spin'
  else if (m.includes(`${id}_brake_disc`)) { place = b.d[0] < 0.09 ? 'spin' : 'hub'; if (place === 'hub') for (const p of mesh.listPrimitives()) p.setMaterial(caliper) }
  else if (m.includes(`${id}_carbon`) && triCount(mesh) < 100) { const w = wheel[nearest(b.c)]; if (Math.hypot(w.c[2] - b.c[2], w.c[1] - b.c[1]) < w.r) place = 'hub' }
  keep.push({ name, mesh, place, drop, b })
}
for (const n of root.listNodes()) if (!['W_FL', 'W_FR', 'W_RL', 'W_RR'].includes(n.getName()) && !n.getName().startsWith('W_') && n !== rootNode && n !== body) n.dispose()
for (const c of scene.listChildren()) scene.removeChild(c)
let wheelParts = 0
for (const { name, mesh, place, drop, b } of keep) {
  if (drop) { mesh.dispose(); continue }
  if (place === 'body') { body.addChild(doc.createNode(name).setMesh(mesh)); continue }
  if (place === 'helmet') { body.addChild(doc.createNode(name === CFG.helmet[0] ? 'Helmet_GT' : 'HANS_GT').setMesh(mesh)); continue }
  if (place === 'wheel') {                                           // volant : repère local = (X' droite, Y' haut, Z' = normale du volant vers le pilote)
    const pts = []; for (const p of mesh.listPrimitives()) pts.push(...p.getAttribute('POSITION').getArray())
    const [c, ev] = pca(pts); let n = ev[0]; if (n[2] < 0) n = n.map(v => -v)
    const Y = norm([0 - n[1] * 0, 1, 0].map((v, i) => v - n[1] * n[i])), X = norm(cross(Y, n))
    transformMesh(mesh, mul(basisT4(X, Y, n), T4(-c[0], -c[1], -c[2])))
    keep.swInfo = { c, n, q: quatFromBasis(X, Y, n) }
    rootNode.addChild(doc.createNode('STEERING_WHEEL').setTranslation(r3(c)).setRotation(keep.swInfo.q.map(v => +v.toFixed(6))).setMesh(mesh)); continue
  }
  const k = nearest(b.c), w = wheel[k]
  transformMesh(mesh, T4(-w.c[0], -w.c[1], -w.c[2]))               // géométrie exprimée dans le repère du moyeu
  const nm = (place === 'spin' ? `${k}_spin_` : `${k}_hub_`) + (mesh.listPrimitives()[0].getMaterial()?.getName().replace(`${id}_`, '') ?? 'part') + '_' + name.replace('Object_', '')
  ;(place === 'spin' ? spin[k] : hub[k]).addChild(doc.createNode(nm).setMesh(mesh)); wheelParts++
}
scene.addChild(rootNode)
console.log('pièces de roue', wheelParts, 'rayons', Object.fromEntries(Object.entries(wheel).map(([k, w]) => [k, +w.r.toFixed(4)])))

// --- allègement
await doc.transform(weld())
let before = 0, after = 0
for (const { name, mesh, drop } of keep) {
  if (drop) continue
  const tri = triCount(mesh); before += tri
  const ratio = CFG.ratio[name] ?? (tri > 20000 ? 0.3 : tri > 8000 ? 0.4 : tri > 2500 ? 0.6 : 1)
  if (ratio < 1) for (const p of mesh.listPrimitives()) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error: 0.02, lockBorder: false })
  after += triCount(mesh)
}
console.log('triangles', before, '→', after)
await doc.transform(prune(), dedup(), reorder({ encoder: MeshoptEncoder }))

// --- textures : WebP redimensionné (peinture 2048, le reste 1024)
doc.createExtension(EXTTextureWebP).setRequired(true)
const paintTex = paint.getBaseColorTexture()
let bytes0 = 0, bytes1 = 0
for (const t of root.listTextures()) {
  const img = t.getImage(); if (!img) continue
  bytes0 += img.byteLength
  const cap = t === paintTex ? CFG.paintTexMax : CFG.texMax
  const buf = await sharp(Buffer.from(img)).resize({ width: cap, height: cap, fit: 'inside', withoutEnlargement: true }).webp({ quality: CFG.webpQuality, alphaQuality: 90 }).toBuffer()
  t.setImage(new Uint8Array(buf)).setMimeType('image/webp'); bytes1 += buf.length
}
console.log('textures', (bytes0 / 1e6).toFixed(1), 'Mo →', (bytes1 / 1e6).toFixed(1), 'Mo')

// --- meta : seat/tcam recalés ensuite (voir README) ; wheels au format des autres voitures (Blender : x, avant +y, haut +z)
const hb = keep.find(k => k.name === CFG.helmet[0]).b
const eye = [hb.c[0], hb.c[1] + 0.02, hb.c[2] - 0.10]                // œil : devant le centre du casque
const all = keep.filter(k => !k.drop).map(k => k.b)
const bb = { lo: [0, 1, 2].map(i => Math.min(...all.map(b => b.lo[i]))), hi: [0, 1, 2].map(i => Math.max(...all.map(b => b.hi[i]))) }
const meta = {
  id, src: inp.split('/').pop(), license: 'CC-BY-NC-4.0 — Ferrari 296 GT3 | www.vecarz.com, vecarz (Sketchfab)',
  driver: false,                                                  // pas de pilote F1 greffé : casque, HANS et volant sont ceux du modèle
  eye_gltf: r3(eye), sw_gltf: r3(keep.swInfo.c), sw_axis: r3(keep.swInfo.n), steer_deg: 200, tcam_gltf: [0, 1.3, 0.3], seat_gltf: [0, 0, 0],
  wheelbase: +wheelbase.toFixed(4), trackF: +(2 * Math.abs(wheel.FR.c[0])).toFixed(4), trackR: +(2 * Math.abs(wheel.RR.c[0])).toFixed(4),
  wheels: Object.fromEntries(Object.entries(wheel).map(([k, w]) => [k, { c: r3([w.c[0], -w.c[2], w.c[1]]), r: +w.r.toFixed(4) }])),
  bbox_gltf: [r3(bb.lo), r3(bb.hi)],
}
writeFileSync(outMeta, JSON.stringify(meta, null, 2))
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(out, doc)
console.log('écrit', out)
