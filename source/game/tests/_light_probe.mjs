// Sonde : position du feu de pluie (matériau 2020_light) dans le repère de la voiture joueur et d'une IA, origine des modèles
import { chromium } from '@playwright/test'
const url = process.env.BASE ?? 'http://127.0.0.1:5200/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const p = await (await b.newContext({ viewport: { width: 640, height: 300 } })).newPage()
await p.goto(url + '?q=medium'); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick()); await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 300000 }); await p.waitForTimeout(2000)
console.log(JSON.stringify(await p.evaluate(() => {
  const w = window.__w11, res = {}
  const probe = (root, key) => { root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(); const L = []
    root.traverse(o => { if (!o.isMesh) return; const ms = [o.material].flat(); if (!ms.some(m => /2020_light|light/i.test(m?.name ?? ''))) return
      o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).applyMatrix4(inv); L.push({ n: o.name, mat: ms.map(m => m.name).join('|'), min: bb.min.toArray().map(x => +x.toFixed(3)), max: bb.max.toArray().map(x => +x.toFixed(3)) }) })
    res[key] = L }
  probe(w.ren.car, 'joueur')
  const c = w.game.car; res.joueurCG = { y: c.pos[1], objY: w.ren.car.position.y }
  const v = w.fview.views[0]; probe(v.obj, 'ia'); res.iaY = { wy: v.r.wy, objY: v.obj.position.y }
  return res
})))
await b.close()
