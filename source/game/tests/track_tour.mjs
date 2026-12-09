// Captures d'un circuit à plusieurs abscisses (rendu logiciel, Chromium headless), un seul chargement :
//   BASE=http://127.0.0.1:5199/ OUT=/tmp/shots/ node tests/track_tour.mjs <circuit> <s1,s2,...> [cam=chase] [prefixe]
// Variables : D (décalage latéral m), W, H, CHROME, ORBIT="lacet,hauteur,distance" (caméra free), Q (qualité, défaut medium), QS (paramètres d'URL en plus)
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5199/', OUT = process.env.OUT || '/tmp/shots/'
fs.mkdirSync(OUT, { recursive: true })
const [circuit = 'spa', list = '100', cam = 'chase', prefix = circuit] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: Number(process.env.W || 960), height: Number(process.env.H || 450) } })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e))); p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)) })
await p.goto(base + `?q=${process.env.Q || 'medium'}&circuit=${circuit}${process.env.QS ? '&' + process.env.QS : ''}`); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(600); await p.evaluate(() => window.__w11.startSession('demo')); await p.waitForTimeout(300)
await p.evaluate(() => { const w = window.__w11; w.game.paused = false; for (let i = 0; i < 100; i++) w.game.advance(0.02); w.game.paused = true })
for (const S of list.split(',')) {
  await p.evaluate(([S, D]) => { const g = window.__w11.game; g.paused = true; g.car.placeAt(Number(S), Number(D || 0), 0, 0); g.snapshot?.(); for (let i = 0; i < 5; i++) g.advance(0.02) }, [S, process.env.D])
  await p.evaluate(([c, o]) => { window.__w11.setCam(c); if (o) { const k = window.__w11.ren.cams, [y, pt, d] = o.split(',').map(Number); k.orbitYaw = y; k.orbitPitch = pt; k.orbitDist = d } }, [cam, process.env.ORBIT || ''])
  await p.waitForTimeout(3500)
  await p.evaluate(() => document.querySelectorAll('#hud,.hud,#touch,#controls,.qwarn').forEach(e => e.style.visibility = 'hidden'))
  await p.screenshot({ path: `${OUT}${prefix}_s${S}.png`, timeout: 200000 }); console.log('ok', `${prefix}_s${S}.png`)
}
await b.close()
