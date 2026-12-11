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
await p.evaluate(() => { const C = window.__w11.game.field.ctrl; C.skipFormation?.() }); await p.waitForTimeout(8000)
const P = JSON.parse(process.env.PTS)   // [[nom, indice du chemin des stands, recul]]
const pit = await (await fetch('http://127.0.0.1:5211/track_redbull/pitlane.json')).json()
for (const [nm, i, back] of P) {
  const a = i - back, x = pit.x[a], z = pit.z[a], dx = pit.x[a + 2] - x, dz = pit.z[a + 2] - z, l = Math.hypot(dx, dz)
  await p.evaluate(([x, z, tx, tz]) => { const g = window.__w11.game; g.car.placeAtXZ(x, z, tx, tz, 0); g.snapshot?.() }, [x, z, dx / l, dz / l])
  await p.waitForTimeout(9000); await p.screenshot({ path: `/workspace/f1-game-shots/dok9/${tag}_${nm}.png` })
}
console.log('errs', errs.length, JSON.stringify(errs.slice(0, 3))); await b.close()
