// Captures de nuit de Marina Bay (rendu logiciel, Chromium headless) : node tests/marina_look.mjs <nom> "<query>" <T secondes> <cam1,cam2,...>
// ex. node tests/marina_look.mjs avant "q=medium&circuit=marina" 14 chase,tv   → /tmp/shots/<nom>_<cam>.png
// Variables : BASE (url du serveur, défaut http://127.0.0.1:5199/) · OUT (dossier) · CHROME (binaire) · W, H (taille)
//   S=<s en m> [D=<décalage m>] : place la voiture à cette abscisse de piste ; ORBIT="lacet,hauteur,distance" avec la caméra « free » (ex. S=467 ORBIT="0,0.5,11")
// Réglages d'éclairage testables dans l'URL : ?sun= ?hemi= ?env= ?exp= ?sat= ?con= · ?nl=0 (sans carte de lumière) · ?nlk= ?nllo= ?nlhi= ?kw= ?lop= ?nld=
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.BASE || 'http://127.0.0.1:5199/', OUT = process.env.OUT || '/tmp/shots/'
fs.mkdirSync(OUT, { recursive: true })
const [name, qs = 'q=medium&circuit=marina', T = '14', cams = 'chase,tv'] = process.argv.slice(2)
const exe = process.env.CHROME || '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'
const b = await chromium.launch({ executablePath: exe, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await b.newContext({ viewport: { width: Number(process.env.W || 1280), height: Number(process.env.H || 600) } }); const p = await ctx.newPage()
p.on('pageerror', e => console.log('PAGEERR', String(e))); p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)) })
const t0 = Date.now(); await p.goto(base + '?' + qs); await p.waitForSelector('#bootGo:not([hidden])', { timeout: 300000 })
console.log('chargé en', ((Date.now() - t0) / 1000).toFixed(1), 's')
await p.click('#bootGo'); await p.waitForTimeout(600); await p.evaluate(() => window.__w11.startSession('demo')); await p.waitForTimeout(300)
await p.evaluate(T => { const w = window.__w11; w.game.paused = false; for (let i = 0; i < T * 50; i++) w.game.advance(0.02); w.game.paused = true }, Number(T))
if (process.env.S) await p.evaluate(([S, D]) => { const g = window.__w11.game; g.paused = true; g.car.placeAt(Number(S), Number(D || 0), 0, 0); g.snapshot?.(); for (let i = 0; i < 5; i++) g.advance(0.02) }, [process.env.S, process.env.D])
await p.waitForFunction(() => window.__w11.ren.tiles.loaded.size >= 6, null, { timeout: 120000, polling: 500 }).catch(() => {})
for (const cam of (process.env.JOBS ? [] : cams.split(','))) {
  await p.evaluate(([c, o]) => { window.__w11.setCam(c); if (o) { const k = window.__w11.ren.cams, [y, pt, d] = o.split(',').map(Number); k.orbitYaw = y; k.orbitPitch = pt; k.orbitDist = d } }, [cam, process.env.ORBIT || '']); await p.waitForTimeout(3000)
  await p.evaluate(() => document.querySelectorAll('#hud,.hud,#touch,#controls').forEach(e => e.style.visibility = 'hidden'))
  await p.screenshot({ path: `${OUT}${name}_${cam}.png`, timeout: 200000 }); console.log('ok', `${name}_${cam}.png`)
}
// plusieurs vues dans la même session : JOBS="S:lacet,hauteur,distance;S:lacet,hauteur,distance;…" (caméra « free » ; images <nom>_<i>.png)
if (process.env.JOBS) {
  await p.evaluate(() => window.__w11.setCam('free')); let i = 0
  for (const j of process.env.JOBS.split(';')) {
    const [S, o] = j.split(':'), [y, pt, d] = o.split(',').map(Number)
    await p.evaluate(([S, y, pt, d]) => { const w = window.__w11, g = w.game; g.paused = true; g.car.placeAt(Number(S), 0, 0, 0); g.snapshot?.(); for (let k = 0; k < 5; k++) g.advance(0.02); const c = w.ren.cams; c.orbitYaw = y; c.orbitPitch = pt; c.orbitDist = d }, [S, y, pt, d])
    await p.waitForTimeout(3500)
    await p.evaluate(() => { const cv = document.querySelector('canvas'); document.querySelectorAll('body *').forEach(e => { if (e === cv || e.contains(cv) || cv.contains(e)) return; const ps = getComputedStyle(e).position; if (ps === 'fixed' || ps === 'absolute') e.style.visibility = 'hidden' }) })
    await p.screenshot({ path: `${OUT}${name}_${i}.png`, timeout: 200000 }); console.log('ok', `${name}_${i}.png (S=${S})`); i++
  }
}
await b.close()
