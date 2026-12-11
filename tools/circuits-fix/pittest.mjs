// circuits-fix : stands d'un circuit — case du joueur (essais), voitures IA à leur case (course), vue large de la voie
import { chromium } from '/workspace/f1-game/repo/source/game/node_modules/@playwright/test/index.mjs'
import fs from 'node:fs'
const [base, circ, out] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
const errs = []; p.on('pageerror', e => errs.push('PE ' + String(e.stack || e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error') errs.push('CE ' + m.text().slice(0, 200)) })
const T0 = Date.now(), T = () => ((Date.now() - T0) / 1000).toFixed(0)
await p.goto(base + `?q=medium&circuit=${circ}`); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 400000 })
await p.click('#bootGo'); await p.waitForTimeout(800)
await p.evaluate(() => { window.__w11.startWeekend(true); window.__w11.startSession('practice', true) })
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 300000 })
await p.waitForTimeout(12000)
const st = await p.evaluate(() => { const g = window.__w11.game, c = g.car, P = g.pit; const q = P ? P.probe(c.pos[0], c.pos[2]) : null
  return { pit: !!P, n: P?.n, pos: c.pos.map(v => +v.toFixed(1)), lane: q?.lane, lat: q && +q.lat.toFixed(2), p: q && +q.p.toFixed(1), box: g.field.boxOf(g.field.player.team), inPit: g.inPit, boxes: P ? Object.fromEntries(P.boxAt) : null } })
console.log(T(), 'joueur', JSON.stringify(st))
await p.evaluate(() => window.__w11.setCam('chase')); await p.waitForTimeout(2500)
await p.screenshot({ path: `${out}/${circ}_1_case_joueur.png` }); console.log(T(), 'capture 1')
// vue large au-dessus de la voie, au milieu des cases
const look = (k) => p.evaluate((k) => { const w = window.__w11, g = w.game, P = g.pit, V = w.ren.cams.cam.position.constructor
  const b = g.field.boxOf(g.field.player.team); let i = 0; while (i < P.n - 2 && P.cum[i + 1] < b) i++
  const x = P.x[i], z = P.z[i], tx = P.x[i + 3] - P.x[i], tz = P.z[i + 3] - P.z[i], tl = Math.hypot(tx, tz); const ux = tx / tl, uz = tz / tl
  const c0 = g.track.centre(P.s[i]); let nx = x - c0.x, nz = z - c0.z; const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl
  const y = g.track.centre(P.s[i]).y
  if (k === 'wide') w.ren.cams.dbgPose = { p: new V(x - nx * 16 - ux * 45, y + 14, z - nz * 16 - uz * 45), l: new V(x + nx * 4 + ux * 10, y, z + nz * 4 + uz * 10), fov: 55 }
  else w.ren.cams.dbgPose = { p: new V(x - nx * 6 - ux * 14, y + 3, z - nz * 6 - uz * 14), l: new V(x + nx * 4, y + 0.5, z + nz * 4), fov: 55 } }, k)
await look('wide'); await p.waitForTimeout(3000); await p.screenshot({ path: `${out}/${circ}_2_voie_large.png` }); console.log(T(), 'capture 2')
// IA : une voiture rentre aux stands (essais) → arrêt à sa case puis entrée au garage
const ai = await p.evaluate(() => { const g = window.__w11.game, F = g.field; const r = F.cars.find(q => !q.player && q.mode === 'garage') ; if (!r) return null; F.leaveGarage(r); return r.id })
console.log(T(), 'IA sort', ai)
await p.evaluate(() => { const w = window.__w11; w.fixedDt = 0.5 }); await p.waitForTimeout(2000); await p.evaluate(() => { window.__w11.fixedDt = undefined })
await look('close'); await p.waitForTimeout(2500); await p.screenshot({ path: `${out}/${circ}_3_ia_sortie.png` }); console.log(T(), 'capture 3')
console.log('errs', errs.length, JSON.stringify(errs.slice(0, 5), null, 1)); await b.close()
