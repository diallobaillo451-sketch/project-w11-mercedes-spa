// Retire des tuiles glTF NON compressées (Yas…) les triangles posés SUR la chaussée : centre sur l'asphalte (|d| < bord - MARGE),
// partie basse sous 1,5 m (la voiture les percuterait) et matériau hors marquages au sol. Réécrit les indices dans le .bin (en place,
// compte réduit) ; positions et textures inchangées. Affiche ce qui est retiré.
//   node tools/strip_track_intrusions.mjs <dossier scène> <dossier piste> <tuiles t01,t09> <regex matériaux> [MARGE=0.3] [--dry]
// Options (env) : MINH (défaut 0.25 m ; -9 = aussi les plaques à plat, ex. masses noires d'un ancien tracé), SMIN/SMAX (tranche d'abscisse s)
import fs from 'node:fs'; import path from 'node:path'
import { TrackSurface, newSample } from '../src/track/surface.ts'
const [sceneDir, trackDir, tileList, matRe, MARGIN = '0.3', dry] = process.argv.slice(2)
const MAXLOW = Number(process.env.MAXLOW ?? 1.5)   // partie basse sous MAXLOW (9 = portique entier, poutre comprise)
const MINH = Number(process.env.MINH ?? 0.25), SMIN = Number(process.env.SMIN ?? -1e9), SMAX = Number(process.env.SMAX ?? 1e9)
const RE = new RegExp(matRe), SAFE = /^(road|kerb|paint|line|groove|overlay|carpet|grass|gravel)$/
const meta = JSON.parse(fs.readFileSync(path.join(trackDir, 'surface.json'), 'utf8')); const raw = fs.readFileSync(path.join(trackDir, 'surface.bin'))
const surf = new TrackSurface(meta, new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2)); const smp = newSample()
for (const t of tileList.split(',')) {
  const gp = path.join(sceneDir, t + '.gltf'), g = JSON.parse(fs.readFileSync(gp, 'utf8'))
  const bp = path.join(sceneDir, g.buffers[0].uri), bin = fs.readFileSync(bp)
  const view = (ai) => { const a = g.accessors[ai], bv = g.bufferViews[a.bufferView]; return { a, bv, off: (bv.byteOffset ?? 0) + (a.byteOffset ?? 0) } }
  let removed = 0
  for (const node of g.nodes) {
    if (node.mesh === undefined) continue
    if (node.matrix || node.rotation || node.scale || node.children) throw new Error('transformation non gérée : ' + node.name)
    const T = node.translation ?? [0, 0, 0]
    for (const prim of g.meshes[node.mesh].primitives) {
      const mat = g.materials[prim.material], cls = mat.extras?.w11_class ?? ''
      if (!RE.test(mat.name) || SAFE.test(cls) || prim.mode !== undefined && prim.mode !== 4 || prim.indices === undefined) continue
      const P = view(prim.attributes.POSITION); if (P.a.componentType !== 5126 || P.bv.byteStride) throw new Error('POSITION non float/stride')
      const pos = new Float32Array(bin.buffer, bin.byteOffset + P.off, P.a.count * 3)
      const I = view(prim.indices), U32 = I.a.componentType === 5125, Arr = U32 ? Uint32Array : Uint16Array
      const idx = new Arr(bin.buffer, bin.byteOffset + I.off, I.a.count)
      const keep = []; let rm = 0
      for (let k = 0; k + 2 < idx.length; k += 3) {
        const v = [idx[k], idx[k + 1], idx[k + 2]]
        const xs = v.map(i => pos[i * 3] + T[0]), ys = v.map(i => pos[i * 3 + 1] + T[1]), zs = v.map(i => pos[i * 3 + 2] + T[2])
        const cx = (xs[0] + xs[1] + xs[2]) / 3, cz = (zs[0] + zs[1] + zs[2]) / 3
        surf.sample(cx, cz, -1, smp); const edge = smp.d < 0 ? surf.wl[smp.i] : surf.wr[smp.i]
        const on = Math.abs(smp.d) < edge - +MARGIN && Math.min(...ys) - smp.h < MAXLOW && Math.max(...ys) - smp.h > MINH && smp.s >= SMIN && smp.s <= SMAX
        if (on) rm++; else keep.push(v[0], v[1], v[2])
      }
      if (!rm) continue
      removed += rm
      console.log(t, mat.name, cls, 'retirés', rm, '/', idx.length / 3)
      if (!dry) { idx.set(keep); I.a.count = keep.length; delete I.a.min; delete I.a.max }
    }
  }
  if (!dry && removed) { fs.writeFileSync(bp, bin); fs.writeFileSync(gp, JSON.stringify(g)) }
}
