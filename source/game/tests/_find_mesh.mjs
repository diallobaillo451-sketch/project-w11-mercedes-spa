// liste les objets d'un nom donné (regex NAME) : boîte monde + segments de barrière dans/près de la boîte
import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5202/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage()
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'interlagos')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 300000 })
await p.waitForTimeout(8000)
const r = await p.evaluate(({ NAME }) => { const w = window.__w11, g = w.game, T = g.track ?? g.surface, B = T.barriers, re = new RegExp(NAME), out = []
  w.ren.scene.updateMatrixWorld(true)
  w.ren.scene.traverse(o => { if (!o.isMesh || !(re.test(o.name || '') || re.test(o.parent?.name || '') || re.test(o.material?.name || '')) || !o.geometry) return; const pos = o.geometry.attributes.position, m = o.matrixWorld.elements; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14]; x0 = Math.min(x0, X); x1 = Math.max(x1, X); z0 = Math.min(z0, Z); z1 = Math.max(z1, Z); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y) }
    const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }; T.sample((x0 + x1) / 2, (z0 + z1) / 2, -1, smp)
    out.push({ name: o.name, parent: o.parent?.name, tris: pos.count / 3, box: [x0, x1, z0, z1, y0, y1].map(v => +v.toFixed(1)), s: +smp.s.toFixed(0), d: +smp.d.toFixed(1), vis: o.visible }) })
  return out }, { NAME: process.env.NAME })
console.log(JSON.stringify(r, null, 0).replace(/},/g, '},\n'))
await b.close()
