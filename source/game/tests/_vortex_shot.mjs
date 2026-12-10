// Tourbillons de bout d'aile : voiture lancée en pluie légère, caméra chase. usage : BASE=… WX=wet node tests/_vortex_shot.mjs <dossier>
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5230/', out = process.argv[2]; fs.mkdirSync(out, { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 1170, height: 540 } })).newPage()
const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)) })
await p.goto(base + '?q=medium&circuit=spa'); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startSession('timetrial'))
await p.waitForTimeout(3000)
await p.evaluate(([wx, cam]) => { const w = window.__w11, g = w.game; g.env.setWeather(wx); g.autopilot = true; g.car.placeAt(1500, 0, 78); g.snapshot(); w.setCam(cam) }, [process.env.WX || 'wet', process.env.CAM || 'chase'])
for (let k = 0; k < 3; k++) { await p.waitForTimeout(6000); await p.screenshot({ path: out + '/vortex_' + k + '.png', timeout: 150000 }); console.log(k, JSON.stringify(await p.evaluate(() => ({ cl: window.__w11.game.env.cloud, ks: Object.keys(window.__w11.ren.fx).join(','), cs: String(window.__w11.ren.fx.constructor).slice(0, 260), sc: [...document.scripts].map(x => x.src).join(' '), wt: typeof window.__w11.ren.fx.wingtip, pz: window.__w11.game.paused, nw: window.__w11.game.car.wheels.length, rr: window.__w11.game.env.rainRate, nv: Array.from((window.__w11.ren.fx.vortex?.life ?? [])).filter(x => x > 0).length, v: window.__w11.game.car.speed, s: window.__w11.game.car.s }))) ) }
console.log('errs', JSON.stringify(errs.slice(0, 4))); await b.close()
