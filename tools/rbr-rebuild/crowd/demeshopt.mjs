// décompresse EXT_meshopt_compression : <in.gltf> <out.gltf> (buffer unique out.bin)
import fs from 'fs'; import path from 'path'
import { MeshoptDecoder } from '/workspace/f1-game/repo/source/game/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js'
const [inp, out] = process.argv.slice(2); await MeshoptDecoder.ready
const g = JSON.parse(fs.readFileSync(inp, 'utf8')), dir = path.dirname(inp)
const bufs = g.buffers.map(b => b.uri ? fs.readFileSync(path.join(dir, b.uri)) : null)
const chunks = []; let off = 0
const nbv = g.bufferViews.map(bv => {
  const e = bv.extensions?.EXT_meshopt_compression; let data
  if (e) { const src = bufs[e.buffer].subarray(e.byteOffset ?? 0, (e.byteOffset ?? 0) + e.byteLength); const dst = new Uint8Array(e.count * e.byteStride)
    MeshoptDecoder.decodeGltfBuffer(dst, e.count, e.byteStride, src, e.mode, e.filter ?? 'NONE'); data = Buffer.from(dst.buffer) }
  else { const b = bufs[bv.buffer]; if (!b) return null; data = b.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength) }
  const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad }
  const r = { buffer: 0, byteOffset: off, byteLength: data.length }; if (bv.byteStride || e?.byteStride && e.mode === 'ATTRIBUTES') r.byteStride = bv.byteStride ?? e.byteStride
  chunks.push(data); off += data.length; return r })
g.bufferViews = nbv.map(x => x ?? { buffer: 0, byteOffset: 0, byteLength: 0 })
g.buffers = [{ uri: path.basename(out).replace('.gltf', '.bin'), byteLength: off }]
delete g.images; for (const t of g.textures ?? []) delete t.source
fs.writeFileSync(out.replace('.gltf', '.bin'), Buffer.concat(chunks)); fs.writeFileSync(out, JSON.stringify(g))
