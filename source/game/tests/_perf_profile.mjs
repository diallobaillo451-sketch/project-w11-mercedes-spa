// Phase 17 — profil de rendu « iPhone 13 » (émulation : 844×390, DPR 3, tactile, UA iOS) sur build de production.
// Mesure ce qui ne dépend pas du rendu logiciel : appels de dessin, triangles, textures (taille, format, mips), mémoire GPU estimée,
// tas JS + octets alloués par image, temps CPU JS par image (jeu / rendu / plateau), passes de post-traitement, ombres.
// Usage : BASE=http://127.0.0.1:5270/ CIRCUIT=spa SP=2300 V=45 TAG=avant node tests/_perf_profile.mjs out.json [capture.png]
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5270/', out = process.argv[2], png = process.argv[3]
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] })
const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1' })
const p = await ctx.newPage()
const logs = []; p.on('console', m => { if (m.type() === 'error') logs.push(m.text().slice(0, 200)) }); p.on('pageerror', e => logs.push('pageerror ' + e.message.slice(0, 200)))
await p.goto(base + '?circuit=' + (process.env.CIRCUIT || 'spa') + '&wx=fixed' + (process.env.QS || ''), { timeout: 300000 })
await p.waitForSelector('#bootGo:not([hidden])', { timeout: +(process.env.BOOT_TO || 900000) })
await p.evaluate(() => document.getElementById('bootGo').click()); await p.waitForTimeout(1500)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 400000 })
await p.evaluate(() => { const F = window.__w11.game.field; if (F?.ctrl) { F.ctrl.skipFormation(); F.ctrl.go() } })
await p.evaluate(([SP, V, CAM]) => { const w = window.__w11, g = w.game, F = g.field; if (F?.ctrl) F.ctrl.placePlayerRequest = false
  g.car.placeAt(+SP, 0, +V); g.snapshot?.(); F?.syncPlayer?.(g.car); g.autopilot = true; g.paused = false; w.setCam(CAM)
  // l'adaptation dynamique réagirait au rendu logiciel (lent) : on la fige pour mesurer le préréglage tel quel
  const s = w.settings; if (s) s.adaptive = false }, [process.env.SP || '2300', process.env.V || '45', process.env.CAM || 'chase'])
