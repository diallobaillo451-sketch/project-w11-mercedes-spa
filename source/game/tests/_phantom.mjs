// murs invisibles : segments de barrière actifs SANS géométrie visible (mur/pneus/…) à proximité dans la scène chargée → liste (s, d)
// usage : CIRCUIT=barcelona BASE=http://127.0.0.1:5202/ node tests/_phantom.mjs out.json
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5202/', out = process.argv[2] || '/tmp/phantom.json'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e)))
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'barcelona') + (process.env.QS || '')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 300000 })
await p.waitForTimeout(+(process.env.W || 20000))
const res = await p.evaluate(({ MAXD, LOW }) => {
  const w = window.__w11, g = w.game, T = g.track ?? g.surface, B = T.barriers, scene = w.ren.scene
  scene.updateMatrixWorld(true)
  // triangles de la scène → grille 4 m (XZ), avec plage de hauteur
  const C = 4, cells = new Map(), key = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C)
  let nTri = 0, nMesh = 0, noPos = 0
  const addRec = (rec) => { const [x0, x1, z0, z1] = rec; for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gz = Math.floor(z0 / C); gz <= Math.floor(z1 / C); gz++) { const k = gx * 100003 + gz; let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(rec) } }
  scene.traverse(o => { if (o.isInstancedMesh && o.geometry && o.count) { const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); const bb = g.boundingBox, M = [], e = o.matrixWorld.elements
      for (let q = 0; q < o.count; q++) { o.getMatrixAt(q, window.__tmpM ??= o.matrixWorld.clone()); const m = window.__tmpM.clone().premultiply(o.matrixWorld).elements; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9
        for (const cx of [bb.min.x, bb.max.x]) for (const cy of [bb.min.y, bb.max.y]) for (const cz of [bb.min.z, bb.max.z]) { const x = m[0] * cx + m[4] * cy + m[8] * cz + m[12], y = m[1] * cx + m[5] * cy + m[9] * cz + m[13], z = m[2] * cx + m[6] * cy + m[10] * cz + m[14]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
        if (x1 - x0 < 60 && z1 - z0 < 60) { addRec([x0, x1, z0, z1, y0, y1, 'inst:' + o.name]); nTri++ } } return }
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.geometry) return
    const pos = o.geometry.attributes.position; if (!pos || !pos.array || !pos.array.length) { noPos++; return }
    const n = o.name || ''; if (/car|wheel|driver|helmet/i.test(n)) return
    nMesh++; const idx = o.geometry.index, m = o.matrixWorld.elements, P = pos, cnt = idx ? idx.count : P.count, v = [0, 0, 0]
    const wp = i => { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]] }
    for (let t = 0; t < cnt; t += 3) { const a = wp(idx ? idx.getX(t) : t), bb = wp(idx ? idx.getX(t + 1) : t + 1), c = wp(idx ? idx.getX(t + 2) : t + 2)
      const x0 = Math.min(a[0], bb[0], c[0]), x1 = Math.max(a[0], bb[0], c[0]), z0 = Math.min(a[2], bb[2], c[2]), z1 = Math.max(a[2], bb[2], c[2]), y0 = Math.min(a[1], bb[1], c[1]), y1 = Math.max(a[1], bb[1], c[1])
      if (x1 - x0 > 60 || z1 - z0 > 60) continue
      const rec = [x0, x1, z0, z1, y0, y1, o.name || o.parent?.name || '?']; nTri++
      for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gz = Math.floor(z0 / C); gz <= Math.floor(z1 / C); gz++) { const k = gx * 100003 + gz; let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(rec) } } })
  const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }, sm2 = { ...smp }, ph = [], tot = { n: 0 }
  for (let k = 0; k < B.n; k++) { const x1 = B.S[k * 4], z1 = B.S[k * 4 + 1], x2 = B.S[k * 4 + 2], z2 = B.S[k * 4 + 3]; if (x1 > 1e6) continue
    T.sample(x1, z1, -1, smp); if (Math.abs(smp.d) > MAXD) continue; T.sample(x2, z2, smp.i, sm2); const h = smp.h
    // segment échantillonné tous les 1 m : géométrie dont la boîte (marge 1,2 m) coupe le point et la plage de hauteur [h+0.15, h+2.5]
    const L = Math.hypot(x2 - x1, z2 - z1), ns = Math.max(1, Math.ceil(L)); let found = 0
    for (let q = 0; q <= ns; q++) { const x = x1 + (x2 - x1) * q / ns, z = z1 + (z2 - z1) * q / ns, l = cells.get(key(x, z)); if (!l) continue
      for (const r of l) if (x > r[0] - 1.2 && x < r[1] + 1.2 && z > r[2] - 1.2 && z < r[3] + 1.2 && r[5] > h + 0.15 && r[4] < h + 2.5) { found++; break } }
    tot.n++; if (found < (ns + 1) * 0.25) ph.push([smp.s, smp.d, sm2.s, sm2.d, B.K[k], +(found / (ns + 1)).toFixed(2), +L.toFixed(1), k]) }
  // obstacles SUR la piste : géométrie surélevée (0,25–3 m au-dessus du sol) dont l'emprise tombe dans la bande roulable (|d| < bord)
  const obs = [], N = T.N, ds = T.ds
  for (let i = 0; i < N; i += 1) { const s = i * ds, cx = T.cx[i], cz = T.cz[i], tx = T.tx[i], tz = T.tz[i], tn = Math.hypot(tx, tz) || 1, h0 = T.cy[i]
    for (let d = -T.wl[i] + 0.3; d <= T.wr[i] - 0.3; d += 1) { const x = cx - tz / tn * d, z = cz + tx / tn * d, l = cells.get(key(x, z)); if (!l) continue
      T.sample(x, z, i, smp); const h = smp.h; let hit = ''
      for (const r of l) if (x > r[0] && x < r[1] && z > r[2] && z < r[3] && (LOW ? (r[5] > h + 0.1 && r[4] < h + 3 && r[5] - r[4] < 6) : (r[4] > h + 0.25 && r[4] < h + 3 && r[5] - r[4] < 6))) { hit = r[6] + " w" + (r[1] - r[0]).toFixed(1) + "x" + (r[3] - r[2]).toFixed(1) + " y" + (r[4] - h).toFixed(2) + ".." + (r[5] - h).toFixed(2) + " @" + ((r[0] + r[1]) / 2).toFixed(0) + "," + ((r[2] + r[3]) / 2).toFixed(0); break }
      if (hit) obs.push([+s.toFixed(1), d, hit]) } }
  return { nTri, nMesh, noPos, tot: tot.n, ph, obs }
}, { MAXD: +(process.env.MAXD || 40), LOW: !!process.env.LOW })
console.log('tri', res.nTri, 'mesh', res.nMesh, 'sansPos', res.noPos, 'segments testés', res.tot, 'fantômes', res.ph.length)
fs.writeFileSync(out, JSON.stringify(res.ph)); fs.writeFileSync(out.replace('.json', '_obs.json'), JSON.stringify(res.obs)); console.log('obstacles surélevés sur la bande roulable :', res.obs.length)
await b.close()
