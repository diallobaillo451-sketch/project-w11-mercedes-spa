// Sources sonores du public : où sont les tribunes, et combien de monde (poids). Une seule fois par circuit, hors ligne.
//   node tools/crowd_audio_sources.mjs <dossier scène> <dossier piste>   → <dossier piste>/crowd_audio.json { n, p: [x, y, z, poids, …] }
// Sources : places assises de crowd.bin (1 place = 1) ; sinon/en plus les matériaux de tribune du modèle (classe w11 « crowd »/« stand »
// ou nom contenant crowd/stand/tribun/grandstand/gstand) : surface horizontale projetée / 0,6 m² par spectateur.
// Regroupées en cellules de 45 m puis fusionnées (< 60 m) : une tribune = une source, positionnée au barycentre pondéré.
import fs from 'node:fs'; import path from 'node:path'
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder } from 'meshoptimizer'
const [sceneDir, trackDir] = process.argv.slice(2)
const cells = new Map()
const add = (x, y, z, w) => { const k = Math.floor(x / 45) + ',' + Math.floor(z / 45); const c = cells.get(k) || { x: 0, y: 0, z: 0, w: 0 }; c.x += x * w; c.y += y * w; c.z += z * w; c.w += w; cells.set(k, c) }
let seats = 0
const cb = path.join(trackDir, 'crowd.bin')
if (fs.existsSync(cb)) { const b = fs.readFileSync(cb); const n = b.readUInt32LE(0); const A = new Float32Array(b.buffer.slice(b.byteOffset + 4, b.byteOffset + 4 + n * 16)); for (let i = 0; i < n; i++) add(A[i * 4], A[i * 4 + 1], A[i * 4 + 2], 1); seats = n }
let area = 0
if (!seats) {
  await MeshoptDecoder.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  const tj = path.join(sceneDir, 'tiles.json'); const files = fs.existsSync(tj) ? JSON.parse(fs.readFileSync(tj, 'utf8')).tiles.map(t => t.file) : fs.readdirSync(sceneDir).filter(f => /\.(gltf|glb)$/.test(f))
  const RX = /crowd|stand|tribun|gstand|grandstand|spectat/i
  const mul = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]
  for (const f of files) { let doc; try { doc = await io.read(path.join(sceneDir, f)) } catch { continue }
    for (const node of doc.getRoot().listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; const M = node.getWorldMatrix()
      for (const prim of mesh.listPrimitives()) { const mat = prim.getMaterial(); const cls = (mat?.getExtras() ?? {}).w11_class
        if (!(cls === 'crowd' || cls === 'stand' || RX.test(mat?.getName() ?? '') || RX.test(node.getName() ?? ''))) continue
        if (/standard|standing|stand-?by/i.test(mat?.getName() ?? '') && cls !== 'stand') continue
        const pos = prim.getAttribute('POSITION'), idx = prim.getIndices(); if (!pos) continue
        const n = idx ? idx.getCount() : pos.getCount(), e = [0, 0, 0]
        for (let k = 0; k + 2 < n; k += 3) { const V = [0, 1, 2].map(j => { pos.getElement(idx ? idx.getScalar(k + j) : k + j, e); return mul(M, e) })
          const ax = V[1][0] - V[0][0], az = V[1][2] - V[0][2], bx = V[2][0] - V[0][0], bz = V[2][2] - V[0][2]
          const a = Math.abs(ax * bz - az * bx) / 2; if (a < 1e-3) continue
          area += a; add((V[0][0] + V[1][0] + V[2][0]) / 3, (V[0][1] + V[1][1] + V[2][1]) / 3, (V[0][2] + V[1][2] + V[2][2]) / 3, a / 0.6) } } } }
}
// fusion des cellules voisines en tribunes
let S = [...cells.values()].filter(c => c.w > 30).map(c => ({ x: c.x / c.w, y: c.y / c.w, z: c.z / c.w, w: c.w }))
for (let merged = true; merged;) { merged = false
  for (let i = 0; i < S.length && !merged; i++) for (let j = i + 1; j < S.length; j++) { const a = S[i], b = S[j]
    if (Math.hypot(a.x - b.x, a.z - b.z) < 60) { const w = a.w + b.w; S[i] = { x: (a.x * a.w + b.x * b.w) / w, y: (a.y * a.w + b.y * b.w) / w, z: (a.z * a.w + b.z * b.w) / w, w }; S.splice(j, 1); merged = true; break } } }
// aucun matériau reconnaissable (ex. Shanghai : noms génériques) : tribune principale le long de la ligne droite des stands,
// du côté opposé à la voie des stands (comme sur tous les circuits F1), 3 sources de 6 000 places
if (!S.length) {
  const sj = JSON.parse(fs.readFileSync(path.join(trackDir, 'surface.json'), 'utf8')); const pl = fs.existsSync(path.join(trackDir, 'pitlane.json')) ? JSON.parse(fs.readFileSync(path.join(trackDir, 'pitlane.json'), 'utf8')) : null
  const pd = pl?.d?.length ? pl.d.reduce((a, b) => a + b, 0) / pl.d.length : 1, side = pd > 0 ? -1 : 1, N = sj.N
  for (const s0 of [-120, 0, 120]) { const i = ((Math.round(s0 / sj.ds) % N) + N) % N, j = (i + 1) % N
    const tx = sj.cx[j] - sj.cx[i], tz = sj.cz[j] - sj.cz[i], l = Math.hypot(tx, tz) || 1, rx = tz / l, rz = -tx / l, off = side * ((side < 0 ? sj.wallL[i] : sj.wallR[i]) || 12) + side * 25
    S.push({ x: sj.cx[i] + rx * off, y: sj.cy[i] + 8, z: sj.cz[i] + rz * off, w: 6000 }) }
  console.log('  (repli : tribune principale estimée le long de la ligne droite, côté', side > 0 ? 'droit' : 'gauche', ')')
}
S.sort((a, b) => b.w - a.w); S = S.slice(0, 48)
const out = { n: S.length, src: seats ? 'crowd.bin' : 'materials', p: S.flatMap(s => [+s.x.toFixed(1), +s.y.toFixed(1), +s.z.toFixed(1), Math.round(s.w)]) }
fs.writeFileSync(path.join(trackDir, 'crowd_audio.json'), JSON.stringify(out))
console.log(path.basename(trackDir), out.src, 'tribunes', S.length, 'spectateurs ≈', Math.round(S.reduce((a, s) => a + s.w, 0)))
