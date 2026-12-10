// Géométrie qui empiète sur la chaussée : triangles dont le centre est sur l'asphalte (|d| < bord - marge) et qui dépassent
// du sol de plus de MINH en partant de moins de 1,5 m (panneaux, murs, objets posés sur la piste). Regroupe par matériau et par tranche de 25 m.
//   node tools/audit_track_intrusions.mjs <dossier scène> <dossier piste> [MINH=0.25] [MARGE=0.3]
import fs from 'node:fs'; import path from 'node:path'
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder } from 'meshoptimizer'
import { TrackSurface, newSample } from '../src/track/surface.ts'
const [sceneDir, trackDir, MINH = '0.25', MARGIN = '0.3'] = process.argv.slice(2)
const meta = JSON.parse(fs.readFileSync(path.join(trackDir, 'surface.json'), 'utf8')); const raw = fs.readFileSync(path.join(trackDir, 'surface.bin'))
const surf = new TrackSurface(meta, new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2)); const smp = newSample()
await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const tiles = JSON.parse(fs.readFileSync(path.join(sceneDir, 'tiles.json'), 'utf8')).tiles
const mul = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]
const acc = new Map()
for (const t of tiles) { const doc = await io.read(path.join(sceneDir, t.file))
  for (const node of doc.getRoot().listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; const M = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) { const mat = prim.getMaterial(), name = mat?.getName() ?? '', ex = mat?.getExtras() ?? {}
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices(); if (!pos) continue
      const n = idx ? idx.getCount() : pos.getCount(), e = [0, 0, 0]
      for (let k = 0; k + 2 < n; k += 3) { const V = [0, 1, 2].map(j => { pos.getElement(idx ? idx.getScalar(k + j) : k + j, e); return mul(M, e) })
        const cx = (V[0][0] + V[1][0] + V[2][0]) / 3, cz = (V[0][2] + V[1][2] + V[2][2]) / 3
        surf.sample(cx, cz, -1, smp); const edge = smp.d < 0 ? surf.wl[smp.i] : surf.wr[smp.i]
        if (Math.abs(smp.d) > edge - +MARGIN) continue
        const ymax = Math.max(V[0][1], V[1][1], V[2][1]) - smp.h, ymin = Math.min(V[0][1], V[1][1], V[2][1]) - smp.h
        if (ymax < +MINH || ymin > 1.5) continue // au-dessus de 1,5 m : passerelles, portiques (la voiture passe dessous)
        const key = `${name} [${ex.w11_class ?? ''} ${ex.w11_src ?? ''}] ${t.file}`
        const a = acc.get(key) || { n: 0, s: new Set(), h: 0, d: [99, -99] }; a.n++; a.s.add(Math.floor(smp.s / 25) * 25); a.h = Math.max(a.h, ymax); a.lo = Math.min(a.lo ?? 99, ymin); a.d[0] = Math.min(a.d[0], smp.d); a.d[1] = Math.max(a.d[1], smp.d); acc.set(key, a) } } } }
for (const [k, a] of [...acc].sort((x, y) => y[1].n - x[1].n)) console.log(a.n, 'h' + a.lo.toFixed(1) + '..' + a.h.toFixed(1), 'd', a.d.map(v => v.toFixed(1)).join('..'), 's', [...a.s].sort((x, y) => x - y).slice(0, 12).join(','), a.s.size > 12 ? '…' : '', '|', k)
