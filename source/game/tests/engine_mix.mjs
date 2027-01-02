// Run from source/game. AUDIO_ROOT points to a full Pages audio/engine tree
// if the checkout excludes binary audio. This test never contacts a server.
import { build } from 'vite'
import { chromium } from '@playwright/test'
import { resolve, sep } from 'node:path'
import assert from 'node:assert/strict'
const dir=resolve(process.env.AUDIO_ROOT ?? 'public/audio/engine')
const code=await build({configFile:false,logLevel:'error',build:{write:false,
  lib:{entry:'src/audio/audio.ts',name:'Engine',formats:['iife']}}})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined})
try{
  const page=await browser.newPage({serviceWorkers:'block'})
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
    const path=resolve(dir,url.pathname.replace(/^\/audio\/engine\//,''))
    return path.startsWith(dir+sep) ? route.fulfill({path}) : route.fulfill({status:404,body:''})
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({content:code[0].output.find(x=>x.type==='chunk').code})
  const result=await page.evaluate(async ()=>{
    const stats=[]
    for(const pu of ['mercedes','ferrari','honda','renault']){
      let seed=79
      Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
      const rate=44100,ctx=new OfflineAudioContext(2,rate*3,rate)
      const engine=new Engine.AudioEngine()
      await engine.usePU(pu)
      await engine.init(undefined,ctx)
      const f={rpm:10750,throttle:.95,speed:70,slip:0,kerb:0,gravel:0,scrape:0,impact:0,
        shift:0,gear:5,limiter:false,ers:.6,inside:true,pan:0,dist:1,radialV:0,cam:'tcam'}
      engine.update(f,.02)
      const schedule=[[.55,{shift:1,gear:6,rpm:9450}],[.62,{shift:0,rpm:10000}],
        [1.1,{kerb:.65,wet:.27,rain:12}],[1.6,{kerb:0,throttle:.08,brake:.6,shift:-1,gear:5,rpm:11300}],
        [1.72,{shift:0,cam:'cockpit'}],[2,{impact:.75}],[2.12,{impact:0,throttle:.94}]]
      for(const [t,change] of schedule)ctx.suspend(t).then(()=>{
        engine.update(Object.assign(f,change),.03)
        return ctx.resume()
      })
      const rendered=await ctx.startRendering()
      let peak=0,power=0,min=Infinity
      for(let channel=0;channel<2;channel++){
        const samples=rendered.getChannelData(channel)
        let block=0
        for(let i=0;i<samples.length;i++){
          const v=samples[i]
          peak=Math.max(peak,Math.abs(v));power+=v*v;block+=v*v
          if(i%4410===4409){min=Math.min(min,Math.sqrt(block/4410));block=0}
        }
      }
      stats.push({pu,loops:engine.on.length,peak,rms:Math.sqrt(power/(2*rendered.length)),min})
    }
    const e=new Engine.AudioEngine()
    const ctx=new OfflineAudioContext(2,44100,44100)
    e.setMuted(true)
    await e.init(undefined,ctx)
    const muted=e.master.gain.value
    await e.selectBank('./missing/').catch(()=>{})
    const preserved=e.on.length
    await Promise.all([e.usePU('renault'),e.usePU('honda'),e.usePU('ferrari')])
    const car={id:'IA_1',pu:'honda',rpm:9400,throttle:.87,x:1,y:.3,z:-7}
    for(let i=0;i<120&&!e.aiEng.active.length;i++){
      await e.updateNearby([car],[0,0,0])
      await new Promise(resolve=>setTimeout(resolve,25))
    }
    const nearby=e.aiEng.active.length
    e.leaveField()
    return {stats,muted,preserved,selected:e.activeBank,nearby,solo:e.aiEng.active.length}
  })
  console.table(result.stats)
  console.log(result.muted,result.preserved,result.selected)
  assert(result.stats.every(x=>x.loops && x.peak<1 && x.rms>.01 && x.min>.001))
  assert.equal(result.muted,0)
  assert.equal(result.nearby,1)
  assert.equal(result.solo,0)
  assert(result.preserved>0)
  assert.match(result.selected,/ferrari\/$/)
}finally{await browser.close()}
