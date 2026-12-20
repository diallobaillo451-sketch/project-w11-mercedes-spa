// Smoke test navigateur du menu carrière, sans dépendre du chargement 3D des pistes.
// Usage : démarrer Vite, puis node tests/career-menu-smoke.mjs http://127.0.0.1:5179/
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const base = process.argv[2] || 'http://127.0.0.1:5179/'
const data = JSON.parse(readFileSync(new URL('../src/data/drivers2020.json', import.meta.url), 'utf8'))
const career = {
  v: 2, driver: 'ham', round: 0, seed: 1234, difficulty: 85, results: [],
  points: Object.fromEntries(data.drivers.map(d => [d.id, 0])),
  constructors: Object.fromEntries(Object.keys(data.teams).map(id => [id, 0])),
}
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const page = await context.newPage()
try {
  await page.addInitScript(state => localStorage.setItem('w11.career.v2', JSON.stringify(state)), career)
  const harness = new URL('career-test-harness.html', base).toString()
  await page.route(harness, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body><div id="menu"></div></body></html>' }))
  await page.goto(harness)
  await page.evaluate(async () => {
    const { Menu, defaultProfile } = await import('/src/ui/menu.ts')
    const profile = defaultProfile()
    window.__careerProfileForTest = profile
    const host = {
      profile, weather: 'dry', damage: 'real', save() {}, setDriver() {}, selectCircuit() { return false }, setCar() {}, shot() {},
      startQuick() {}, startWeekend() {}, weekendInProgress() { return null }, startLegacy() {}, openPanel() {}, bestLap() { return null },
      careerLabel() { return null }, startCareer() {},
    }
    const menu = new Menu(document.querySelector('#menu'), host)
    menu.push('career')
  })
  const careerPage = page.locator('#menu .ap-page').last()
  const standings = await careerPage.evaluate(el => {
    const countAfter = label => {
      const h = [...el.querySelectorAll('.ap-h')].find(x => x.textContent?.trim() === label)
      return h?.nextElementSibling?.querySelectorAll('.ap-row').length ?? 0
    }
    return { drivers: countAfter('Pilotes'), teams: countAfter('Constructeurs'), text: el.innerText }
  })
  assert.equal(standings.drivers, 20, 'le classement affiche les 20 pilotes')
  assert.equal(standings.teams, 10, 'le classement affiche les 10 constructeurs')
  assert.ok(!standings.text.includes('Tu ne choisis pas la météo'), 'le texte météo demandé est retiré')
  assert.ok(!standings.text.includes('Points 2020 :'), 'l’ancien texte points/calendrier est retiré')
  const homeText = await page.locator('#menu .ap-page').first().evaluate(el => el.textContent || '')
  assert.ok(homeText.includes('météo au choix') && !homeText.includes('la météo n’est pas choisie'), 'l’accueil présente la météo comme un choix disponible')
  const board = page.locator('#championship')
  await careerPage.getByText('Voir le classement complet').click()
  assert.equal(await board.locator('.rankRow61 .team-mark svg').count(),20)
  await board.getByRole('button',{name:'Constructeurs'}).click()
  assert.equal(await board.locator('.rankRow61 .team-mark svg').count(),10)
  await board.getByRole('button',{name:'Fermer'}).click()
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('w11.career.v2'))),career)
  const weatherButtons = careerPage.locator('.ap-seg').last().locator('button')
  assert.deepEqual(await weatherButtons.allTextContents(), ['Variable', 'Sec', 'Humide', 'Pluie légère', 'Forte pluie', 'Déluge'], 'la carrière propose météo dynamique et presets fixes')
  assert.equal(await weatherButtons.first().evaluate(el => el.classList.contains('on')), true, 'la météo dynamique est sélectionnée par défaut')
  await weatherButtons.nth(1).click()
  assert.equal(await page.evaluate(() => window.__careerProfileForTest.careerWeather), 'dry', 'le choix fixe est enregistré dans le profil')
  await careerPage.locator('button.ap-btn', { hasText: 'Nouvelle carrière' }).click()
  assert.equal(await page.locator('#menu .ap-page').last().locator('.ap-row').count(), 10, 'l’écran équipe propose les 10 écuries')
  assert.equal(await page.locator('#menu .ap-foot .ap-btn').count(), 0, 'le choix d’équipe ne peut pas être contourné par Continuer')
  await page.locator('#menu .ap-page').last().locator('.ap-row').first().click()
  assert.equal(await page.locator('#menu .ap-page').last().locator('.ap-drv').count(), 2, 'l’écran pilote ne propose que les deux pilotes de l’équipe choisie')
  assert.match(await page.locator('#menu .ap-foot .ap-btn').innerText(), /Démarrer la carrière/)
  console.log(JSON.stringify({ ok: true, standings: { drivers: standings.drivers, teams: standings.teams }, teamChoices: 10, driversAfterTeamChoice: 2, oldCareerCopyRemoved: true }, null, 2))
} finally {
  await context.close()
  await browser.close()
}
