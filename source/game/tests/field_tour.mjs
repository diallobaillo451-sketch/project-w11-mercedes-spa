// Plateau IA (phase 6) : chaque voiture vue de près (pièces manquantes, voiture invisible), dégâts visibles, vue TV du peloton.
//   BASE=http://127.0.0.1:5200/ OUT=/workspace/w11-shots/phase6/after/ node tests/field_tour.mjs [circuit] [prefixe]
// Variables : CARS (ids séparés par des virgules ; défaut : toutes les IA), DMG (ids dont on arrache l'aileron AV et AR), T (s de course), VIEWS
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', OUT = process.env.OUT || '/tmp/field/'
fs.mkdirSync(OUT, { recursive: true })
const [circuit = 'spa', prefix = circuit] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: Number(process.env.WW || 640), height: Number(process.env.HH || 300) } })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e))); p.on('console', m => { const t = m.text(); if (m.type() === 'error' || /IA |plateau/.test(t)) console.log('CONSOLE', t.slice(0, 220)) })
await p.goto(base + `?q=${process.env.Q || 'medium'}&circuit=${circuit}`); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())   // course rapide : plateau complet (startSession seul ne crée pas de plateau)
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
await p.waitForTimeout(1500)
const info = await p.evaluate(([T, DMG]) => {
  const w = window.__w11; const g = w.game
  w.skipFormation?.(); g.autopilot = true; g.paused = false
  for (let i = 0; i < T * 60; i++) g.advance(1 / 60)
  for (const id of DMG ? DMG.split(',') : []) { const r = g.field.cars.find(c => c.id === id); if (r) { r.dmg.fw = 1; r.dmg.rw = 1 } }
  return JSON.stringify(g.field.cars.filter(r => !r.player).map(r => r.id + ':' + r.mode))
}, [Number(process.env.T || 8), process.env.DMG || ''])
console.log(info)
const ids = process.env.CARS ? process.env.CARS.split(',') : JSON.parse(info).map(x => x.split(':')[0])
for (const id of ids) {
  await p.evaluate(id => { const w = window.__w11, g = w.game; g.spectate = id; g.spectateT = 0.5; g.paused = true
    w.setCam('free'); const k = w.ren.cams; k.orbitYaw = 2.3; k.orbitPitch = 0.28; k.orbitDist = 7.5 }, id)
  await p.waitForTimeout(Number(process.env.WAIT || 3500))
  const st = await p.evaluate(id => { const f = window.__w11.ren.scene.getObjectByName('ai_' + id); if (!f) return 'ABSENT'; let n = 0, vis = 0; f.traverseVisible(o => { if (o.isMesh) vis++ }); f.traverse(o => { if (o.isMesh) n++ }); return `visible=${f.visible} maillages ${vis}/${n}` }, id)
  await p.evaluate(() => document.querySelectorAll('#hud,.hud,#touch,#controls,.qwarn,.radiob').forEach(e => e.style.visibility = 'hidden'))
  await p.screenshot({ path: `${OUT}${prefix}_car_${id}.png`, timeout: 200000 }); console.log('ok', id, st)
}
await b.close()
