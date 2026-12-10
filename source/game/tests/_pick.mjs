// capture + « pick » : quel objet de la scène est sous le pixel (PX,PY) ? SP=s, D=décalage, CAM ; rayon calculé à la main (Möller–Trumbore sur tous les triangles)
import { chromium } from '@playwright/test'
const base = process.env.BASE || 'http://127.0.0.1:5202/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage()
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'interlagos')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo', { timeout: 180000 }); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 300000 })
await p.evaluate(() => { const F = window.__w11.game.field; if (F?.ctrl) { F.ctrl.skipFormation(); F.ctrl.go() } })
await p.evaluate(([cam, SP, D]) => { const w = window.__w11, g = w.game; g.autopilot = false; const F = g.field; if (F?.ctrl) F.ctrl.placePlayerRequest = false; g.car.placeAt(+SP, +D, 0); g.snapshot?.(); F?.syncPlayer?.(g.car); g.paused = true; w.setCam(cam) }, [process.env.CAM || 'chase', process.env.SP, process.env.D || '0'])
await p.waitForTimeout(4000)
await p.screenshot({ path: process.env.OUT || '/tmp/pick.png', timeout: 240000 })
const pts = (process.env.PX || '68,200').split(';').map(s => s.split(',').map(Number))
const r = await p.evaluate((pts) => { const w = window.__w11, ren = w.ren, cam = ren.cams.cam, scene = ren.scene; cam.updateMatrixWorld(true); scene.updateMatrixWorld(true)
  const e = cam.matrixWorld.elements, pi = cam.projectionMatrixInverse.elements, res = []
  const mul = (m, x, y, z, wv) => [m[0] * x + m[4] * y + m[8] * z + m[12] * wv, m[1] * x + m[5] * y + m[9] * z + m[13] * wv, m[2] * x + m[6] * y + m[10] * z + m[14] * wv, m[3] * x + m[7] * y + m[11] * z + m[15] * wv]
  for (const [px, py] of pts) { const nx = px / 844 * 2 - 1, ny = -(py / 390 * 2 - 1); let q = mul(pi, nx, ny, 1, 1); q = [q[0] / q[3], q[1] / q[3], q[2] / q[3]]; const wq = mul(e, q[0], q[1], q[2], 1)
    const O = [e[12], e[13], e[14]]; let D = [wq[0] - O[0], wq[1] - O[1], wq[2] - O[2]]; const L = Math.hypot(...D); D = D.map(v => v / L)
    let best = { t: 1e9 }
    scene.traverse(o => { if (!o.isMesh || !o.visible || !o.geometry || o.isInstancedMesh || o.isSkinnedMesh) return; const pos = o.geometry.attributes.position, idx = o.geometry.index, m = o.matrixWorld.elements; if (!pos) return; const cnt = idx ? idx.count : pos.count
      const W = i => { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]] }
      for (let t = 0; t < cnt; t += 3) { const A = W(idx ? idx.getX(t) : t), B = W(idx ? idx.getX(t + 1) : t + 1), C = W(idx ? idx.getX(t + 2) : t + 2)
        const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], h = [D[1] * e2[2] - D[2] * e2[1], D[2] * e2[0] - D[0] * e2[2], D[0] * e2[1] - D[1] * e2[0]], a = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]
        if (Math.abs(a) < 1e-9) continue; const f = 1 / a, sv = [O[0] - A[0], O[1] - A[1], O[2] - A[2]], u = f * (sv[0] * h[0] + sv[1] * h[1] + sv[2] * h[2]); if (u < 0 || u > 1) continue
        const qv = [sv[1] * e1[2] - sv[2] * e1[1], sv[2] * e1[0] - sv[0] * e1[2], sv[0] * e1[1] - sv[1] * e1[0]], v = f * (D[0] * qv[0] + D[1] * qv[1] + D[2] * qv[2]); if (v < 0 || u + v > 1) continue
        const tt = f * (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]); if (tt > 0.5 && tt < best.t) best = { t: tt, name: o.name, parent: o.parent?.name, mat: o.material?.name, pt: [O[0] + D[0] * tt, O[1] + D[1] * tt, O[2] + D[2] * tt].map(v => +v.toFixed(1)) } } })
    const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }; if (best.pt) { w.game.track.sample(best.pt[0], best.pt[2], -1, smp); best.s = +smp.s.toFixed(0); best.d = +smp.d.toFixed(1); best.h = +(best.pt[1] - smp.h).toFixed(2) }
    res.push({ px, py, ...best }) }
  return res }, pts)
console.log(JSON.stringify(r, null, 0).replace(/},/g, '},\n'))
await b.close()
