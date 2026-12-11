// DOK-10 · pneus des IA : flanc gauche vs flanc droit d'une voiture IA en grille (vue rapprochée).
// usage : BASE=… CIRCUIT=spa IDX=1 node tests/_ai_tyre_sides.mjs <prefixe_sortie>
import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5273/', out = process.argv[2]
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 }, userAgent: UA, deviceScaleFactor: 2, hasTouch: true, isMobile: true })).newPage()
const cerr = []; p.on('console', m => { if (m.type() === 'error') cerr.push(m.text().slice(0, 160)) }); p.on('pageerror', e => cerr.push('PE ' + String(e).slice(0, 200)))
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'spa') + (process.env.QS || '')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 240000 })
const IDX = +(process.env.IDX || 1)
for (const side of [-1, 1]) {
  const info = await p.evaluate(([idx, side, FZ, DIST]) => { const w = window.__w11, g = w.game; g.paused = true; w.ren.scene.traverse(o => { const n = (o.name || '') + ' ' + (o.material?.name || ''); if (o.isMesh && /tree|leaf|foliage|conif|bush|spruce|pine/i.test(n)) o.visible = false })
    const v = w.fview.views.find((x, i) => i === idx) ?? w.fview.views[0], o = v.obj, c = w.ren.cams
    const P = (x, y, z) => { o.updateWorldMatrix(true, false); const q = o.position.clone().set(x, y, z); o.localToWorld(q); return q }
    if (!c._o) c._o = c.update.bind(c)
    c.update = (...a) => { c._o(...a); const cp = P(side * DIST, 0.33, FZ + 0.02), tg = P(side * 0.8, 0.3, FZ); c.cam.position.copy(cp); c.cam.up.set(0, 1, 0); c.cam.lookAt(tg); if (c.cam.fov !== 40) { c.cam.fov = 40; c.cam.updateProjectionMatrix() } }
    return { team: v.r.team, id: v.r.id, lvl: o.getCurrentLevel?.() } }, [IDX, side, +(process.env.FZ || -1.83), +(process.env.DIST || 1.9)])
  await p.waitForTimeout(+(process.env.W || 9000))
  await p.addStyleTag({ content: '*{visibility:hidden!important} canvas{visibility:visible!important}' }); await p.waitForTimeout(300)
  const f = `${out}_${side < 0 ? 'left' : 'right'}.png`; await p.screenshot({ path: f }); console.log('shot', f, JSON.stringify(info))
}
console.log('cerr', cerr.length, JSON.stringify([...new Set(cerr)].slice(0, 3))); await b.close()
