// Choix des pneus à l'arrêt (phase 4) : interface + montage effectif du train choisi.
//   BASE=http://127.0.0.1:5200/ OUT=/tmp/pit/ node tests/pit_tyres.mjs [circuit]
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', OUT = process.env.OUT || '/tmp/pit/'
fs.mkdirSync(OUT, { recursive: true })
const circuit = process.argv[2] || 'monza'
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const p = await (await b.newContext({ viewport: { width: 960, height: 450 } })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e)))
await p.goto(base + `?q=low&circuit=${circuit}`); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(600); await p.evaluate(() => window.__w11.startSession('timetrial')); await p.waitForTimeout(500)
await p.waitForFunction(() => !!window.__w11.ren.scene.getObjectByName('pit_dress'), null, { timeout: 120000 })
const r = await p.evaluate(() => {
  const w = window.__w11, g = w.game, root = w.ren.scene.getObjectByName('pit_dress')
  g.autopilot = false; g.paused = false
  const B = root.userData.boxes.find(x => x.team === 'mercedes'), smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: 0 }, s = g.track.sample(B.x, B.z, 0, smp)
  const before = g.car.setup.compound
  // entrée de voie simulée : l'interface s'ouvre avec le conseil, on choisit les durs (touche 3)
  g.pitCommit = true; w.pitTyreTick({ pitEntry: true })
  const tp = w.tyrePick(); const shown = tp.open, advice = tp.choice
  dispatchEvent(new KeyboardEvent('keydown', { key: '3' }))
  let S = s.s, Dd = s.d
  for (let k = 0; k < 6; k++) { g.car.placeAt(S, Dd, 0, 0); const q = g.track.sample(g.car.pos[0], g.car.pos[2], 0, { ...smp }); S += s.s - q.s; Dd += s.d - q.d }
  g.snapshot?.()
  let stop = false, t = 0
  g.pitCommit = true
  for (; t < 8 && !stop; t += 0.02) { g.car.placeAt(S, Dd, 0, 0); g.ctl.throttle = 0; g.ctl.brake = 1; w.pitTyreTick(g.events); g.advance(0.02); if (g.events.pitStop) { stop = true; w.pitTyreTick(g.events) } }
  return { before, shown, advice, chosen: tp.choice, stop, t: +t.toFixed(2), after: g.car.setup.compound, inPit: g.inPit, closed: !tp.open }
})
console.log(JSON.stringify(r))
await p.evaluate(() => { const tp = window.__w11.tyrePick(); tp.show('C3', 'C2') })
await p.waitForTimeout(500)
await p.screenshot({ path: OUT + 'tyre_pick.png' })
const ok = r.shown && r.stop && r.after === 'C2' && r.closed
console.log(ok ? 'PASS choix des pneus' : 'FAIL choix des pneus'); await b.close(); process.exit(ok ? 0 : 1)
