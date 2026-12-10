// Barrières réelles d'un circuit extraites de SA SCÈNE 3D publiée (tuiles glTF), au format de src/track/barriers.ts.
// Même principe que Spa (tools/coll) : contours au sol des surfaces verticales visibles (murs, rails, pneus, grillages,
// bâtiments en bord de piste), jamais sur la chaussée, jamais en travers de la voie des stands.
//   node tools/extract_barriers.mjs <dossier scène (tiles.json)> <dossier piste (surface.json)> [sortie barriers.bin]
// Options (env) : MAXD=44 (distance latérale max, m) · MINH=0.35 (hauteur min au-dessus du sol, m)
//   MERGE=<barriers.bin existant> : union avec les barrières déjà publiées (on ne perd rien de ce qui existait)
//   GUARD=1 : garde-fou continu (premier mur de surface.json, au plus 36 m) là où la scène n'a aucun obstacle (comme Interlagos)
import fs from 'node:fs'
import path from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { TrackSurface, newSample } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'

const [sceneDir, trackDir, outFile] = process.argv.slice(2)
if (!sceneDir || !trackDir) { console.error('usage : node tools/extract_barriers.mjs <scène> <piste> [barriers.bin]'); process.exit(2) }
const MAXD = Number(process.env.MAXD ?? 44), MINH = Number(process.env.MINH ?? 0.35)
const meta = JSON.parse(fs.readFileSync(path.join(trackDir, 'surface.json'), 'utf8'))
const raw = fs.readFileSync(path.join(trackDir, 'surface.bin'))
const surf = new TrackSurface(meta, new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2))
let pit = null
try { const p = JSON.parse(fs.readFileSync(path.join(trackDir, 'pitlane.json'), 'utf8')); pit = p } catch { /* pas de voie des stands */ }
// matériaux qui ne sont PAS des obstacles solides (végétation, public, ciel, marquages, décalcomanies, eau…)
const SKIP = /tree|bush|leaf|foli|grass|gras|crowd|people|spectat|sky|cloud|flag|line|groove|kerb|curb|asph|road|tarmac|decal|shadow|water|lake|terrain|ground|soil|sand|grav|dirt|carpet|paint|glass|light|lamp|cable|wire|transparent|marshal|cameraman|tv_|banner_top/i
const SKIP_CLASS = new Set(['tree', 'bush', 'grass', 'crowd', 'road', 'kerb', 'paint', 'line', 'groove', 'water', 'gravel', 'carpet', 'terrain', 'overlay', 'glass', 'lamp', 'sky'])
const kindOf = (n, cls) => /tyre|tire|pneu/i.test(n) || cls === 'tyres' ? 1 : /rail|armco|metal|guard|serraglio|fence|grill|mesh|net/i.test(n) || cls === 'fence' ? 2 : /concrete|barrie|wall|jersey|mur|block|beton/i.test(n) || cls === 'barrier' ? 3 : 4

