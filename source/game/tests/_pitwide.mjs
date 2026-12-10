// Vues larges des bâtiments des stands (avant/après). usage : CIRCUIT=monza [POSE=json] BASE=… node tests/_pitwide.mjs <prefixe>
// Calcule la pose depuis g.pit (voie des stands) si POSE n'est pas fourni ; sinon ligne de départ, deux côtés. Fonctionne aussi
// sur les anciennes versions (pas de dbgPose : on surcharge cams.update).
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', out = process.argv[2]
fs.mkdirSync(out.replace(/[^/]+$/, ''), { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 1280, height: 592 } })).newPage()
const errs = [], cerr = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' || /Shader Error|WebGLProgram/.test(m.text())) cerr.push(m.text().slice(0, 400)) })
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'spa') + (process.env.QS || '')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
const T0 = Date.now(); await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
const tLoad = Date.now() - T0
if (process.env.EXTRA) await p.evaluate(() => { window.__EXTRA = 1 })
if (process.env.HGT) await p.evaluate(v => { window.__H = v }, process.env.HGT)
if (process.env.SIDE) await p.evaluate(v => { window.__SIDE = v }, process.env.SIDE)
if (process.env.LOOKAT) { const [x, y, z] = process.env.LOOKAT.split(',').map(Number); process.env.POSE = JSON.stringify(await p.evaluate(([x, y, z]) => { const T = window.__w11.game.track; let bs = 0, bd = 1e18
  for (let s = 0; s < T.length; s += 5) { const C = T.centre(s), d = (C.x - x) ** 2 + (C.z - z) ** 2; if (d < bd) { bd = d; bs = s } }
  const C = T.centre(bs), out = []; for (const sg of [1, -1]) { const dx = C.x - x, dz = C.z - z, L = Math.hypot(dx, dz) || 1
    out.push({ k: 'tt' + (sg > 0 ? 'a' : 'b'), s: bs, p: [x + dx / L * 22 + C.tx * 14 * sg, y + 3, z + dz / L * 22 + C.tz * 14 * sg], l: [x, y + 1, z], fov: 55 }) } return out }, [x, y, z])) }
let poses = process.env.LAP ? await p.evaluate(L => L.split(',').map(Number).map(s => { const T = window.__w11.game.track, A = T.centre(s - 45), B = T.centre(s + 70), nx = -A.tz, nz = A.tx
  const sd = +(window.__SIDE || 0); if (sd) { const C = T.centre(s), mx = -C.tz, mz = C.tx; return { k: 'tour' + s, s, p: [C.x + mx * sd * 0.3 - C.tx * 6, C.y + 2.5, C.z + mz * sd * 0.3 - C.tz * 6], l: [C.x + mx * sd + C.tx * 4, C.y + 5, C.z + mz * sd + C.tz * 4], fov: 60 } }
  return { k: 'tour' + s, s, p: [A.x + nx * 2, A.y + (+window.__H || 6), A.z + nz * 2], l: [B.x, B.y + (window.__H ? 0.6 : 2), B.z], fov: 70 } }), process.env.LAP) : process.env.POSE ? JSON.parse(process.env.POSE) : await p.evaluate(() => {
  const g = window.__w11.game, T = g.track, out = []
  if (g.pit && g.pit.n > 4) { const P = g.pit, m = Math.floor(P.n / 2), px = P.x[m], pz = P.z[m], C = T.centre(P.s[m])
    let nx = px - C.x, nz = pz - C.z; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; const tx = C.tx, tz = C.tz
    out.push({ k: 'large', s: P.s[m], p: [C.x - nx * 12 - tx * 70, C.y + 16, C.z - nz * 12 - tz * 70], l: [px + nx * 14 + tx * 25, C.y + 3, pz + nz * 14 + tz * 25], fov: 62 })
    out.push({ k: 'face', s: P.s[m], p: [C.x - nx * 6, C.y + 7, C.z - nz * 6], l: [px + nx * 18, C.y + 4, pz + nz * 18], fov: 75 })
    if (window.__EXTRA) { out.push({ k: 'tribune', s: P.s[m], p: [C.x + nx * 4 + tx * 30, C.y + 3, C.z + nz * 4 + tz * 30], l: [C.x - nx * 30 + tx * 70, C.y + 8, C.z - nz * 30 + tz * 70], fov: 62 })
      out.push({ k: 'mur', s: P.s[m], p: [C.x + nx * 3 - tx * 10, C.y + 1.6, C.z + nz * 3 - tz * 10], l: [px + nx * 2 + tx * 40, C.y + 1.5, pz + nz * 2 + tz * 40], fov: 60 }) }
  } else { const s = T.length - 80, C = T.centre(s)
    for (const sd of [1, -1]) { const nx = -C.tz * sd, nz = C.tx * sd
      out.push({ k: sd > 0 ? 'gauche' : 'droite', s, p: [C.x - C.tx * 60, C.y + 14, C.z - C.tz * 60], l: [C.x + nx * 35 + C.tx * 30, C.y + 3, C.z + nz * 35 + C.tz * 30], fov: 70 }) } }
  return out })
console.log('pose', JSON.stringify(poses))
await p.evaluate((s) => { const w = window.__w11, g = w.game, F = g.field; w.skipFormation?.(); if (F?.ctrl) F.ctrl.placePlayerRequest = false; g.autopilot = false; g.car.placeAt(s, 0, 0); g.snapshot?.(); F?.syncPlayer?.(g.car); g.paused = true; w.setCam('chase')
  const c = w.ren.cams, o = c.update.bind(c); c.update = (...a) => { o(...a); if (window.__pp) { const q = window.__pp; c.cam.position.set(...q.p); c.cam.up.set(0, 1, 0); c.cam.lookAt(...q.l); if (c.cam.fov !== q.fov) { c.cam.fov = q.fov; c.cam.updateProjectionMatrix() } } } }, poses[0].s)
if (process.env.LAP) await p.evaluate(() => { window.__LAP = 1 })
if (process.env.NOHUD) await p.addStyleTag({ content: '*{visibility:hidden!important} canvas{visibility:visible!important}' })
for (const q of poses) { await p.evaluate((q) => { window.__pp = q; if (window.__LAP) { const g = window.__w11.game; g.car.placeAt(q.s, 0, 0); g.snapshot?.(); g.field?.syncPlayer?.(g.car) } }, q); await p.waitForTimeout(+(process.env.W || 12000)); await p.screenshot({ path: `${out}_${q.k}.png`, timeout: 200000 }); console.log('ok', `${out}_${q.k}.png`) }
console.log('stat', JSON.stringify(await p.evaluate(() => { const w = window.__w11, r = w.ren; r.memLog?.('mesure'); return { trees3d: r.trees3d, treesRemoved: r.treesRemoved, lm: r.lmStat, lmMo: +(r.lmBytes / 1048576).toFixed(1), lmPicMo: +(r.lmPeak / 1048576).toFixed(1), lmPicIphoneMo: +(r.lmPeakRef / 1048576).toFixed(1), lmRes: [...r.lmTiles].filter(([, e]) => e.tex).map(([k]) => k), gpu: w.diag?.gpu, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, tex: r.r.info.memory.textures, geo: r.r.info.memory.geometries } })), 'chargement_ms', tLoad)
console.log('errs', errs.length, errs.slice(0, 2).join(' | '))
console.log('cerr', cerr.length, JSON.stringify(cerr.slice(0, 4)))
await b.close()
