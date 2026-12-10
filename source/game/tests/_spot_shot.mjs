import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', out = process.argv[2]
fs.mkdirSync(out.replace(/[^/]+$/, ''), { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage()
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'spa') + (process.env.QS || '') + ''); await p.waitForSelector('#bootGo:not([hidden])', { timeout: +(process.env.BOOT_TO || 300000) })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
// RACE=1 : départ lancé (formation et feux passés, séance « racing »), pour capturer ce qui n'existe qu'en course (panneau des stands…)
if (process.env.RACE === '1') await p.evaluate(() => { const F = window.__w11.game.field; if (F?.ctrl) { F.ctrl.skipFormation(); F.ctrl.go() } })
// V=<m/s> : voiture lancée à cette vitesse en pilote automatique (effets de vitesse), sinon arrêtée et figée
await p.evaluate(([cam, SP, D, V]) => { const w = window.__w11; w.skipFormation?.(); const g = w.game; g.autopilot = false; const F = g.field; if (F?.ctrl) F.ctrl.placePlayerRequest = false; g.car.placeAt(+SP < 0 && F ? F.L + +SP : +SP, +D, +V); g.snapshot?.(); F?.syncPlayer?.(g.car); if (+V > 0) { g.autopilot = true; g.paused = false } else g.paused = true; w.setCam(cam) }, [process.env.CAM || 'chase', process.env.SP || '500', process.env.D || '0', process.env.V || '0'])
// ORBIT="lacet,tangage,distance" : caméra « free » en orbite autour de la voiture (vue d'ensemble, vue de dessus)
if (process.env.ORBIT) await p.evaluate(o => { const w = window.__w11; w.setCam('free'); const k = w.ren.cams, [y, pt, d] = o.split(',').map(Number); k.orbitYaw = y; k.orbitPitch = pt; k.orbitDist = d }, process.env.ORBIT)
await p.waitForTimeout(+(process.env.W || 9000))
console.log('stats', JSON.stringify(await p.evaluate(() => { const r = window.__w11.ren; const i = r?.renderer?.info?.render ?? r?.r?.info?.render; const sp = {}; r?.scene?.traverse(o => { if (!o.visible) return; const k = o.isInstancedMesh ? 'I:' + o.name.replace(/_[ab]$/, '') : o.isMesh && /_rest$/.test(o.name) ? 'rest' : o.isMesh && /^trees|^tree/.test(o.name) ? 'card:' + o.name : null; if (k) sp[k] = (sp[k] || 0) + 1 }); return { sp, trees3d: r?.trees3d, tris: i?.triangles, calls: i?.calls } })))
if (process.env.DBG) console.log('dbg', JSON.stringify(await p.evaluate(new Function('return (' + process.env.DBG + ')()'))))
// HIDEUI=1 : masque l'interface (planches météo : le ciel et la piste doivent être lisibles)
if (process.env.HIDEUI === '1') await p.evaluate(() => { for (const id of ['hud', 'controls', 'toast', 'lights', 'dash', 'wheelPad', 'visor', 'perf']) { const e = document.getElementById(id); if (e) e.style.visibility = 'hidden' } document.querySelectorAll('.toast,.banner').forEach(e => e.style.visibility = 'hidden') })
await p.screenshot({ path: out, timeout: 200000 }); console.log('ok', out)
await b.close()
