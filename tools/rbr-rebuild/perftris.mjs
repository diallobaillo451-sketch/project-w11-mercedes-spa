// circuits-fix : performance par circuit (profil iPhone 13, préréglage par défaut), grille + 3 points du tour
import { chromium } from '/workspace/f1-game/repo/source/game/node_modules/@playwright/test/index.mjs'
const [url, circ = 'spa', tag = ''] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1' })
const p = await ctx.newPage(); const errs = []
p.on('pageerror', e => errs.push(String(e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)) })
await p.goto(url + '?circuit=' + circ + (process.env.QS || '')); await p.waitForFunction(() => window.__w11 && !document.getElementById('bootGo')?.hidden, null, { timeout: 400000 })
await p.evaluate(() => { localStorage.removeItem('w11.weekend.v1'); document.getElementById('bootGo').click() }); await p.waitForTimeout(1500)
await p.evaluate(() => { const w = window.__w11; w.settings.weatherMode = 'fixed'; w.settings.weather = 'dry'; w.settings.profile.laps = 3; w.startQuick() })
await p.waitForFunction(() => window.__w11.fview?.ready, null, { timeout: 300000 })
await p.evaluate(() => { const C = window.__w11.game.field.ctrl; C.skipFormation?.() }); await p.waitForTimeout(12000)
const meas = (n) => p.evaluate((n) => new Promise(res => { const w = window.__w11, info = w.ren.r.info; const dts = [], calls = [], tris = []; let last = performance.now(), k = 0
  const step = () => { const t = performance.now(); dts.push(t - last); last = t; calls.push(info.render.calls); tris.push(info.render.triangles)
    if (++k < n) requestAnimationFrame(step); else { const s = a => a.slice(3).sort((x, y) => x - y), med = a => s(a)[s(a).length >> 1]
      const by = {}; w.ren.scene.traverseVisible(o => { if (!(o.isMesh || o.isPoints || o.isLine)) return; let top = o; while (top.parent && top.parent !== w.ren.scene) top = top.parent; const kk = top.name || top.type; const g = o.geometry; const nt = g ? (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3 * (o.isInstancedMesh ? o.count : 1) : 0; by[kk] = (by[kk] ?? 0) + Math.round(nt) })
      res({ dt: +med(dts).toFixed(0), calls: med(calls), tris: med(tris), top: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6), cv: w.ren.canvas.width + 'x' + w.ren.canvas.height, q: w.ren.q?.name }) } }
  requestAnimationFrame(step) }), n)
const out = { grid: await meas(14) }
for (const f of [0.25]) {
  await p.evaluate(f => { const w = window.__w11, g = w.game, tr = g.track, c = tr.centre(tr.length * f); g.car.placeAtXZ(c.x, c.z, c.tx, c.tz, 0); g.snapshot?.() }, f)
  await p.waitForTimeout(9000); out['s' + f] = await meas(10)
}
const v = Object.values(out), avg = k => Math.round(v.reduce((a, x) => a + x[k], 0) / v.length)
console.log(tag, circ, JSON.stringify({ avgDt: avg('dt'), avgCalls: avg('calls'), avgTris: avg('tris'), maxCalls: Math.max(...v.map(x => x.calls)), ...out }), 'errs', errs.length, JSON.stringify(errs.slice(0, 3)))
await b.close()
