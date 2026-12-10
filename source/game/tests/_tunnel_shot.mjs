// Capture DANS le tunnel de sortie des stands de Yas : voiture posée au fond de la tranchée (point K du tunnel.json), caméra chase / free.
// BASE=… K=22 CAM=chase node tests/_tunnel_shot.mjs <sortie.png>   (ORBIT="lacet,tangage,distance" avec CAM=free)
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5241/', out = process.argv[2]; fs.mkdirSync(out.replace(/[^/]+$/, ''), { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage()
await p.goto(base + '?q=medium&circuit=yas' + (process.env.QS || '')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
const td = await (await fetch(base + 'track_yas/tunnel.json')).json()
const K = +(process.env.K || 22), a = td.pts[K], c = td.pts[K + 2]
console.log('tunnel pt', K, JSON.stringify(a))
await p.evaluate(([a, c, cam, orbit]) => {
  const w = window.__w11, g = w.game; w.skipFormation?.(); g.autopilot = false; const F = g.field; if (F?.ctrl) F.ctrl.placePlayerRequest = false
  const car = g.car, tr = g.track
  // pose sur la piste la plus proche, puis déplacement au fond du tunnel, cap le long du tunnel
  let bi = 0, bd = 1e12; for (let i = 0; i < tr.N; i++) { const d = (tr.cx[i] - a[0]) ** 2 + (tr.cz[i] - a[1]) ** 2; if (d < bd) { bd = d; bi = i } }
  const cen = tr.centre(bi), want = Math.atan2(c[1] - a[1], c[0] - a[0]), tan = Math.atan2(cen.tz, cen.tx)
  car.placeAt(bi, 0, 0, -(want - tan))
  const dy = (a[2] + 0.35) - car.pos[1]; car.pos = [a[0], car.pos[1] + dy, a[1]]; car.vel = [0, 0, 0]
  g.paused = true; g.snapshot?.(); w.setCam(cam)
  if (orbit) { const k = w.ren.cams, [y, pt, d] = orbit.split(',').map(Number); k.orbitYaw = y; k.orbitPitch = pt; k.orbitDist = d }
}, [a, c, process.env.CAM || 'chase', process.env.ORBIT || ''])
await p.waitForTimeout(+(process.env.W || 9000))
console.log('car', JSON.stringify(await p.evaluate(() => { const c = window.__w11.game.car; return { pos: c.pos.map(v => +v.toFixed(2)) } })))
await p.screenshot({ path: out, timeout: 200000 }); console.log('ok', out)
await b.close()
