import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5200/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 640, height: 300 } })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e)))
await p.goto(base + '?q=low&circuit=spa'); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
await p.evaluate(() => { const w = window.__w11, g = w.game; w.skipFormation?.(); g.autopilot = true; g.paused = false; w.rec.reset(g.field)
  for (let i = 0; i < 60 * 30; i++) { g.advance(1 / 60); w.ren.syncCar(g, 0); w.rec.record(g.field, w.ren.car, 1 / 60, g.car.wheels[0].steer) } })
await p.evaluate(() => { window.__w11.endSession() }); await p.waitForTimeout(1500)
await p.evaluate(() => [...document.querySelectorAll('#results button')].find(x => /Replay/.test(x.textContent)).click())
await p.evaluate(() => { window.__w11.rp.t = window.__w11.rec.t0 + 20 })
const a = []
for (let i = 0; i < 4; i++) { await p.waitForTimeout(700); a.push(await p.evaluate(() => { const r = window.__w11.ren.rig; return [r.spins[0].rotation.x.toFixed(2), window.__w11.rp.t.toFixed(1)].join('@') })) }
console.log('roue', a.join(' '))
await b.close()
