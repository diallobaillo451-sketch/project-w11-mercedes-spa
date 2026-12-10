// Visualiseur de scène (contrôle visuel d'un circuit converti, sans lancer le jeu) : Chromium headless + three.js, rendu logiciel SwiftShader.
//   npm i @sparticuz/chromium@131 puppeteer-core@23        (dans un dossier de travail ; aucun téléchargement hors npm)
//   node viewer.mjs <circuit> "<étiquette>=><paramètres>" …  → captures dans shots/<circuit>_<étiquette>.png
//   paramètres : view=top | ortho&s=<station>&r=<demi-hauteur m> | drv&s=<station>&h2=<hauteur m>&look=<m> | xz&x=&z=&r= | persp&x=&y=&z=&tx=&ty=&tz=  ; w, h, fov ; glb=/glb/<fichier> pour un GLB brut
// Le site à servir (dist du jeu + track_<c>/ + assets/<c>/) est cherché dans ../site ; ajuster SITE, VIEWER et THREE ci-dessous.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
import chromium from '@sparticuz/chromium'; import puppeteer from 'puppeteer-core'
const [name, ...views] = process.argv.slice(2)
const SITE = path.resolve(process.env.SITE ?? '../site'), VIEWER = path.resolve(import.meta.dirname), THREE = path.resolve(process.env.THREE ?? '../../game/node_modules/three')
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.webp': 'image/webp', '.png': 'image/png' }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]); let f
  if (u.startsWith('/three/')) f = path.join(THREE, u.slice(7)); else if (u === '/' || u === '/index.html') f = path.join(VIEWER, 'index.html'); else if (u.startsWith('/glb/')) f = path.join(process.env.GLB_DIR ?? '.', u.slice(5)); else f = path.join(SITE, u)
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('404'); return }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Content-Length': fs.statSync(f).size }); fs.createReadStream(f).pipe(res)
}); await new Promise(r => srv.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${srv.address().port}/`
const browser = await puppeteer.launch({ args: [...chromium.args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], executablePath: await chromium.executablePath(), headless: 'shell', protocolTimeout: 280000 })
fs.mkdirSync('shots', { recursive: true })
for (const v of views) {
  const [label, qs] = v.split('=>')
  const page = await browser.newPage(); const errs = []
  page.on('pageerror', e => errs.push(String(e).slice(0, 160))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)) })
  const t0 = Date.now()
  await page.goto(`${base}?dir=./assets/${name}/&track=./track_${name}/&${qs}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction('window.__done', { timeout: 200000, polling: 500 }).catch(() => console.log('pas terminé'))
  const d = await page.evaluate(() => window.__done)
  const el = await page.$('canvas'); await el.screenshot({ path: `shots/${name}_${label}.png` })
  console.log(label, JSON.stringify(d), ((Date.now() - t0) / 1000).toFixed(1) + 's', errs.slice(0, 3).join(' | '))
  await page.close()
}
await browser.close(); srv.close()
