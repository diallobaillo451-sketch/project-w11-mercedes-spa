// Test ciblé du menu et des caméras sur le build de prépublication combiné aux assets gh-pages.
// Usage: node tests/circuit-selector-smoke.mjs http://127.0.0.1:4177/
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const base = process.argv[2] || 'http://127.0.0.1:4177/'
const tracks = [
  { dir: 'track_montreal', title: 'Gilles-Villeneuve' },
  { dir: 'track_magnycours', title: 'Magny-Cours' },
  { dir: 'track', title: 'Spa-Francorchamps' },
  { dir: 'track_monza', title: 'Monza' },
  { dir: 'track_barcelona', title: 'Barcelone-Catalogne' },
  { dir: 'track_sepang', title: 'Sepang' },
  { dir: 'track_silverstone', title: 'Silverstone' },
  { dir: 'track_marina', title: 'Marina Bay' },
  { dir: 'track_redbull', title: 'Red Bull Ring' },
  { dir: 'track_bahrain', title: 'Bahreïn' },
  { dir: 'track_hungaroring', title: 'Hungaroring' },
  { dir: 'track_interlagos', title: 'Interlagos' },
  { dir: 'track_imola_2024', title: 'Imola' },
  { dir: 'track_albert_park_2018', title: 'Albert Park' },
  { dir: 'track_nurburgring', title: 'Nürburgring' },
  { dir: 'track_shanghai', title: 'Shanghai' },
  { dir: 'track_yas', title: 'Yas Marina' },
]
const selectableEvents = [
  ['Red Bull Ring', 'Autriche'], ['Red Bull Ring', 'Styrie'], ['Hungaroring', 'Hongrie'],
  ['Silverstone', 'Grande-Bretagne'], ['Silverstone', '70e anniversaire'], ['Barcelone-Catalogne', 'Espagne'],
  ['Spa-Francorchamps', 'Belgique'], ['Monza', 'Italie'], ['Imola', 'Émilie-Romagne'],
  ['Sakhir', 'Bahreïn'], ['Albert Park', 'Australie'], ['Interlagos', 'Brésil'],
  ['Marina Bay', 'Singapour'], ['Sepang', 'Malaisie'],
  ['Nürburgring', 'Eifel'], ['Shanghai', 'Chine'],
  ['Gilles-Villeneuve','Canada'], ['Magny-Cours','France'],
  ['Yas Marina', 'Abou Dabi'],
]
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
const errors = []
page.on('pageerror', e => errors.push(String(e)))

const waitBoot = async () => page.waitForSelector('#bootGo:not([hidden])', { timeout: 240000 })
const enterMenu = async () => {
  await waitBoot()
  const screen = await page.evaluate(() => window.__w11?.screen)
  if (screen !== 'menu') await page.evaluate(() => document.querySelector('#bootGo')?.click())
  await page.waitForFunction(() => window.__w11?.screen === 'menu', null, { timeout: 15000 })
}
const openCircuitPicker = async () => {
  const row = page.locator('#menu .ap-page').last().locator('.pd-current')
  await row.click()
  await page.waitForFunction(() => {
    const active = document.querySelector('#menu .ap-page:last-child')
    const stack = active?.parentElement
    if (!active || !stack) return false
    const a = active.getBoundingClientRect(), s = stack.getBoundingClientRect()
    return Math.abs(a.left - s.left) < 2 && Math.abs(a.right - s.right) < 2
  }, null, { timeout: 10000 })
  await page.locator('#menu .ap-page').last().locator('.pd-track').first().waitFor({ state: 'visible' })
}
const choose = async (name, event, reload = true) => {
  const row = page.locator('#menu .ap-page').last().locator('.pd-track').filter({ hasText: name }).filter({ hasText: event }).first()
  await row.click()
  const confirm=page.locator('.pd-confirm button')
  if (reload) {
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }), confirm.click()])
  } else {
    await confirm.click()
    await page.waitForTimeout(100)
  }
}
const loadedState = async () => page.evaluate(() => ({
  title: document.title,
  circuit: new URL(location.href).searchParams.get('circuit'),
  profileCircuit: window.__w11?.settings?.profile?.circuit,
}))
const checkSurfaceFiles = async () => page.evaluate(async entries => Promise.all(entries.map(async ({ dir }) => {
  const [metaResponse, binResponse] = await Promise.all([fetch(`./${dir}/surface.json`), fetch(`./${dir}/surface.bin`)])
  if (!metaResponse.ok || !binResponse.ok) return { dir, ok: false, meta: metaResponse.status, bin: binResponse.status }
  const [meta, bytes] = await Promise.all([metaResponse.json(), binResponse.arrayBuffer()])
  return { dir, ok: bytes.byteLength === meta.N * meta.ND * 2, length: meta.length }
})), tracks)

