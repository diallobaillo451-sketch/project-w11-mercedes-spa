import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', out = process.argv[2]
fs.mkdirSync(out.replace(/[^/]+$/, ''), { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage()
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'spa') + (process.env.QS || '') + ''); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
await p.evaluate(([cam, S]) => { const w = window.__w11; w.skipFormation?.(); const g = w.game; g.autopilot = true; g.paused = false; for (let i = 0; i < 60 * 20; i++) { const F = g.field, C = F.ctrl; if (C.placePlayerRequest) { C.placePlayerRequest = false; const gp = F.gridPos(F.player.slot); g.car.placeAt(gp.s, gp.d, 0); g.snapshot(); F.syncPlayer(g.car); C.jumpRef = { s: g.car.s, ok: C.phase === 'lights' } } g.advance(1 / 60) }; if (S) { for (let i = 0; i < 60 * +S; i++) { const F = g.field, C = F.ctrl; if (C.placePlayerRequest) { C.placePlayerRequest = false; const gp = F.gridPos(F.player.slot); g.car.placeAt(gp.s, gp.d, 0); g.snapshot(); F.syncPlayer(g.car); C.jumpRef = { s: g.car.s, ok: C.phase === 'lights' } } g.advance(1 / 60) } } w.setCam(cam) }, [process.env.CAM || 'tcam', process.env.S || ''])
await p.waitForTimeout(5000)
await p.screenshot({ path: out, timeout: 200000 }); console.log('ok', out)
await b.close()
