// circuits-fix : gros plan des casques IA (voiture du joueur posée juste derrière / à côté d'une IA de la grille)
import { chromium } from '/workspace/f1-game/repo/source/game/node_modules/@playwright/test/index.mjs'
const [url, circ = 'sepang', out = '/workspace/f1-game-shots/cf/casques'] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1' })
const p = await ctx.newPage(); const errs = []
p.on('pageerror', e => errs.push(String(e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)) })
await p.goto(url + '?circuit=' + circ); await p.waitForFunction(() => window.__w11 && !document.getElementById('bootGo')?.hidden, null, { timeout: 400000 })
await p.evaluate(() => { localStorage.removeItem('w11.weekend.v1'); document.getElementById('bootGo').click() }); await p.waitForTimeout(1500)
await p.evaluate(() => { const w = window.__w11; w.settings.weatherMode = 'fixed'; w.settings.weather = 'dry'; w.startQuick() })
await p.waitForFunction(() => window.__w11.fview?.ready, null, { timeout: 300000 }); await p.waitForTimeout(4000)
const info = await p.evaluate(() => { const w = window.__w11, v = w.fview.views; return v.map(x => x.r.id + ':' + (x.obj.getObjectByName('helmet_hd') ? 'hd' : '-')).join(' ') })
for (const [k, yawOff, pitch, dist] of [[1, 0.5, 0.35, 2.6], [2, -0.6, 0.3, 2.4], [3, 2.6, 0.4, 2.4], [4, 0.0, 0.25, 2.8]]) {
  await p.evaluate(([k, yawOff, pitch, dist]) => { const w = window.__w11, g = w.game, v = w.fview.views[k], tr = g.track, c = tr.centre(v.r.s)
    g.car.placeAtXZ(c.x - c.tz * v.r.d, c.z + c.tx * v.r.d, c.tx, c.tz, 0); g.snapshot?.(); w.ren.car.visible = false
    const C = w.ren.cams; C.mode = 'free'; C.orbitYaw = Math.atan2(c.tx, c.tz) + yawOff; C.orbitPitch = pitch; C.orbitDist = dist }, [k, yawOff, pitch, dist])
  await p.waitForTimeout(5000); await p.screenshot({ path: `${out}/${circ}_casque_v${k}.png`, timeout: 120000 })
}
console.log(circ, info, 'errs', errs.length, JSON.stringify(errs.slice(0, 3))); await b.close()
