// Mémoire « iPhone 13 » simulée : UA iPhone, 390×844 paysage, DPR 3, tactile ; tour complet par téléportation (pas de S m toutes les P ms)
// usage : CIRCUIT=yas [BASE=…] [QS=…] node tests/_mem.mjs → JSON : pics de tex (diag.texBytes = textures résidentes), estimation GPU scène, tas JS
import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5200/', cid = process.env.CIRCUIT || 'spa', STEP = +(process.env.S || 350), PAUSE = +(process.env.P || 3500)
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] })
const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' })
await ctx.addInitScript(() => { window.__audioB = 0; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; const o = AC.prototype.decodeAudioData
  AC.prototype.decodeAudioData = function (ab, ok, ko) { const pr = o.call(this, ab); const r = pr.then(b => { window.__audioB += b.length * b.numberOfChannels * 4; ok?.(b); return b }, e => { ko?.(e); throw e }); return r } })
const p = await ctx.newPage(); const cdp = await ctx.newCDPSession(p); await cdp.send('Performance.enable')
const errs = []; p.on('pageerror', e => errs.push(String(e)))
await p.goto(base + '?circuit=' + cid + '&safe=0' + (process.env.QS || '')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 400000 })
await p.tap('#bootGo', { timeout: 180000 }).catch(() => p.click('#bootGo', { timeout: 180000 })); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 300000 })
await p.waitForTimeout(8000)
const sample = async (tag) => { const m = await p.evaluate(() => { const w = window.__w11, r = w.ren, e = r.gpuEstimate(), M = 1048576
  return { q: r.q.name, tex: Math.round(w.diag.texBytes / M), gpuScene: Math.round(e.total / M), sceneTex: Math.round(e.tex / M), geo: Math.round(e.geo / M), rt: Math.round(e.rt / M), glTex: r.r.info.memory.textures, glGeo: r.r.info.memory.geometries, heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / M), audio: Math.round(window.__audioB / M), tiles: r.tilesInScene, canvas: r.canvas.width + 'x' + r.canvas.height } })
  const pm = (await cdp.send('Performance.getMetrics')).metrics, g = k => pm.find(x => x.name === k)?.value ?? 0
  m.heapCdp = Math.round(g('JSHeapUsedSize') / 1048576); m.tag = tag; return m }
const S = [await sample('départ')]
const L = await p.evaluate(() => window.__w11.game.track.length)
await p.evaluate(() => { const w = window.__w11, g = w.game, F = g.field; w.skipFormation?.(); if (F?.ctrl) F.ctrl.placePlayerRequest = false; g.autopilot = false; g.paused = true; w.setCam('chase') })
for (let s = STEP; s < L + STEP; s += STEP) {
  await p.evaluate((s) => { const g = window.__w11.game, F = g.field; g.car.placeAt(s % g.track.length, 0, 0); g.snapshot?.(); F?.syncPlayer?.(g.car) }, s)
  await p.waitForTimeout(PAUSE); S.push(await sample('s' + Math.round(s % L)))
}
await p.waitForTimeout(9000); const brk = await p.evaluate(() => { const r = window.__w11.ren, seen = new Set(); let cpuK = 0, nK = 0, nBmp = 0, bmpPx = 0, nOther = 0, geoCpu = 0; const gs = new Set()
  r.scene.traverse(o => { if (!o.isMesh) return; if (!gs.has(o.geometry)) { gs.add(o.geometry); for (const a of Object.values(o.geometry.attributes)) geoCpu += a.array?.byteLength ?? 0; geoCpu += o.geometry.index?.array.byteLength ?? 0 }
    for (const mt of [].concat(o.material)) for (const v of Object.values(mt)) { if (!v || !v.isTexture || seen.has(v.source)) continue; seen.add(v.source)
      if (v.isCompressedTexture) { nK++; cpuK += v.mipmaps.reduce((a, m) => a + (m.data?.byteLength ?? 0), 0) } else if (typeof ImageBitmap !== 'undefined' && v.image instanceof ImageBitmap) { nBmp++; bmpPx += v.image.width * v.image.height } else nOther++ } })
  const M = 1048576; return { ktxN: nK, ktxCpuMB: Math.round(cpuK / M), bmpN: nBmp, bmpMB: Math.round(bmpPx * 4 / M), otherTex: nOther, geoCpuMB: Math.round(geoCpu / M), parked: r.parked?.size ?? null } })
console.log('BRK ' + JSON.stringify(brk))
if (process.env.OUT) { await p.evaluate(() => { const g = window.__w11.game; g.car.placeAt(200, 0, 0); g.snapshot?.(); g.field?.syncPlayer?.(g.car) }); await p.waitForTimeout(5000); await p.screenshot({ path: process.env.OUT }) }
const pk = k => Math.max(...S.map(x => x[k]))
console.log('MEM ' + JSON.stringify({ cid, q: S[0].q, start: S[0], peak: { tex: pk('tex'), gpuScene: pk('gpuScene'), heap: pk('heapCdp'), glTex: pk('glTex'), tiles: pk('tiles'), audio: pk('audio') }, end: S[S.length - 1], errs: errs.length }))
if (process.env.ALL) console.log(JSON.stringify(S))
await b.close()
