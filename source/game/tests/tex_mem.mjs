// Mémoire GPU estimée (textures/géométrie) et format des textures de piste, par circuit, une fois le départ prêt + 20 s de streaming.
//   BASE=http://127.0.0.1:5200/ node tests/tex_mem.mjs marina,yas,...
import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5200/', list = (process.argv[2] || 'marina').split(',')
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const c of list) {
  const p = await (await b.newContext({ viewport: { width: 640, height: 300 } })).newPage(); const errs = []
  p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (/KTX2|repli/.test(m.text())) errs.push(m.text().slice(0, 120)) })
  await p.goto(base + `?q=medium&circuit=${c}${process.env.QS ? "&" + process.env.QS : ""}`); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
  await p.click('#bootGo'); await p.evaluate(() => window.__w11.startSession('demo')); await p.waitForTimeout(20000)
  const r = await p.evaluate(() => { const d = window.__w11diag, e = window.__w11.ren.gpuEstimate?.(); let ktx = 0, raw = 0
    window.__w11.ren.scene.traverse(o => { const m = o.material; if (!m) return; for (const mt of Array.isArray(m) ? m : [m]) { const t = mt.map; if (!t) continue; if (t.isCompressedTexture) ktx++; else raw++ } })
    return { ktx: d.ktx, tex: Math.round((e?.tex ?? d.texBytes) / 2 ** 20), geo: Math.round((e?.geo ?? 0) / 2 ** 20), mapsKtx: ktx, mapsRaw: raw } })
  console.log(c, JSON.stringify(r), errs.slice(0, 3).join(' | ')); await p.close()
}
await b.close()
