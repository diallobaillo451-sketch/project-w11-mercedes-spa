// Run Vite with --mode production to test the complete 17-track catalogue.
import {chromium} from '@playwright/test'
import assert from 'node:assert/strict'
const base=process.argv[2]||'http://127.0.0.1:5199/'
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
try {
 for(const [width,height] of [[667,375],[844,390],[1440,810]]){
  const p=await browser.newPage({viewport:{width,height},hasTouch:true,reducedMotion:'reduce'})
  const errors=[]
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(String(e)))
  const url=base+'paddock-test.html'
  await p.route(url,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><div id="menu"></div><div id="panel" class="screen" hidden><div class="glass card wide"><div class="phead">Options</div><div id="panelBody" class="pbody"></div></div></div>'}))
  await p.goto(url)
  await p.evaluate(async()=>{
    for(const file of ['style','apple','apple8','visor','noblur','paddock'])await import('/src/ui/'+file+'.css')
    const {Menu,defaultProfile}=await import('/src/ui/menu.ts')
    const {optionsPanel}=await import('/src/ui/panels.ts')
    const {loadSettings}=await import('/src/ui/settings.ts')
    const profile=window.profile=defaultProfile()
    window.choices=[]
    new Menu(document.querySelector('#menu'),{
      profile,weather:'dry',damage:'real',save(){},setCar(){},setDriver(){},shot(){},bestLap(){},careerLabel(){},weekendInProgress(){},
      selectCircuit(id,resume){window.choices.push([id,resume]);return false},
      startQuick(){window.started=true},
      openPanel(){document.querySelector("#menu").hidden=true;document.querySelector('#panel').hidden=false;optionsPanel(document.querySelector('#panelBody'),loadSettings(),()=>{},{gyroState:()=>''})}
    })
  })
  const tap=s=>p.locator(s).first().tap({timeout:5000})
  await tap('.pd-tile.race')
  assert.equal(await p.locator('button.pd-driver').count(),20)
  await tap('button[aria-label="Charles Leclerc"]')
  await tap('.ap-foot button')
  assert.equal(await p.locator('.pd-track .pd-map path').count(),19)
  assert.equal(await p.locator('.pd-track img').evaluateAll(nodes=>new Set(nodes.map(x=>x.src)).size),17)
  await p.getByRole('button',{name:'Amériques',exact:true}).tap()
  assert.equal(await p.locator('.pd-track').count(),2)
  await tap('.pd-track')
  assert.deepEqual(await p.evaluate(()=>window.choices),[])
  await tap('.pd-confirm button')
  assert.deepEqual(await p.evaluate(()=>window.choices),[['can',true]])
  assert.equal(await p.locator('.pd-team[aria-pressed=true]').innerText(),'Ferrari')
  await tap('.pd-cars>.lit')
  await tap('.ap-foot button')
  assert.equal(await p.evaluate(()=>window.started),true)
  for(let n=0;n<4;n++)await tap('.ap-nav .back')
  await tap('.pd-dock button:nth-child(5)')
  let count=0
  for(const tab of await p.locator('.pd-settings button').all()){
    await tab.tap()
    count+=await p.locator('#panelBody .f').count()
  }
  assert.equal(count,27)
  assert.deepEqual(errors,[])
  console.log(width,height,'OK')
  await p.close()
 }
} finally {await browser.close()}
