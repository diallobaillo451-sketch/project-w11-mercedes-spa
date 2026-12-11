// circuits-fix : géométrie des tuiles d'un circuit (meshopt décodé, transformations appliquées) → positions/indices/matériau pour l'analyse Python
import fs from 'node:fs'
import { MeshoptDecoder } from '/workspace/f1-game/repo/wt_live_tmp/source/game/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js'
const [dir, out] = process.argv.slice(2)
await MeshoptDecoder.ready
const T = JSON.parse(fs.readFileSync(dir + '/tiles.json', 'utf8'))
const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }
const parts = [], blobs = []; let off = 0
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o }
const trs = n => { if (n.matrix) return n.matrix; const [tx, ty, tz] = n.translation ?? [0, 0, 0], [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1]
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1] }
for (const t of T.tiles) {
  const f = (fs.existsSync(dir + '/' + t.file) ? t.file : t.file.replace('.gltf', '_lm.gltf')); if (!fs.existsSync(dir + '/' + f)) continue
  const g = JSON.parse(fs.readFileSync(dir + '/' + f, 'utf8'))
  const bins = g.buffers.map(b => b.uri ? fs.readFileSync(dir + '/' + b.uri) : null)
  const views = g.bufferViews.map(v => { const e = v.extensions?.EXT_meshopt_compression
    if (e) { const src = bins[e.buffer]; const dst = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(dst, e.count, e.byteStride, new Uint8Array(src.buffer, src.byteOffset + (e.byteOffset ?? 0), e.byteLength), e.mode, e.filter); return { data: dst, stride: e.byteStride } }
    const b = bins[v.buffer]; if (!b) return null; return { data: new Uint8Array(b.buffer, b.byteOffset + (v.byteOffset ?? 0), v.byteLength), stride: v.byteStride } })
  const acc = (i) => { const a = g.accessors[i], v = views[a.bufferView], C = CT[a.componentType], nc = NC[a.type], es = C.BYTES_PER_ELEMENT
    const stride = v.stride || nc * es, o = new Float64Array(a.count * nc), dv = new DataView(v.data.buffer, v.data.byteOffset + (a.byteOffset ?? 0))
    const rd = { 5120: (p) => dv.getInt8(p), 5121: (p) => dv.getUint8(p), 5122: (p) => dv.getInt16(p, true), 5123: (p) => dv.getUint16(p, true), 5125: (p) => dv.getUint32(p, true), 5126: (p) => dv.getFloat32(p, true) }[a.componentType]
    const norm = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 0
    for (let k = 0; k < a.count; k++) for (let c = 0; c < nc; c++) { let x = rd(k * stride + c * es); if (norm) x = Math.max(-1, x / norm); o[k * nc + c] = x }
    return o }
  const walk = (ni, M) => { const n = g.nodes[ni], W = mul(M, trs(n))
    if (n.mesh !== undefined) for (const p of g.meshes[n.mesh].primitives) { if ((p.mode ?? 4) !== 4 || p.indices === undefined) continue
      const P = acc(p.attributes.POSITION), I = acc(p.indices), nv = P.length / 3, pos = new Float32Array(nv * 3)
      for (let k = 0; k < nv; k++) { const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2]; pos[k * 3] = W[0] * x + W[4] * y + W[8] * z + W[12]; pos[k * 3 + 1] = W[1] * x + W[5] * y + W[9] * z + W[13]; pos[k * 3 + 2] = W[2] * x + W[6] * y + W[10] * z + W[14] }
      const idx = Uint32Array.from(I), mat = g.materials?.[p.material]?.name ?? ''
      parts.push({ tile: t.id, mat, mesh: n.name ?? '', nv, ni: idx.length, off }); blobs.push(Buffer.from(pos.buffer), Buffer.from(idx.buffer)); off += pos.byteLength + idx.byteLength }
    for (const c of n.children ?? []) walk(c, W) }
  const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  for (const r of g.scenes[g.scene ?? 0].nodes) walk(r, I4)
}
fs.writeFileSync(out + '.bin', Buffer.concat(blobs)); fs.writeFileSync(out + '.json', JSON.stringify(parts))
console.log('parts', parts.length, 'Mo', (off / 1e6).toFixed(1))
