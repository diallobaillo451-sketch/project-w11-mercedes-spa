// Phase 8 : écrans d'interface (chargement, accueil, modes, carrière, réglages, résultats) en format iPhone 13 paysage.
//   BASE=http://127.0.0.1:5200/ OUT=/workspace/w11-shots/phase8/apres_ node tests/phase8_tour.mjs
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', OUT = process.env.OUT || '/workspace/w11-shots/phase8/apres_'
fs.mkdirSync(OUT.replace(/[^/]+$/, ''), { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e)))
const shot = async n => { await p.screenshot({ path: OUT + n + '.png', timeout: 200000 }); console.log('ok', n) }
await p.goto(base + '?q=medium&circuit=spa')
await p.waitForTimeout(2500); await shot('1_chargement')
await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 }); await shot('2_chargement_pret')
await p.click('#bootGo'); await p.waitForTimeout(2500); await shot('3_accueil')
for (const [n, id] of [['4_modes', 'mode'], ['5_carriere', 'career'], ['6_pilote', 'driver'], ['7_circuit', 'circuit']]) {
  await p.evaluate(id => { const m = window.__w11.menu; m.reset(); m.push(id, false) }, id); await p.waitForTimeout(1500); await shot(n)
}
await p.evaluate(() => { window.__w11.menu.reset(); window.__w11.openPanel('options') }); await p.waitForTimeout(1500); await shot('8_reglages')
await b.close()
