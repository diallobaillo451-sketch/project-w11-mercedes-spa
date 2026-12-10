// Capture du choix des pneus (écran de conduite paysage iPhone 13, 844×390) : BASE=… CIRCUIT=yas node tests/_tyre_shot.mjs <sortie.png> [conseil=C2] [actuel=C3] [choix]
//   WET=0.7 : piste mouillée (conseil pluie) · TAP=<n> : clique le n-ième bouton (test du geste) · RACE=1 : départ lancé
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5251/', out = process.argv[2]; fs.mkdirSync(out.replace(/[^/]+$/, ''), { recursive: true })
const [adv = 'C2', cur = 'C3'] = process.argv.slice(3)
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e)))
await p.goto(base + '?q=low&circuit=' + (process.env.CIRCUIT || 'yas')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(600)
await p.evaluate(() => window.__w11.startQuick()); await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
await p.evaluate(([adv, cur]) => { const w = window.__w11; w.skipFormation?.(); const g = w.game; g.autopilot = false; g.paused = true; g.pitCommit = true; g.car.placeAt(Number(5000), 0, 0); g.snapshot?.(); w.setCam('chase'); w.tyrePick().show(cur, adv) }, [adv, cur])
await p.waitForTimeout(+(process.env.W || 5000))
for (const n of (process.env.TAPS || '2,4,1').split(',').map(Number)) {
  const bt = await p.$$('#tyrePick button'); const bb = await bt[n - 1].boundingBox(); await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(2500)
  console.log('tap', n, JSON.stringify(await p.evaluate(() => ({ choice: window.__w11.tyrePick().choice, on: [...document.querySelectorAll('#tyrePick button')].map(b => b.classList.contains('on') ? 1 : 0).join('') }))))
}
console.log('etat', JSON.stringify(await p.evaluate(() => { const t = window.__w11.tyrePick(), r = document.querySelector('#tyrePick').getBoundingClientRect(); return { choice: t.choice, open: t.open, rect: [r.x, r.y, r.width, r.height].map(Math.round), btn: [...document.querySelectorAll('#tyrePick button')].map(b => { const q = b.getBoundingClientRect(); return [Math.round(q.width), Math.round(q.height)] }) } })))
await p.screenshot({ path: out }); console.log('ok', out); await b.close()
