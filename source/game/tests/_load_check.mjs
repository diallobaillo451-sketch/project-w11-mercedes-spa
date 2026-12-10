// Chargement d'un circuit : 0 erreur, course lancée, capture. usage : BASE=… CIRCUIT=yas node tests/_load_check.mjs <png>
import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5230/', C = process.env.CIRCUIT || 'spa'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 1170, height: 540 } })).newPage()
const errs = [], cerr = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' || /Shader Error|WebGLProgram/.test(m.text())) cerr.push(m.text().slice(0, 200)) })
const t0 = Date.now()
await p.goto(base + '?q=low&circuit=' + C); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 400000 })
await p.click('#bootGo', { timeout: 200000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 400000 })
await p.waitForTimeout(8000)
await p.screenshot({ path: process.argv[2], timeout: 200000 })
console.log(C, 'chargé', ((Date.now() - t0) / 1000) | 0, 's', 'pageerrors', JSON.stringify(errs.slice(0, 3)), 'console', JSON.stringify(cerr.slice(0, 3)), 'cars', await p.evaluate(() => window.__w11.game.field.cars.length))
await b.close()
