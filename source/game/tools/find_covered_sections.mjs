// Usage : node tools/find_covered_sections.mjs <dossier scène> <dossier piste> [sortie.json] — sert à placer les zones de tools/night_zones.py
// stations de la piste couvertes par une structure (pont, hôtel, tribune, tunnel) : triangles au-dessus de l'asphalte entre 3 et 30 m
import fs from 'node:fs'; import path from 'node:path'
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder } from 'meshoptimizer'
import { TrackSurface, newSample } from '../src/track/surface.ts'
const [sceneDir, trackDir, out] = process.argv.slice(2)
const meta = JSON.parse(fs.readFileSync(path.join(trackDir, 'surface.json'), 'utf8')); const raw = fs.readFileSync(path.join(trackDir, 'surface.bin'))
const surf = new TrackSurface(meta, new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2)); const smp = newSample()
await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const tiles = JSON.parse(fs.readFileSync(path.join(sceneDir, 'tiles.json'), 'utf8')).tiles
const mul = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]
const N = meta.N, cov = new Float32Array(N), who = Array.from({ length: N }, () => new Map())
for (const t of tiles) { const doc = await io.read(path.join(sceneDir, t.file))
  for (const node of doc.getRoot().listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; const M = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) { const mat = prim.getMaterial(), name = (mat?.getName() ?? '') + ':' + ((mat?.getExtras() ?? {}).w11_class ?? '')
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices(); if (!pos) continue
      const n = idx ? idx.getCount() : pos.getCount(), e = [0, 0, 0]
      for (let k = 0; k + 2 < n; k += 3) { const V = [0, 1, 2].map(j => { pos.getElement(idx ? idx.getScalar(k + j) : k + j, e); return mul(M, e) })
        const cx = (V[0][0] + V[1][0] + V[2][0]) / 3, cz = (V[0][2] + V[1][2] + V[2][2]) / 3
        surf.sample(cx, cz, -1, smp); if (Math.abs(smp.d) > 6) continue
        const y = (V[0][1] + V[1][1] + V[2][1]) / 3 - smp.h; if (y < 3.5 || y > 30) continue
        const ax = V[1][0]-V[0][0], ay=V[1][1]-V[0][1], az=V[1][2]-V[0][2], bx=V[2][0]-V[0][0], by=V[2][1]-V[0][1], bz=V[2][2]-V[0][2]
        const nx = ay*bz-az*by, ny = az*bx-ax*bz, nz = ax*by-ay*bx, area = Math.hypot(nx,ny,nz)/2; if (Math.abs(ny)/(2*area+1e-9) < 0.7) continue
        cov[smp.i] += area; who[smp.i].set(name, (who[smp.i].get(name) || 0) + area) } } } }
const segs = []; let cur = null
for (let i = 0; i < N; i++) { const c = cov[i] > 1.5
  if (c) { if (!cur) { cur = { a: i, b: i, m: new Map() }; segs.push(cur) } cur.b = i; for (const [k, v] of who[i]) cur.m.set(k, (cur.m.get(k) || 0) + v) }
  else if (cur && i - cur.b > 8) cur = null }
const res = segs.filter(s => s.b - s.a >= 4).map(s => ({ s0: Math.round(s.a * meta.ds), s1: Math.round(s.b * meta.ds), mats: [...s.m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => k + ' ' + Math.round(v)) }))
for (const r of res) console.log(r.s0, r.s1, r.mats.join(' | '))
if (out) fs.writeFileSync(out, JSON.stringify(res))
