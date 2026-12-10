// Sonde de la caméra cockpit : boîtes du halo / casque, œil actuel, captures à plusieurs hauteurs d'œil
import { chromium } from '@playwright/test'
const url = process.env.BASE ?? 'http://127.0.0.1:5200/', OUT = process.env.OUT ?? '/workspace/w11-shots/fixes/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await b.newContext({ viewport: { width: 844, height: 390 } })
const p = await ctx.newPage()
await p.goto(url + (process.env.QS ?? '?q=medium')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(1000)
await p.evaluate(() => window.__w11.startQuick()); await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 300000 }); await p.waitForTimeout(3000)
const info = await p.evaluate(() => {
  const w = window.__w11, rig = w.ren.rig, root = rig.root, T = w.THREE ?? null
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert(), out = []
  root.traverse(o => { if (!o.isMesh || !/halo|helmet|visor|head|cockpit|steer|mirror/i.test(o.name)) return
    o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).applyMatrix4(inv)
    out.push({ n: o.name, min: bb.min.toArray().map(x => +x.toFixed(3)), max: bb.max.toArray().map(x => +x.toFixed(3)) }) })
  return { eye: rig.eye.toArray(), tcam: rig.tcam.toArray(), fov: w.ren.cams.cockpitFov, meshes: out }
})
console.log(JSON.stringify(info, null, 0))
await p.evaluate(() => window.__w11.setCam('cockpit'))
const ys = (process.env.YS ?? '').split(',').filter(Boolean).map(Number)
for (const y of [null, ...ys]) {
  if (y !== null) await p.evaluate(y => { window.__w11.ren.rig.eye.y = y }, y)
  await p.waitForTimeout(1500)
  await p.screenshot({ path: `${OUT}eye_${y === null ? 'actuel' : y.toFixed(3)}.png` })
}
await b.close()
