// Run against a local dist served with the real circuit and car assets.
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const [, , url, target, quality = 'low'] = process.argv
if (!url || !target) throw new Error('node tests/night-capture.mjs URL OUTPUT_DIR [low|medium]')
await mkdir(target, {recursive:true})
for (const circuit of ['yas', 'marina']) {
  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    args: process.env.SOFTWARE ? ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] : []
  })
  try {
    const p = await b.newPage({ viewport:{width:760,height:360}, userAgent:'iPhone' })
    const errors = []
    p.on('pageerror', e => errors.push(e.message))
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    p.setDefaultTimeout(240000)
    const page = new URL(url)
    page.searchParams.set('q', quality)
    page.searchParams.set('circuit', circuit)
    await p.goto(page.href, {waitUntil:'domcontentloaded'})
    await p.waitForFunction(() => !!window.__w11)
    await p.evaluate(() => {
      document.getElementById('bootGo').click()
      __w11.startQuick()
      __w11.setCam('tcam')
    })
    await p.waitForFunction(() => !!__w11.game.field && __w11.ren.cams.mode === 'tcam')
    if (circuit === 'marina') await p.waitForFunction(() => __w11.ren.tiles.loaded.has('t00'))
    await p.waitForTimeout(900)
    const state = await p.evaluate(() => {
      const g = __w11.ren
      window.captureCamera = g.cams.cam.clone()
      window.requestAnimationFrame = () => 0
      return {id:g.circuit.id, quality:g.q.name, lamps:g.night?.n, tiles:[...g.tiles.loaded]}
    })
    console.log(state)
    if (state.id !== circuit || state.quality !== quality) throw new Error('Unexpected circuit or quality')
    if (process.env.CHECK_BOUNDS) {
      const results = await p.evaluate(() => {
        const g = __w11.ren, r = g.r, v = g.trackVisibility
        v.prepare(g.track, Infinity)
        return [0,.9,-.9].map(angle => {
          const c = window.captureCamera.clone()
          c.rotateY(angle)
          const draw = () => {
            r.info.reset()
            r.render(g.scene, c)
            return { calls:r.info.render.calls, triangles:r.info.render.triangles, png:r.domElement.toDataURL() }
          }
          const a = draw()
          v.begin(g.track,c)
          try {
            const b = draw()
            return { angle, calls:[a.calls,b.calls], triangles:[a.triangles,b.triangles], identical:a.png === b.png }
          } finally { v.end() }
        })
      })
      console.table(results)
      if (results.some(view => !view.identical)) throw new Error('Image changed with bounds enabled')
    }
    for (const mode of ['track','left','right']) {
      const {jpeg, stats} = await p.evaluate(mode => {
        const g = __w11.ren, r = g.r, c = window.captureCamera.clone()
        if (mode !== 'track') {
          c.position.y += 2
          c.rotateY(mode === 'left' ? .84 : -.84)
          c.rotateX(.21)
        }
        for (let i=0; i<48; i++) g.night?.update(g.car.position, c, g.canvas.height)
        r.info.reset()
        r.render(g.scene, c)
        return {
          jpeg:r.domElement.toDataURL('image/jpeg',.93).split(',')[1],
          stats:[r.info.render.calls,r.info.render.triangles,r.info.memory.textures]
        }
      }, mode)
      console.log(circuit, mode, stats)
      await writeFile(resolve(target, circuit+'-'+mode+'.jpg'), Buffer.from(jpeg,'base64'))
    }
    if (errors.length) throw new Error(errors.join('\n'))
  } finally { await b.close() }
}
