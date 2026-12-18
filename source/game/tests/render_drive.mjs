import { chromium } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

// Run against either release with the same assets. No user storage is reused.
const base = process.env.BASE ?? 'http://127.0.0.1:4199/'
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: process.env.SOFTWARE_GL === '1' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
})
try {
  const size = { width: Number(process.env.WIDTH ?? 844), height: Number(process.env.HEIGHT ?? 390) }
  for (const circuit of (process.env.CIRCUITS ?? 'spa').split(',')) {
    const page = await browser.newPage({ viewport: size, serviceWorkers: 'block' })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (/Shader Error|VALIDATE_STATUS|GL_INVALID|CONTEXT_LOST/.test(m.text())) errors.push(m.text()) })
    try {
      const url = new URL(base)
      url.search = new URLSearchParams({ q: process.env.QUALITY ?? 'low', circuit, auto: 'timetrial', wx: 'fixed' })
      await page.goto(url.href, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => window.__w11?.screen === 'drive', null, { timeout: 240000 })
      console.log(circuit, 'ready')
      await page.evaluate(distance => {
        const w = window.__w11
        w.game.paused = true
        w.game.car.placeAt(distance, 0, 0)
        w.game.snapshot()
        w.setCam('tcam')
        w.ren.setScale(1)
      }, Number(process.env.DISTANCE ?? 95))
      for (const weather of (process.env.WEATHER ?? 'dry,rain').split(',')) {
        const sample = await page.evaluate(async ({ weather, frames, warmup }) => {
          const w = window.__w11, ren = w.ren, gl = ren.r.getContext()
          w.game.setWeather(weather)
          const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
          const debug = gl.getExtension('WEBGL_debug_renderer_info')
          const original = ren.frame
          const cpu = [], intervals = [], gpu = [], pending = []
          let last = 0, draws = 0, triangles = 0, count = 0
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => { ren.frame = original; reject(new Error('rendered '+count+' frames on '+w.screen+' at '+gl.drawingBufferWidth+' x '+gl.drawingBufferHeight)) }, 360000)
            ren.frame = function (...args) {
              const start = performance.now()
              const measured = count >= warmup
              const disjoint = ext && gl.getParameter(ext.GPU_DISJOINT_EXT)
              if (disjoint) for (const q of pending.splice(0)) gl.deleteQuery(q)
              while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
                const q = pending.shift()
                gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
                gl.deleteQuery(q)
              }
              const q = measured && ext && !disjoint && pending.length < 3 ? gl.createQuery() : null
              if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
              try { original.apply(this, args) }
              finally { if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q) } }
              if (measured) {
                cpu.push(performance.now()-start)
                intervals.push(start-last)
                draws += ren.r.info.render.calls
                triangles += ren.r.info.render.triangles
              }
              last = start
              if (++count >= warmup + frames) {
                clearTimeout(timeout); ren.frame = original
                for (const q of pending) gl.deleteQuery(q)
                resolve()
              }
            }
          })
          const percentile = (values, fraction) => values.length ? [...values].sort((a,b) => a-b)[Math.ceil(values.length*fraction)-1] : null
          return {
            backend: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
            size: [gl.drawingBufferWidth,gl.drawingBufferHeight], tiles: ren.tiles.loaded.size,
            frames, fps: 1000*frames/intervals.reduce((a,b)=>a+b,0),
            frameP95: percentile(intervals,.95), frameP99: percentile(intervals,.99),
            submitMedianMs: percentile(cpu,.5), gpuMedianMs: percentile(gpu,.5), gpuSamples: gpu.length,
            meanDraws: draws/frames, meanTriangles: triangles/frames, estimatedBytes: ren.gpuEstimate().total,
          }
        }, { weather, frames: Number(process.env.FRAMES ?? 90), warmup: Number(process.env.WARMUP ?? 12) })
        console.log(JSON.stringify({ circuit, weather, ...sample, errors }))
        if (process.env.SHOTS) {
          await mkdir(process.env.SHOTS, { recursive: true })
          await page.screenshot({ path: join(process.env.SHOTS, circuit+'-'+weather+'.png'), timeout: 120000 })
        }
      }
      if (errors.length) process.exitCode = 1
    } catch (e) { console.error(circuit, String(e), errors); process.exitCode = 1 }
    finally { await page.context().close() }
  }
} finally { await browser.close() }
