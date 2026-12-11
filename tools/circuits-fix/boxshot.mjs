// circuits-fix : case du joueur vue de dessus (essais) — position par rapport à la façade du garage
import { chromium } from '/workspace/f1-game/repo/source/game/node_modules/@playwright/test/index.mjs'
const [base, circ, out = '/workspace/f1-game-shots/cf/cases', team = ''] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
const errs = []; p.on('pageerror', e => errs.push('PE ' + String(e.stack || e).slice(0, 300)))
await p.goto(base + `?q=medium&circuit=${circ}`); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 400000 })
await p.click('#bootGo'); await p.waitForTimeout(800)
await p.evaluate(() => { window.__w11.startWeekend(true); window.__w11.startSession('practice', true) })
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 300000 })
await p.waitForTimeout(10000)
for (const [k, up, side, back] of [['dessus', 9, 1, 0.1], ['biais', 4, -9, 7]]) {
  const info = await p.evaluate(([up, side, back]) => { const w = window.__w11, g = w.game, c = g.car, V = w.ren.cams.cam.position.constructor
    const x = c.pos[0], y = c.pos[1], z = c.pos[2], q = g.pit.probe(x, z); let i = 0; const P = g.pit; while (i < P.n - 2 && P.cum[i + 1] < q.p) i++
    const tx = P.x[i + 2] - P.x[i], tz = P.z[i + 2] - P.z[i], tl = Math.hypot(tx, tz), ux = tx / tl, uz = tz / tl
    const c0 = g.track.centre(P.s[i]); let nx = P.x[i] - c0.x, nz = P.z[i] - c0.z; const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl
    w.ren.cams.dbgPose = { p: new V(x + nx * side - ux * back, y + up, z + nz * side - uz * back), l: new V(x + nx * 1.5, y, z + nz * 1.5), fov: 60 }
    return { lat: +q.lat.toFixed(2), p: +q.p.toFixed(1) } }, [up, side, back])
  await p.waitForTimeout(3500); await p.screenshot({ path: `${out}/${circ}_case_${k}.png`, timeout: 120000 }); console.log(circ, k, JSON.stringify(info))
}
console.log('errs', errs.length, JSON.stringify(errs.slice(0, 3))); await b.close()
