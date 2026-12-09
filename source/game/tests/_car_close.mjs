// Vue rapprochée de la voiture (reflets de carrosserie), contexte iPhone (UA Safari → chemin mobile, sans sonde dynamique).
// usage : CIRCUIT=spa SP=120 QS='&tprobe=0' BASE=… node tests/_car_close.mjs <png>
import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5202/', out = process.argv[2]
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 }, userAgent: UA, deviceScaleFactor: 1, hasTouch: true, isMobile: true })).newPage()
const cerr = []; p.on('console', m => { if (m.type() === 'error') cerr.push(m.text().slice(0, 160)) })
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'spa') + (process.env.QS || '')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 240000 })
await p.evaluate(([s, side, back, up]) => { const w = window.__w11, g = w.game, F = g.field; w.skipFormation?.(); if (F?.ctrl) F.ctrl.placePlayerRequest = false; g.autopilot = false; g.car.placeAt(+s, 0, 0); g.snapshot?.(); F?.syncPlayer?.(g.car); g.paused = true; w.setCam('chase')
  const C = g.track.centre(+s), rx = -C.tz, rz = C.tx, cp = g.car.pos
  const c = w.ren.cams, o = c.update.bind(c); c.update = (...a) => { o(...a); c.cam.position.set(cp[0] + rx * +side - C.tx * +back, cp[1] + +up, cp[2] + rz * +side - C.tz * +back); c.cam.up.set(0, 1, 0); c.cam.lookAt(cp[0] + C.tx * 0.6, cp[1] + 0.1, cp[2] + C.tz * 0.6); if (c.cam.fov !== 42) { c.cam.fov = 42; c.cam.updateProjectionMatrix() } } },
  [process.env.SP || '120', process.env.SIDE || '3.2', process.env.BACK || '-3.0', process.env.UP || '0.9'])
await p.waitForTimeout(+(process.env.W || 12000))
console.log('info', JSON.stringify(await p.evaluate(() => { const r = window.__w11.ren; return { tprobes: !!r.tprobes, bytes: r.tprobes?.bytes() ?? 0, envLum: r.tprobes?.envLum ?? null, st: r.tprobes?.state, uPW: r.tprobes?.u.uPW.value, err: r.tprobes?.err, adaptEV: r.adaptEV, exp: r.r.toneMappingExposure, calls: r.r.info.render.calls, probeSize: r.probeSize } })))
await p.addStyleTag({ content: '*{visibility:hidden!important} canvas{visibility:visible!important}' }); await p.waitForTimeout(300)
await p.screenshot({ path: out })
console.log('cerr', cerr.length, JSON.stringify([...new Set(cerr)].slice(0, 3)))
await b.close()