await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const tiles = JSON.parse(fs.readFileSync(path.join(sceneDir, 'tiles.json'), 'utf8')).tiles
const smp = newSample()
const segs = [] // x1 z1 x2 z2 kind
const keySet = new Set()
let triV = 0, triKept = 0
const mul = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]
for (const t of tiles) {
  const doc = await io.read(path.join(sceneDir, t.file))
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue
    const M = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial(), name = mat?.getName() ?? '', cls = mat?.getExtras()?.w11_class
      if (SKIP.test(name) || (cls && SKIP_CLASS.has(cls)) || mat?.getAlphaMode() === 'BLEND') continue
      const kind = kindOf(name, cls)
      const pos = prim.getAttribute('POSITION'); if (!pos) continue
      const idx = prim.getIndices(), n = idx ? idx.getCount() : pos.getCount()
      const P = new Float32Array(pos.getCount() * 3), e = [0, 0, 0]
      for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, e); const w = mul(M, e); P[i * 3] = w[0]; P[i * 3 + 1] = w[1]; P[i * 3 + 2] = w[2] }
      for (let k = 0; k + 2 < n; k += 3) {
        const a = idx ? idx.getScalar(k) : k, b = idx ? idx.getScalar(k + 1) : k + 1, c = idx ? idx.getScalar(k + 2) : k + 2
        const A = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], B = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], C = [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]]
        const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2]
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz)
        if (nl < 1e-6 || Math.abs(ny / nl) > 0.4) continue // surfaces verticales seulement
        triV++
        const cx = (A[0] + B[0] + C[0]) / 3, cz = (A[2] + B[2] + C[2]) / 3
        surf.sample(cx, cz, -1, smp)
        const ad = Math.abs(smp.d); if (ad > MAXD) continue
        const edge = smp.d < 0 ? surf.wl[smp.i] : surf.wr[smp.i]
        if (ad < edge + 0.3) continue // jamais sur la chaussée (contrôle précis plus bas)
        const g = smp.h, ymin = Math.min(A[1], B[1], C[1]), ymax = Math.max(A[1], B[1], C[1])
        if (ymin > g + 0.6 || ymax < g + MINH) continue // posé au sol et assez haut pour arrêter une voiture
        // empreinte au sol : les deux sommets les plus éloignés en vue de dessus
        const V = [A, B, C]; let p = 0, q = 1, best = -1
        for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) { const d = Math.hypot(V[i][0] - V[j][0], V[i][2] - V[j][2]); if (d > best) { best = d; p = i; q = j } }
        if (best < 0.05) continue
        const x1 = V[p][0], z1 = V[p][2], x2 = V[q][0], z2 = V[q][2]
        // un triangle long peut avoir son centre hors piste et une extrémité sur la chaussée : les deux bouts doivent être dehors
        let inside = false
        // (et un segment ne traverse jamais la piste : on sonde aussi l'intérieur, et les deux bouts doivent être du même côté)
        let side0 = 0
        for (let u = 0; u <= 1.0001 && !inside; u += Math.min(1, 0.5 / best)) {
          const x = x1 + (x2 - x1) * u, z = z1 + (z2 - z1) * u
          // zone libre = bord d'asphalte + 0,2 m, et au moins la largeur exploitable par la trajectoire (vibreurs, bande de dégagement) + 0,3 m
          surf.sample(x, z, -1, smp); const e2 = smp.d < 0 ? Math.max(surf.wl[smp.i] + 0.2, surf.wlR[smp.i] + 0.3) : Math.max(surf.wr[smp.i] + 0.2, surf.wrR[smp.i] + 0.3)
          if (Math.abs(smp.d) < e2) inside = true
          const sd = Math.sign(smp.d); if (!side0) side0 = sd; else if (sd !== side0 && Math.abs(smp.d) < 30) inside = true
        }
        if (inside) continue
        const Q = 0.1, k1 = `${Math.round(x1 / Q)},${Math.round(z1 / Q)}`, k2 = `${Math.round(x2 / Q)},${Math.round(z2 / Q)}`
        const key = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1
        if (keySet.has(key)) continue
        keySet.add(key); segs.push([x1, z1, x2, z2, kind]); triKept++
      }
    }
  }
}
function split(segs) { const S = []
  for (const s of segs) { const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / 4)); for (let k = 0; k < n; k++) S.push([s[0] + (s[2] - s[0]) * k / n, s[1] + (s[3] - s[1]) * k / n, s[0] + (s[2] - s[0]) * (k + 1) / n, s[1] + (s[3] - s[1]) * (k + 1) / n, s[4]]) }
  return S }
