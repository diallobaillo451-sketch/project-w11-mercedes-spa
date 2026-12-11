// v3 (RBR) : comme expfilter_pack_v2 mais SEULEMENT sur les accesseurs flottants (5126). La v2 décodait aussi les normales int8
// (stride 4) comme des float32 → filtre EXPONENTIAL sur des octets réinterprétés → normales nulles au décodage.
// EXT_meshopt_compression : filtre EXPONENTIAL (flottants à mantisse réduite) sur POSITION (pas ≤ 2 mm sous 2 km) et TEXCOORD
// (pas ≤ 2^-14 de l'unité UV) ; déterministe par valeur → aucune fissure entre tuiles. Nouveau fichier .x.bin (pas de mélange avec un cache ancien).
import fs from 'fs'; import path from 'path'; import zlib from 'zlib'
import { MeshoptEncoder, MeshoptDecoder } from '/workspace/w11-tools/mo/node_modules/meshoptimizer/index.js'
await MeshoptEncoder.ready; await MeshoptDecoder.ready
const DRY = process.argv.includes('--dry'), files = process.argv.slice(2).filter(a => !a.startsWith('--'))
let maxErrN = 0, g0 = 0, g1 = 0, maxErrP = 0, maxErrU = 0
for (const g of files) {
  const j = JSON.parse(fs.readFileSync(g)), dir = path.dirname(g)
  const ext = (v) => v.extensions?.EXT_meshopt_compression
  if (!j.bufferViews?.some(ext)) continue
  const sem = new Map()
  for (const m of j.meshes ?? []) for (const p of m.primitives) for (const [k, v] of Object.entries(p.attributes)) { const bv = j.accessors[v].bufferView; const kk = j.accessors[v].componentType === 5126 ? k : 'INT_' + k; const o = sem.get(bv); sem.set(bv, o && o !== kk ? 'MIXED' : kk) }
  const bufIdx = new Set(j.bufferViews.map(v => ext(v)?.buffer).filter(x => x !== undefined)); if (bufIdx.size !== 1) { console.log('skip multi', g); continue }
  const bi = [...bufIdx][0], uri = j.buffers[bi].uri, src = fs.readFileSync(path.join(dir, uri))
  // vues non compressées éventuelles dans le même buffer : on recopie tout dans l'ordre
  const parts = []; let off = 0; const push = b => { const o = off; parts.push(b); off += b.length; const pad = (4 - off % 4) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad } return o }
  for (const [i, v] of j.bufferViews.entries()) {
    const e = ext(v)
    if (!e) { if (v.buffer === bi) { const raw = src.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength); v.byteOffset = push(raw) } continue }
    let data = src.subarray(e.byteOffset ?? 0, (e.byteOffset ?? 0) + e.byteLength)
    const s = sem.get(i) ?? ''
    if (e.mode === 'ATTRIBUTES' && !e.filter && (s === 'POSITION' || /^TEXCOORD_/.test(s)) && e.byteStride % 4 === 0) {
      const dec = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(dec, e.count, e.byteStride, data, e.mode)
      const f = new Float32Array(dec.buffer); let mx = 0; for (const x of f) { const a = Math.abs(x); if (a > mx && isFinite(a)) mx = a }
      const k = Math.max(0, Math.ceil(Math.log2(mx + 1e-9)))
      const bits = s === 'NORMAL' ? 12 : s === 'POSITION' ? 20 : Math.max(12, Math.min(24, k + 14))
      if (bits < 24) {
        const fd = MeshoptEncoder.encodeFilterExp(f, e.count, e.byteStride, bits, 'Separate')
        const enc = MeshoptEncoder.encodeGltfBuffer(fd, e.count, e.byteStride, 'ATTRIBUTES')
        const chk = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(chk, e.count, e.byteStride, enc, 'ATTRIBUTES', 'EXPONENTIAL')
        const cf = new Float32Array(chk.buffer); let me = 0; for (let q = 0; q < f.length; q++) { const d = Math.abs(cf[q] - f[q]); if (d > me) me = d }
        if (s === 'NORMAL') maxErrN = Math.max(maxErrN, me); else if (s === 'POSITION') maxErrP = Math.max(maxErrP, me); else maxErrU = Math.max(maxErrU, me)
        if (s === 'NORMAL' ? me <= 0.0005 : s === 'POSITION' ? me <= 0.0025 : me <= Math.max(2 ** -13, 1e-6)) { data = Buffer.from(enc); e.filter = 'EXPONENTIAL' }
      }
    }
    e.byteOffset = push(data); e.byteLength = data.length
  }
  const out = Buffer.concat(parts)
  g0 += zlib.gzipSync(src, { level: 6 }).length; g1 += zlib.gzipSync(out, { level: 6 }).length
  const nu = uri.replace(/(\.mo)?\.bin$/, '') + '.x.bin'
  j.buffers[bi].uri = nu; j.buffers[bi].byteLength = out.length
  if (!DRY) { fs.writeFileSync(path.join(dir, nu), out); fs.writeFileSync(g + '.tmp', JSON.stringify(j)); fs.renameSync(g + '.tmp', g); if (nu !== uri) fs.unlinkSync(path.join(dir, uri)) }
}
console.log('gz', (g0 / 1e6).toFixed(1), '→', (g1 / 1e6).toFixed(1), 'Mo ; normales', maxErrN.toFixed(5), '; erreur max position', maxErrP.toFixed(5), 'm ; UV', maxErrU.toExponential(2))
