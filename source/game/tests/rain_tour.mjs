// Captures de course sous la pluie (phase 5) : départ lancé, plateau complet, vues poursuite / T-cam / cockpit / TV.
//   BASE=http://127.0.0.1:5200/ OUT=/workspace/w11-shots/phase5/after/ W=rain node tests/rain_tour.mjs [circuit] [prefixe]
// Variables : W (dry|damp|wet|rain|deluge), T (secondes de course avant les captures, défaut 25), VIEWS, Q
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', OUT = process.env.OUT || '/tmp/rain/'
fs.mkdirSync(OUT, { recursive: true })
const [circuit = 'spa', prefix = circuit] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: Number(process.env.WW || 960), height: Number(process.env.HH || 450) } })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e)))
await p.goto(base + `?q=${process.env.Q || 'medium'}&circuit=${circuit}${process.env.QS ? '&' + process.env.QS : ''}`); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(800)
const W = process.env.W || 'rain'
const info = await p.evaluate(([W, T]) => {
  const w = window.__w11; w.startSession('race'); const g = w.game
  try { g.setWeather(W) } catch (e) { return 'météo inconnue ' + W }
  g.car.fitTyres(W === 'dry' ? 'C3' : W === 'damp' ? 'I' : 'W', 60, 60)
  w.skipFormation?.(); g.autopilot = true; g.paused = false
  for (let i = 0; i < T * 60; i++) g.advance(1 / 60)
  const e = g.env, c = g.car, F = g.field
  return JSON.stringify({ weather: e.weather, rain: e.rainRate, wet: +e.wetness.toFixed(2), kmh: Math.round(c.speed * 3.6), pos: F?.player.pos, cars: F?.racers?.length })
}, [W, Number(process.env.T || 25)])
console.log(info)
for (const v of (process.env.VIEWS || 'chase,tcam,cockpit,tv').split(',')) {
  await p.evaluate(v => { window.__w11.setCam(v) }, v)
  await p.evaluate(() => { const g = window.__w11.game; for (let i = 0; i < 40; i++) g.advance(1 / 60) })
  await p.waitForTimeout(4000)
  await p.evaluate(() => document.querySelectorAll('#hud,.hud,#touch,#controls,.qwarn,#toast,.toast').forEach(e => e.style.visibility = 'hidden'))
  // le rendu logiciel du box tourne à ~2 i/s : on rattrape 4 s de gouttes sur l'objectif (ce qu'un iPhone accumule à 60 i/s)
  await p.evaluate(v => { const w = window.__w11, r = w.ren, g = w.game; if (!['cockpit', 'tcam', 'nose'].includes(v)) return
    for (let i = 0; i < 60; i++) r.drops.update(1 / 15, true, g.env.rainRate, g.car.speed, v === 'cockpit' ? 1 : 0.7) }, v)
  console.log('gouttes', await p.evaluate(() => { const r = window.__w11.ren, d = r.drops; return JSON.stringify({ n: d?.count, disp: d?.cv.style.display, w: d?.cv.width, mode: r.cams.mode, paused: window.__w11.game.paused }) }))
  await p.screenshot({ path: `${OUT}${prefix}_${W}_${v}.png`, timeout: 200000 }); console.log('ok', `${prefix}_${W}_${v}.png`)
}
await b.close()
