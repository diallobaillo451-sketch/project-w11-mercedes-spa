import { chromium } from '@playwright/test'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 800, height: 400 } })).newPage()
await p.goto('http://127.0.0.1:5202/?q=medium&circuit=' + process.env.CIRCUIT); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
if (process.env.DS) await p.evaluate(v => { window.__DS = v }, process.env.DS.split(",").map(Number))
const ss = process.env.SS.split(',').map(Number)
await p.evaluate(s => { const g = window.__w11.game; g.car.placeAt(s, 0, 0); g.paused = true }, ss[0]); await p.waitForTimeout(15000)
console.log(JSON.stringify(await p.evaluate(ss => { const w = window.__w11, T = w.game.track, o = {}
  for (const s of ss) for (const d of (window.__DS || [-4, 0, 4])) { const C = T.centre(s), x = C.x - C.tz * d, z = C.z + C.tx * d; o[s + '/' + d] = w.probeLayers(x, z).slice(0, 4); try { const S = w.ren.surf, q = S.sample(x, z, -1, { i: 0, s: 0, d: 0, h: 0, type: 0 }); o[s + '/' + d].push(['type', q.type, +q.d.toFixed(1), S.WL[q.i], S.WR[q.i], S.wl[q.i], S.wr[q.i]]) } catch (e) { o[s + '/' + d].push(String(e)) } } return o }, ss), null, 0))
if (process.env.MAT) console.log(JSON.stringify(await p.evaluate(re => { const out = []; window.__w11.ren.scene.traverse(o => { if (!o.isMesh) return; const ms = Array.isArray(o.material) ? o.material : [o.material]; if (!ms.some(m => new RegExp(re).test(m.name))) return
  o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox; let vis = o.visible, q = o; while (q) { if (!q.visible) vis = false; q = q.parent }
  const nr = o.geometry.getAttribute('normal'); let up = 0; if (nr) for (let i = 0; i < nr.count; i++) if (Math.abs(nr.getY(i)) > 0.85) up++
  out.push([o.name, ms.map(m => m.name).join('+'), +(bb.max.y - bb.min.y).toFixed(2), vis, o.parent?.name, nr ? +(up / nr.count).toFixed(2) : -1, nr?.count, nr?.array?.constructor?.name, nr?.normalized]) }); return out.slice(0, 30) }, process.env.MAT)))
await b.close()
