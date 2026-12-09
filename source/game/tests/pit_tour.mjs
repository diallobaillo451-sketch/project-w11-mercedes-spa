// Captures des stands (phase 4) : box du joueur, perchoirs du muret, bandeaux d'équipe.
//   BASE=http://127.0.0.1:5200/ OUT=/tmp/pit/ node tests/pit_tour.mjs <circuit> [prefixe]
// Vues : 'box' (poursuite, voiture arrêtée à son box), 'wall' (orbite vers le muret), 'garages' (orbite vers les bandeaux)
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', OUT = process.env.OUT || '/tmp/pit/'
fs.mkdirSync(OUT, { recursive: true })
const [circuit = 'monza', prefix = circuit] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: Number(process.env.W || 960), height: Number(process.env.H || 450) } })).newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e))); p.on('console', m => { const t = m.text(); if (m.type() === 'error' || /stands|muret|bandeaux/.test(t)) console.log('CONSOLE', t.slice(0, 200)) })
await p.goto(base + `?q=${process.env.Q || 'medium'}&circuit=${circuit}${process.env.QS ? '&' + process.env.QS : ''}`); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(600); await p.evaluate(() => window.__w11.startSession('demo')); await p.waitForTimeout(300)
await p.evaluate(() => { const w = window.__w11; w.game.paused = false; for (let i = 0; i < 50; i++) w.game.advance(0.02); w.game.paused = true })
await p.waitForFunction(() => !!window.__w11.ren.scene.getObjectByName('pit_dress'), null, { timeout: 120000 }).catch(() => console.log('pas de pit_dress'))
const team = process.env.TEAM || 'mercedes'
const views = (process.env.VIEWS || 'box,wall,garages,top').split(',')
for (const v of views) {
  const ok = await p.evaluate(([v, team]) => {
    const w = window.__w11, g = w.game, root = w.ren.scene.getObjectByName('pit_dress'); if (!root) return false
    const B = root.userData.boxes.find(b => b.team === team) ?? root.userData.boxes[0]
    const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: 0 }; const s = g.track.sample(B.x, B.z, 0, smp)
    let S = s.s, Dd = s.d, ts = s.s, td = s.d
    for (let k = 0; k < 5; k++) { g.car.placeAt(S, Dd, 0, 0); const q = g.track.sample(g.car.pos[0], g.car.pos[2], 0, { ...smp }); S += ts - q.s; Dd += td - q.d }
    g.snapshot?.(); for (let i = 0; i < 3; i++) g.advance(0.02)
    const V = { box: [-0.45, 0.5, 10], wall: [0.12, 0.22, 9], garages: [-0.85, 0.2, 10], top: [0.3, 1.25, 38] }[v] ?? [0.5, 0.5, 10]
    const a = V[0], yaw = Math.atan2(-B.tx * Math.cos(a) + B.ox * Math.sin(a), -B.tz * Math.cos(a) + B.oz * Math.sin(a))
    w.setCam('free'); const k = w.ren.cams; k.orbitYaw = yaw; k.orbitPitch = V[1]; k.orbitDist = V[2]
    return true
  }, [v, team])
  if (!ok) break
  await p.waitForTimeout(Number(process.env.WAIT || 7000))
  await p.evaluate(() => document.querySelectorAll('#hud,.hud,#touch,#controls,.qwarn').forEach(e => e.style.visibility = 'hidden'))
  await p.screenshot({ path: `${OUT}${prefix}_${v}.png`, timeout: 200000 }); console.log('ok', `${prefix}_${v}.png`)
}
await b.close()