await p.waitForTimeout(+(process.env.WARM || 8000))
const N = +(process.env.FRAMES || 90)
const res = await p.evaluate(async N => {
  const w = window.__w11, g = w.game, r = w.ren, R = r.r, fv = w.fview
  R.info.autoReset = false
  const T = { advance: 0, field: 0, frame: 0, fview: 0, spray: 0 }, per = []
  const wrap = (o, k, key) => { const f = o[k]; o[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a) } finally { T[key] += performance.now() - t } }; return () => { o[k] = f } }
  const un = [wrap(g, 'advance', 'advance'), wrap(r, 'frame', 'frame'), wrap(r, 'sprayFrame', 'spray')]
  if (g.field) un.push(wrap(g.field, 'update', 'field'))
  if (fv) un.push(wrap(fv, 'update', 'fview'))
  const mem = () => performance.memory?.usedJSHeapSize ?? 0
  let alloc = 0, gcs = 0, last = mem(), calls = 0, tris = 0, maxCalls = 0
  for (let i = 0; i < N; i++) {
    R.info.reset(); for (const k in T) T[k] = 0
    await new Promise(res => requestAnimationFrame(() => res()))
    await new Promise(res => setTimeout(res, 0))
    const m = mem(); if (m >= last) alloc += m - last; else gcs++; last = m
    calls += R.info.render.calls; tris += R.info.render.triangles; maxCalls = Math.max(maxCalls, R.info.render.calls)
    per.push({ ...T })
  }
  R.info.autoReset = true; un.forEach(u => u())
  const avg = k => per.reduce((a, x) => a + x[k], 0) / per.length
  const p95 = k => { const a = per.map(x => x[k]).sort((x, y) => x - y); return a[Math.floor(a.length * 0.95)] }
  // recensement de la scène
  const texs = new Map(), geos = new Set(), mats = new Set(); let meshes = 0, vis = 0, inst = 0, instN = 0, casters = 0, sceneTris = 0, trans = 0
  const isVis = o => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true }
  r.scene.traverse(o => { if (!o.isMesh && !o.isPoints && !o.isLine) return; meshes++
    const v = isVis(o); if (!v) return; vis++
    if (o.isInstancedMesh) { inst++; instN += o.count }
    if (o.castShadow) casters++
    const gg = o.geometry; geos.add(gg)
    const idx = gg.index ? gg.index.count : gg.attributes.position?.count ?? 0; sceneTris += idx / 3 * (o.isInstancedMesh ? o.count : 1)
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) { if (!m) continue; mats.add(m); if (m.transparent) trans++
      for (const k in m) { const t = m[k]; if (t && t.isTexture && !texs.has(t.uuid)) texs.set(t.uuid, t) }
      if (m.uniforms) for (const k in m.uniforms) { const t = m.uniforms[k]?.value; if (t && t.isTexture && !texs.has(t.uuid)) texs.set(t.uuid, t) } } })
  let texBytes = 0, comp = 0, unc = 0, noMip = 0, big = []; const aniso = {}
  for (const t of texs.values()) { const im = t.image, W = im?.width ?? t.source?.data?.width ?? 0, H = im?.height ?? t.source?.data?.height ?? 0
    const c = !!t.isCompressedTexture, bpp = c ? 1 : 4, mip = c ? (t.mipmaps?.length > 1) : t.generateMipmaps; const B = W * H * bpp * (mip ? 1.33 : 1)
    texBytes += B; c ? comp++ : unc++; if (!mip && W * H > 65536) noMip++; aniso[t.anisotropy] = (aniso[t.anisotropy] || 0) + 1
    big.push([Math.round(B / 1024), W + 'x' + H, c ? 'ktx2' : 'rgba', (t.name || im?.src?.split('/').pop() || '').slice(0, 40)]) }
  big.sort((a, b) => b[0] - a[0])
  let geoBytes = 0; for (const gg of geos) { for (const k in gg.attributes) geoBytes += gg.attributes[k].array.byteLength; if (gg.index) geoBytes += gg.index.array.byteLength }
  const comp_ = r.composer; const passes = comp_ ? comp_.passes.map(x => (x.constructor?.name || '?') + (x.enabled ? '' : '(off)')) : []
  return { q: r.q.name, scale: r.scale, fx: r.fxLevel, pxRatio: R.getPixelRatio(), size: [R.domElement.width, R.domElement.height],
    calls: +(calls / N).toFixed(0), maxCalls, tris: Math.round(tris / N), programs: R.info.programs?.length, memInfo: R.info.memory,
    cpuMs: { advance: +avg('advance').toFixed(2), field: +avg('field').toFixed(2), frame: +avg('frame').toFixed(2), fview: +avg('fview').toFixed(2), spray: +avg('spray').toFixed(2), frameP95: +p95('frame').toFixed(2), advanceP95: +p95('advance').toFixed(2) },
    heapMB: +(mem() / 1048576).toFixed(1), allocKBperFrame: +(alloc / N / 1024).toFixed(1), gcs,
    scene: { meshes, visible: vis, instanced: inst, instances: instN, casters, transparentMats: trans, materials: mats.size, geometries: geos.size, sceneTris: Math.round(sceneTris), geoMB: +(geoBytes / 1048576).toFixed(1) },
    textures: { n: texs.size, compressed: comp, uncompressed: unc, noMipBig: noMip, estMB: +(texBytes / 1048576).toFixed(1), anisotropy: aniso, top: big.slice(0, 12) },
    shadow: { map: r.sun?.shadow?.mapSize?.x, cam: r.sun?.shadow?.camera ? [r.sun.shadow.camera.left, r.sun.shadow.camera.right, r.sun.shadow.camera.far] : null, autoUpdate: R.shadowMap.autoUpdate, type: R.shadowMap.type },
    passes, aiCars: g.field?.cars?.length, hybridMax: g.field?.hybridMax }
}, N)
res.circuit = process.env.CIRCUIT || 'spa'; res.tag = process.env.TAG || ''; res.errors = logs.slice(0, 8)
fs.writeFileSync(out, JSON.stringify(res, null, 1)); console.log(JSON.stringify({ c: res.circuit, calls: res.calls, tris: res.tris, cpu: res.cpuMs, alloc: res.allocKBperFrame, tex: res.textures.estMB, q: res.q }))
if (png) await p.screenshot({ path: png, timeout: 200000 })
await b.close()