/** format de src/track/barriers.ts : grille 8 m, marge 1,6 m (comme Spa) */
function pack(S) {
  const Cg = 8, M = 1.6
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity
  for (const s of S) { x0 = Math.min(x0, s[0], s[2]); z0 = Math.min(z0, s[1], s[3]); x1 = Math.max(x1, s[0], s[2]) }
  x0 -= 16; z0 -= 16
  const gw = Math.ceil((x1 - x0 + 32) / Cg) + 1
  const cells = new Map()
  S.forEach((s, i) => {
    const ga = Math.floor((Math.min(s[0], s[2]) - M - x0) / Cg), gb = Math.floor((Math.max(s[0], s[2]) + M - x0) / Cg)
    const ha = Math.floor((Math.min(s[1], s[3]) - M - z0) / Cg), hb = Math.floor((Math.max(s[1], s[3]) + M - z0) / Cg)
    for (let gy = ha; gy <= hb; gy++) for (let gx = ga; gx <= gb; gx++) { const k = gy * gw + gx; (cells.get(k) ?? cells.set(k, []).get(k)).push(i) }
  })
  const keys = [...cells.keys()].sort((a, b) => a - b)
  const n = S.length, nc = keys.length, idxN = keys.reduce((a, k) => a + cells.get(k).length, 0)
  const pad = (4 - n % 4) % 4
  const buf = Buffer.alloc(28 + n * 16 + n + pad + nc * 4 + (nc + 1) * 4 + idxN * 4)
  buf.writeUInt32LE(n, 0); buf.writeUInt32LE(nc, 4); buf.writeFloatLE(x0, 8); buf.writeFloatLE(z0, 12); buf.writeFloatLE(Cg, 16); buf.writeUInt32LE(gw, 20); buf.writeUInt32LE(0, 24)
  let o = 28
  for (const s of S) { for (let k = 0; k < 4; k++) buf.writeFloatLE(s[k], o + k * 4); o += 16 }
  for (const s of S) buf.writeUInt8(s[4], o++)
  o += pad
  for (const k of keys) { buf.writeUInt32LE(k, o); o += 4 }
  let acc = 0; for (const k of keys) { buf.writeUInt32LE(acc, o); o += 4; acc += cells.get(k).length } buf.writeUInt32LE(acc, o); o += 4
  for (const k of keys) for (const i of cells.get(k)) { buf.writeUInt32LE(i, o); o += 4 }
  // copie alignée (les Float32Array du lecteur exigent un décalage multiple de 4)
  const out = new Uint8Array(new ArrayBuffer(buf.length)); out.set(buf); return { buffer: out.buffer, bytes: buf, n, nc }
}
const segsFromBin = file => { const bb = fs.readFileSync(file); const B = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength)); const r = []; for (let i = 0; i < B.n; i++) r.push([B.S[i * 4], B.S[i * 4 + 1], B.S[i * 4 + 2], B.S[i * 4 + 3], B.K[i]]); return r }
let merged = 0, guard = 0
if (process.env.MERGE) {
  // union : les segments déjà publiés sont conservés ; on n'ajoute que ceux de la scène qui ne doublonnent pas (milieu à > 0,5 m d'un segment existant)
  const bb = fs.readFileSync(process.env.MERGE), E = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
  const dup = (x, z) => { const [a, b] = E.cell(x, z); for (let k = a; k < b; k++) { const si = E.idx[k] * 4, x1 = E.S[si], z1 = E.S[si + 1], ex = E.S[si + 2] - x1, ez = E.S[si + 3] - z1, L2 = ex * ex + ez * ez || 1e-9
    let t = ((x - x1) * ex + (z - z1) * ez) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; if (Math.hypot(x - x1 - ex * t, z - z1 - ez * t) < 0.5) return true } return false }
  const fresh = segs.filter(s => !dup((s[0] + s[2]) / 2, (s[1] + s[3]) / 2))
  console.log(`fusion : ${segs.length - fresh.length} segments de la scène déjà couverts, ${fresh.length} ajoutés`)
  segs.length = 0; segs.push(...fresh)
  const old = segsFromBin(process.env.MERGE); merged = old.length; segs.push(...old)
}
if (process.env.GUARD === '1') {
  const B = new Barriers(pack(split(segs)).buffer.slice(0))
  const first = (i, sg, maxr) => { const cx = surf.cx[i], cz = surf.cz[i], Rx = -surf.tz[i] * sg, Rz = surf.tx[i] * sg; let hit = Infinity
    for (let r = 0; r <= maxr + 2 && hit === Infinity; r += 2) { const [p, q] = B.cell(cx + Rx * r, cz + Rz * r)
      for (let k = p; k < q; k++) { const si = B.idx[k] * 4, x1 = B.S[si], z1 = B.S[si + 1], ex = B.S[si + 2] - x1, ez = B.S[si + 3] - z1, den = Rx * ez - Rz * ex; if (Math.abs(den) < 1e-9) continue
        const u = ((x1 - cx) * ez - (z1 - cz) * ex) / den, v = ((x1 - cx) * Rz - (z1 - cz) * Rx) / den; if (u >= 0 && v >= 0 && v <= 1 && u < hit) hit = u } }
    return hit }
  const N = surf.N, step = Math.max(1, Math.round(2 / surf.ds))
  for (const sg of [-1, 1]) {
    const W = sg < 0 ? surf.WL : surf.WR
    for (let i = 0; i < N; i += step) {
      const j = (i + step) % N, wi = Math.min(W[i], 36), wj = Math.min(W[j], 36)
      if (first(i, sg, wi) <= wi + 1 && first(j, sg, wj) <= wj + 1) continue
      const P = k => { const w = Math.min(W[k], 36); return [surf.cx[k] - surf.tz[k] * sg * w, surf.cz[k] + surf.tx[k] * sg * w] }
      const a = P(i), b = P(j)
      // dans une épingle la courbe décalée se replie : on vérifie que le point est bien à la bonne distance de la piste
      surf.sample(a[0], a[1], -1, smp); if (Math.abs(smp.d) < wi - 1.5) continue
      surf.sample(b[0], b[1], -1, smp); if (Math.abs(smp.d) < wj - 1.5) continue
      segs.push([a[0], a[1], b[0], b[1], 3]); guard++
    }
  }
}
// jamais en travers de la voie des stands : on retire tout segment à moins de 3 m de son axe
let pitRemoved = 0
if (pit) {
  const px = pit.x ?? pit.path?.x, pz = pit.z ?? pit.path?.z
  if (px && pz) {
    const C = 8, grid = new Map()
    for (let i = 0; i < px.length; i++) { const k = Math.floor(px[i] / C) + ',' + Math.floor(pz[i] / C); (grid.get(k) ?? grid.set(k, []).get(k)).push(i) }
    const near = (x, z) => { const gx = Math.floor(x / C), gz = Math.floor(z / C); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of grid.get((gx + a) + ',' + (gz + b)) ?? []) if (Math.hypot(px[i] - x, pz[i] - z) < 3) return true; return false }
    for (let i = segs.length - 1; i >= 0; i--) { const s = segs[i]; if (near(s[0], s[1]) || near(s[2], s[3]) || near((s[0] + s[2]) / 2, (s[1] + s[3]) / 2)) { segs.splice(i, 1); pitRemoved++ } }
  }
}
const S = split(segs), packed = pack(S), buf = packed.bytes, n = packed.n, nc = packed.nc
const kinds = [0, 0, 0, 0, 0]; for (const s of S) kinds[s[4]]++
console.log(`triangles verticaux ${triV}, retenus ${triKept} · retirés voie des stands ${pitRemoved} · ajoutés existants ${merged} · garde-fou ${guard} · segments ${n} (pneus ${kinds[1]}, rails/grillages ${kinds[2]}, béton ${kinds[3]}, objets ${kinds[4]}) · cellules ${nc} · ${(buf.length / 1024).toFixed(0)} Ko`)
if (outFile) { fs.writeFileSync(outFile, buf); console.log('écrit', outFile) }