try {
  await page.goto(`${base}?q=low&ktx=0&circuit=spa`)
  await waitBoot()
  const cam = await page.evaluate(() => {
    const w = window.__w11
    if (!w?.ren?.rig) return null
    const update = (mode) => {
      w.setCam(mode)
      w.ren.car.updateMatrixWorld(true)
      w.ren.cams.update(w.ren.car, w.ren.rig.eye, w.ren.rig.tcam, 90, 0.016, 0, 0)
      return w.ren.cams.cam.fov
    }
    return { tcamFovAt90ms: update('tcam'), cockpitFovAt90ms: update('cockpit') }
  })
  assert.ok(cam, 'La caméra et le rig doivent être disponibles après le chargement')
  assert.ok(cam.tcamFovAt90ms >= 62 && cam.tcamFovAt90ms <= 69, 'La T-cam reste dans sa plage dynamique')
  assert.equal(cam.cockpitFovAt90ms, 55, 'Le FOV cockpit reste modéré et s’élargit légèrement à vitesse élevée')

  await enterMenu()
  await openCircuitPicker()
  const rows = await page.locator('#menu .ap-page').last().locator('.pd-track').evaluateAll(nodes => nodes.map(node => ({ text: node.innerText, disabled: node.classList.contains('dis') })))
  const enabled = rows.filter(row => !row.disabled)
  assert.equal(enabled.length, selectableEvents.length, 'Les manches reliées aux 17 circuits livrés doivent être sélectionnables')
  for (const [name, event] of selectableEvents) {
    assert.ok(enabled.some(row => row.text.includes(name) && row.text.includes(event)), `Option active manquante: ${name} / ${event}`)
  }
  assert.equal(await page.locator('.pd-track .pd-map path').count(),selectableEvents.length)

  let surfaces = await checkSurfaceFiles()
  assert.ok(surfaces.every(result => result.ok), `Les fichiers physiques des 17 circuits doivent être présents: ${JSON.stringify(surfaces)}`)
  assert.ok(Math.abs(surfaces.find(result => result.dir === 'track_yas')?.length - 5281) < 0.01, 'La grille Yas mesure 5 281 m')

  await choose('Red Bull Ring', 'Autriche')
  await waitBoot()
  let state = await loadedState()
  assert.equal(state.circuit, 'redbull')
  assert.equal(state.profileCircuit, 'aut')
  assert.ok(state.title.includes('Red Bull Ring'))

  await enterMenu()
  await openCircuitPicker()
  await choose('Red Bull Ring', 'Styrie', false)
  state = await loadedState()
  assert.equal(state.circuit, 'redbull', 'L’alias Styrian GP conserve la piste Red Bull Ring sans rechargement')
  assert.equal(state.profileCircuit, 'sty', 'Le choix de la manche Styrie est mémorisé')

  await openCircuitPicker()
  await choose('Silverstone', '70e anniversaire')
  await waitBoot()
  state = await loadedState()
  assert.equal(state.circuit, 'silverstone')
  assert.equal(state.profileCircuit, '70a')
  assert.ok(state.title.includes('Silverstone'))

  await enterMenu()
  await openCircuitPicker()
  await choose('Monza', 'Italie')
  await waitBoot()
  state = await loadedState()
  assert.equal(state.circuit, 'monza')
  assert.equal(state.profileCircuit, 'ita')
  assert.ok(state.title.includes('Monza'))

  await enterMenu()
  await openCircuitPicker()
  await choose('Spa-Francorchamps', 'Belgique')
  await waitBoot()
  state = await loadedState()
  assert.equal(state.circuit, 'spa')
  assert.equal(state.profileCircuit, 'bel')
  assert.ok(state.title.includes('Spa-Francorchamps'))
  surfaces = await checkSurfaceFiles()
  assert.ok(surfaces.every(result => result.ok), 'Les 17 fichiers de surface restent accessibles après les changements')

  await enterMenu()
  await openCircuitPicker()
  await choose('Nürburgring', 'Eifel')
  await waitBoot()
  state = await loadedState()
  assert.equal(state.circuit, 'nurburgring')
  assert.equal(state.profileCircuit, 'eif')
  assert.ok(state.title.includes('Nürburgring'))

  await enterMenu()
  await openCircuitPicker()
  await choose('Shanghai', 'Chine')
  await waitBoot()
  state = await loadedState()
  assert.equal(state.circuit, 'shanghai')
  assert.equal(state.profileCircuit, 'chn')
  assert.ok(state.title.includes('Shanghai'))
  await enterMenu()
  await openCircuitPicker()
  await choose('Yas Marina', 'Abou Dabi')
  await waitBoot()
  state = await loadedState()
  assert.equal(state.circuit, 'yas')
  assert.equal(state.profileCircuit, 'abu')
  assert.ok(state.title.includes('Yas Marina'))
  surfaces = await checkSurfaceFiles()
  assert.ok(surfaces.every(result => result.ok), 'Les 17 pistes restent chargeables après sélection Eifel, Chine et Abou Dabi')
  assert.equal(errors.length, 0, `Aucune erreur JavaScript ou console: ${errors.join(' | ')}`)
  console.log(JSON.stringify({ base, camera: cam, activeMenuRows: enabled.length, assetSurfaces: surfaces.length, switches: ['Spa → Red Bull Ring', 'Red Bull Ring/Styrie → Silverstone/70e', 'Silverstone → Monza', 'Monza → Spa', 'Spa → Nürburgring/Eifel', 'Nürburgring → Shanghai/Chine', 'Shanghai → Yas Marina/Abou Dabi'], errors }, null, 2))
} finally {
  await browser.close()
}
