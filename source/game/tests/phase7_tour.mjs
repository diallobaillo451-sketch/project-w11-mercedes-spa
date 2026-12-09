// Phase 7 : intro TV (carton titre), classement d'arrivée, hub replay et ses caméras.
//   BASE=http://127.0.0.1:5200/ OUT=/workspace/w11-shots/phase7/ node tests/phase7_tour.mjs [circuit]
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', OUT = process.env.OUT || '/workspace/w11-shots/phase7/'
fs.mkdirSync(OUT, { recursive: true })
const [circuit = 'spa'] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: Number(process.env.WW || 844), height: Number(process.env.HH || 390) } })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e)))
await p.goto(base + `?q=${process.env.Q || 'medium'}&circuit=${circuit}`); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
await p.evaluate(() => { window.__w11.skipFormation?.() })
await p.waitForFunction(() => window.__w11.ren.cams.mode === 'cine', null, { timeout: 60000 }).catch(() => console.log('pas de cine'))
const shot = async (n) => { await p.screenshot({ path: OUT + n + '.png', timeout: 200000 }); console.log('ok', n) }
// intro : on fige le temps de cinématique à 3 instants (un par segment), carton visible
for (const [n, t] of [['intro_1_helico', 2.2], ['intro_2_travelling', 6], ['intro_3_descente', 10.5]]) {
  await p.evaluate(t => { const k = window.__w11.ren.cams; const c = k.cine ?? k['cine']; if (c) c.t = t; document.querySelectorAll('.bc-card').forEach(e => e.classList.add('on')) }, t)
  await p.waitForTimeout(2500); await shot(n)
}
// course : 45 s en pilote automatique, enregistrement manuel (la boucle rAF est trop lente en rendu logiciel)
await p.evaluate(() => { const w = window.__w11, g = w.game; g.autopilot = true; g.paused = false; w.setCam('chase')
  w.rec.reset(g.field)
  for (let i = 0; i < 60 * Number(45); i++) { const F = g.field, C = F.ctrl; if (C.placePlayerRequest) { C.placePlayerRequest = false; const gp = F.gridPos(F.player.slot); g.car.placeAt(gp.s, gp.d, 0); g.snapshot(); F.syncPlayer(g.car); C.jumpRef = { s: g.car.s, ok: C.phase === 'lights' } } g.advance(1 / 60); w.ren.syncCar(g, 0); w.rec.record(g.field, w.ren.car, 1 / 60) } })
await p.evaluate(() => window.__w11.finishOverlay()); await p.waitForTimeout(3500); await shot('arrivee_classement')
await p.evaluate(() => window.__w11.endSession()); await p.waitForTimeout(3000); await shot('resultats_bouton_replay')
const okBtn = await p.evaluate(() => { const b = [...document.querySelectorAll('#results button')].find(x => /Replay/.test(x.textContent)); b?.click(); return !!b })
console.log('bouton replay', okBtn)
await p.waitForTimeout(1500)
await p.evaluate(() => { const r = window.__w11.rp; r.t = window.__w11.rec.t0 + 22; r.playing = false })
for (let i = 0; i < 6; i++) {
  await p.waitForTimeout(i === 0 ? 20000 : 3500); const cam = await p.evaluate(() => window.__w11.ren.cams.mode); await shot('replay_' + i + '_' + cam)
  await p.evaluate(() => [...document.querySelectorAll('.rp-bar button')].find(x => x.textContent === 'Caméra').click())
}
await p.evaluate(() => [...document.querySelectorAll('.rp-bar button')].find(x => x.textContent === '▶').click())
await p.waitForTimeout(3500); await shot('replay_autre_voiture')
await b.close()
