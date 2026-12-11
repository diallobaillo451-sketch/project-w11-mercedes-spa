// circuits-fix : capture + journaux (fusion voiture / public), grille et un point du tour
import { chromium } from '/workspace/f1-game/repo/source/game/node_modules/@playwright/test/index.mjs'
const [url, circ = 'sepang', tag = 'x', out = '/workspace/f1-game-shots/cf/perf'] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1' })
const p = await ctx.newPage(); const errs = [], logs = []
p.on('pageerror', e => errs.push(String(e).slice(0, 300))); p.on('console', m => { const t = m.text(); if (m.type() === 'error') errs.push(t.slice(0, 200)); if (/casque|public/.test(t)) logs.push(t.slice(0, 200)) })
await p.goto(url + '?circuit=' + circ + (process.env.QS || '')); await p.waitForFunction(() => window.__w11 && !document.getElementById('bootGo')?.hidden, null, { timeout: 400000 })
await p.evaluate(() => { localStorage.removeItem('w11.weekend.v1'); document.getElementById('bootGo').click() }); await p.waitForTimeout(1500)
await p.evaluate(() => { const w = window.__w11; w.settings.weatherMode = 'fixed'; w.settings.weather = 'dry'; w.settings.profile.laps = 3; w.startQuick() })
await p.waitForFunction(() => window.__w11.fview?.ready, null, { timeout: 300000 })
await p.waitForTimeout(8000)
const cnt = await p.evaluate(() => { const w = window.__w11, C = w.ren.crowd, cp = w.ren.cams.cam.position; if (!C) return { crowd: 'aucun' }; let vis = 0, near = 0, tot = 0; const m = new w.ren.cams.cam.matrix.constructor(), v = cp.clone(); for (const k of C.chunks) { tot += k.im.count; if (k.im.visible) vis++; if (!k.far) for (let i = 0; i < k.im.count; i++) { k.im.getMatrixAt(i, m); v.setFromMatrixPosition(m); if (v.distanceTo(cp) < 150) near++ } } return { chunks: C.chunks.length, vis, tot, near150: near, grp: C.group.visible, inScene: !!C.group.parent, calls: w.ren.r.info.render.calls } })
await p.screenshot({ path: `${out}/${circ}_${tag}_grille.png` })
console.log(tag, circ, JSON.stringify(cnt), JSON.stringify(logs), 'errs', errs.length, JSON.stringify(errs.slice(0, 3)))
await b.close()
