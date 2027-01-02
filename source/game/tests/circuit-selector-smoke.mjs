// Test ciblé du menu et des caméras sur le build de prépublication combiné aux assets gh-pages.
// Usage: node tests/circuit-selector-smoke.mjs http://127.0.0.1:4177/
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const base = process.argv[2] || 'http://127.0.0.1:4177/'
const tracks = [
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
  { dir: 'track_montreal', title: 'Gilles-Villeneuve' },
  { dir: 'track_magnycours', title: 'Magny-Cours' },
  { dir: 'track_yas', title: 'Yas Marina' },
]
const selectableEvents = [
  ['Red Bull Ring', 'Autriche'], ['Red Bull Ring', 'Styrie'], ['Hungaroring', 'Hongrie'],
  ['Silverstone', 'Grande-Bretagne'], ['Silverstone', '70e anniversaire'], ['Barcelone-Catalogne', 'Espagne'],
  ['Spa-Francorchamps', 'Belgique'], ['Monza', 'Italie'], ['Imola', 'Émilie-Romagne'],
  ['Sakhir', 'Bahreïn'], ['Albert Park', 'Australie'], ['Interlagos', 'Brésil'],
  ['Marina Bay', 'Singapour'], ['Sepang', 'Malaisie'],
  ['Nürburgring', 'Eifel'], ['Shanghai', 'Chine'],
  ['Yas Marina', 'Abou Dabi'], ['Magny-Cours','France'], ['Gilles-Villeneuve','Canada'],
]
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
const errors = []
page.on('pageerror', e => errors.push(String(e)))

const waitBoot = async () => {
  await page.waitForFunction(()=>window.__w11 && (window.__w11.screen==='boot'
    ? !document.getElementById('bootGo').hidden
    : document.getElementById('boot').hidden),null,{timeout:240000})
}
const enterMenu = async () => {
  await waitBoot()
  if (await page.evaluate(()=>window.__w11.screen==='boot')) await page.locator('#bootGo').click()
  await page.waitForFunction(()=>window.__w11.screen==='menu')
}
const openCircuitPicker = async () => {
  if(!await page.locator('#menu[data-page=circuit]').count())
    await page.locator('#menu .ap-top').getByRole('button',{name:'Circuits'}).click({timeout:90000})
  await page.locator('#menu .mapRow61').first().waitFor({state:'visible'})
}
const choose = async (name,event,switchTrack=true) => {
  const row=page.locator('#menu .mapRow61').filter({hasText:name}).filter({hasText:event}).first()
  await page.evaluate(()=>{window.previousTrack=window.__w11.ren.circuit.id})
  await row.click({timeout:90000})
  await page.waitForFunction(change=>document.getElementById('boot').hidden && !!window.previousTrack &&
    (window.__w11.ren.circuit.id!==window.previousTrack)===change,switchTrack,{timeout:240000})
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
  await page.goto(`${base}?q=low&circuit=spa`)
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
    return { fx: w.ren.cams.tcamFx, tcamFovAt90ms: update('tcam'), cockpitFovAt90ms: update('cockpit') }
  })
  assert.ok(cam, 'La caméra et le rig doivent être disponibles après le chargement')
  const u=(90-23)/(91-23)
  assert.ok(Math.abs(cam.tcamFovAt90ms-(62+7*cam.fx*u*u*(3-2*u)))<1e-5,'T-cam dynamique à 90 m/s')
  assert.equal(cam.cockpitFovAt90ms, 55, 'Le FOV cockpit reste modéré et s’élargit légèrement à vitesse élevée')

  await enterMenu()
  await openCircuitPicker()
  const rows = await page.locator('#menu .ap-page').last().locator('.mapRow61').evaluateAll(nodes => nodes.map(node => ({ text: node.innerText, disabled: node.classList.contains('dis') })))
  const enabled = rows.filter(row => !row.disabled)
  assert.equal(enabled.length, selectableEvents.length, 'Les manches reliées aux 17 circuits livrés doivent être sélectionnables')
  for (const [name, event] of selectableEvents) {
    assert.ok(enabled.some(row => row.text.includes(name) && row.text.includes(event)), `Option active manquante: ${name} / ${event}`)
  }
  assert.equal(await page.locator('.mapRow61 .layout-map').count(),enabled.length)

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
