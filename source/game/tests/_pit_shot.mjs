// Contrôle des stands (muret, perchoirs, bandeaux, panneau) : 2 vues (large + rapprochée) et mesures par perchoir.
// usage : CIRCUIT=monza node tests/_pit_shot.mjs <prefixe_sortie>  → <prefixe>_large.png, <prefixe>_proche.png ; W = attente (ms)
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5200/', out = process.argv[2]
fs.mkdirSync(out.replace(/[^/]+$/, ''), { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage()
await p.goto(base + '?q=medium&circuit=' + (process.env.CIRCUIT || 'spa') + (process.env.QS || '')); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
await p.click('#bootGo'); await p.waitForTimeout(800)
await p.evaluate(() => window.__w11.startQuick())
await p.waitForFunction(() => window.__w11.game.field && window.__w11.fview?.ready, null, { timeout: 200000 })
await p.waitForTimeout(4000)
const info = await p.evaluate(() => {
  const w = window.__w11, g = w.game, sc = w.ren.scene, T = g.track, seen = new Map()
  sc.traverse(o => { const m = /^pitwall_([a-z]+)$/.exec(o.name); if (m && m[1] !== 'stands' && !seen.has(m[1])) { const v = o.getWorldPosition(o.position.clone()); seen.set(m[1], v) } })
  const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: 0 }
  const per = [...seen].map(([t, v]) => { const s = T.sample(v.x, v.z, 0, { ...smp }); const [wl, wr] = T.walls(s.i, s.s); const pr = g.pit ? g.pit.probe(v.x, v.z) : null
    return { t, x: +v.x.toFixed(1), y: +v.y.toFixed(2), z: +v.z.toFixed(1), s: Math.round(s.s), d: +s.d.toFixed(2), h: +s.h.toFixed(2), wall: +(s.d > 0 ? wr : -wl).toFixed(2), pitLat: pr ? +pr.lat.toFixed(2) : null, pitDist: pr ? +pr.dist.toFixed(2) : null } })
  return { per, pitSide: g.pit ? Math.sign(g.pit.d[Math.floor(g.pit.n / 2)]) : 0 }
})
console.log('pit', JSON.stringify(info))
if (!info.per.length) { console.log('aucun perchoir'); await b.close(); process.exit(0) }
// voiture posée à hauteur des stands (chargement des tuiles), puis caméras imposées
await p.evaluate((per) => { const w = window.__w11, g = w.game, F = g.field; const s = per[Math.floor(per.length / 2)].s; F?.ctrl?.skipFormation?.(); if (F?.ctrl) F.ctrl.placePlayerRequest = false; g.autopilot = false; g.car.placeAt(s, 0, 0); g.snapshot?.(); F?.syncPlayer?.(g.car); g.paused = true; w.setCam('chase') }, info.per)
await p.waitForTimeout(6000)
console.log('murStats', JSON.stringify(await p.evaluate(() => window.__w11.ren.scene.getObjectByName('pit_dress')?.userData.pitWall ?? null)))
console.log('mur', JSON.stringify(await p.evaluate((per) => per.map(q => ({ t: q.t, ...(window.__w11.probePitWall?.(q.x, q.z) ?? {}) })), info.per)))
const pose = (kind) => p.evaluate(([per, kind]) => { const w = window.__w11, T = w.game.track, THREE_V = w.ren.cams.cam.position.constructor
  const P = per.slice().sort((a, b) => a.s - b.s), M = P[Math.floor(P.length / 2)], A = P[0], B = P[P.length - 1]
  const c = T.centre(M.s), side = Math.sign(M.d) || 1, nx = c.tz * side, nz = -c.tx * side   // vers la piste depuis le muret
  let ax = B.x - A.x, az = B.z - A.z; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al
  // vues depuis le côté stands, en enfilade le long du muret (on voit l'alignement, la voie rapide et la piste derrière)
  if (kind === 'large') { const cx = (A.x + B.x) / 2, cz = (A.z + B.z) / 2
    w.ren.cams.dbgPose = { p: new THREE_V(cx - ax * 50 - nx * 7, M.y + 8, cz - az * 50 - nz * 7), l: new THREE_V(cx + ax * 10 - nx * 2, M.y + 0.5, cz + az * 10 - nz * 2), fov: 55 } }
  else w.ren.cams.dbgPose = { p: new THREE_V(M.x - nx * 6 - ax * 11, M.y + 3.6, M.z - nz * 6 - az * 11), l: new THREE_V(M.x + ax * 5, M.y + 1, M.z + az * 5), fov: 55 }
}, [info.per, kind])
for (const k of ['large', 'proche']) { await pose(k); await p.waitForTimeout(+(process.env.W || 9000)); await p.screenshot({ path: `${out}_${k}.png`, timeout: 200000 }); console.log('ok', `${out}_${k}.png`) }
await b.close()
