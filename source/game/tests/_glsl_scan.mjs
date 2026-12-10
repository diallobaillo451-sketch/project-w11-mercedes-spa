// Balayage des erreurs console (shaders GLSL, textures, exceptions) circuit par circuit. usage : BASE=… node tests/_glsl_scan.mjs spa monza …
import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5202/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const c of process.argv.slice(2)) {
  const p = await (await b.newContext({ viewport: { width: 1024, height: 474 } })).newPage()
  const errs = [], cerr = [], fails = []
  p.on('pageerror', e => errs.push(String(e).slice(0, 300)))
  p.on('console', m => { const t = m.text(); if (m.type() === 'error' || /Shader Error|WebGLProgram|ERROR: 0:/.test(t)) cerr.push(t.slice(0, 300)) })
  p.on('response', r => { if (r.status() >= 400) fails.push(r.status() + ' ' + r.url().replace(base, '')) })
  const t0 = Date.now()
  try {
    await p.goto(base + '?q=medium&circuit=' + c + (process.env.QS || '')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
    await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
    await p.evaluate(() => window.__w11.startQuick())
    await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 240000 })
    await p.waitForTimeout(+(process.env.W || 8000))
  } catch (e) { errs.push('harness: ' + String(e).slice(0, 200)) }
  const glsl = cerr.filter(t => /Shader|WebGLProgram|ERROR: 0:|GLSL/i.test(t))
  console.log(JSON.stringify({ c, s: Math.round((Date.now() - t0) / 1000), glsl: glsl.length, cerr: cerr.length, errs: errs.length, fails: [...new Set(fails)].slice(0, 6), sample: [...new Set(cerr.map(t => t.slice(0, 160)))].slice(0, +(process.env.NS || 3)), perr: errs.slice(0, 2) }))
  await p.close()
}
await b.close()
