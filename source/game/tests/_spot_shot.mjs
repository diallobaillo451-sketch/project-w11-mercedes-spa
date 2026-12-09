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
await p.evaluate(([cam, SP, D]) => { const w = window.__w11; w.skipFormation?.(); const g = w.game; g.autopilot = false; const F = g.field; if (F?.ctrl) F.ctrl.placePlayerRequest = false; g.car.placeAt(+SP < 0 && F ? F.L + +SP : +SP, +D, 0); g.snapshot?.(); F?.syncPlayer?.(g.car); g.paused = true; w.setCam(cam) }, [process.env.CAM || 'chase', process.env.SP || '500', process.env.D || '0'])
await p.waitForTimeout(+(process.env.W || 9000))
console.log('stats', JSON.stringify(await p.evaluate(() => { const r = window.__w11.ren; const i = r?.renderer?.info?.render ?? r?.r?.info?.render; const sp = {}; r?.scene?.traverse(o => { if (o.isInstancedMesh) sp[o.name] = (sp[o.name] || 0) + o.count }); return { sp, trees3d: r?.trees3d, tris: i?.triangles, calls: i?.calls } })))
await p.screenshot({ path: out, timeout: 200000 }); console.log('ok', out)
await b.close()
