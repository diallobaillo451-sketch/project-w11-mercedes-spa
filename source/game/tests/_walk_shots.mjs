// une session, N captures en chase cam à des positions s successives : SPS=2700,2850,… ; D=décalage ; CAM=chase|…
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5202/', out = process.argv[2]
fs.mkdirSync(out, { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage()
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'spa') + (process.env.QS || '')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 300000 })
await p.evaluate(() => { const F = window.__w11.game.field; if (F?.ctrl) { F.ctrl.skipFormation(); F.ctrl.go() } })
for (const sp of (process.env.SPS || '').split(',')) {
  await p.evaluate(([cam, SP, D]) => { const w = window.__w11; const g = w.game; g.autopilot = false; const F = g.field; if (F?.ctrl) F.ctrl.placePlayerRequest = false; g.car.placeAt(+SP, +D, 0); g.snapshot?.(); F?.syncPlayer?.(g.car); g.paused = true; w.setCam(cam) }, [process.env.CAM || 'chase', sp, process.env.D || '0'])
  await p.waitForTimeout(+(process.env.W || 3500)); await p.screenshot({ path: `${out}/s${sp}.png`, timeout: 240000 }); console.log('ok', sp)
}
await b.close()
