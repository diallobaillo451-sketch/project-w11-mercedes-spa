// node tests/gt_hud.mjs — exercise the production texture and touch layout.
import {chromium} from '@playwright/test'
import {build} from 'vite'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=new URL('../',import.meta.url)
const entry=fileURLToPath(new URL('src/ui/wheel.ts',root))
const bundle=await build({configFile:false,publicDir:false,logLevel:'error',
  build:{write:false,lib:{entry,name:'Dash',formats:['iife']}}})
const b=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,headless:true})
const p=await b.newPage()
try{
 const hud=readFileSync(new URL('index.html',root),'utf8').split('<div id="hud" hidden>')[1].split('<div id="pause"')[0]
 await p.setContent('<style>'+readFileSync(new URL('src/ui/style.css',root),'utf8')+'</style><div id="hud">'+hud)
 await p.addScriptTag({content:[bundle].flat()[0].output[0].code})
 const alpha=await p.evaluate(()=>{
   const hud=document.getElementById('hud')
   const make=gt=>new Dash.WheelDisplay({
     getObjectByName:name=>gt && name==='gt296_body' ? {} : null, add:()=>{}
   })
   const f1=make(false)
   const hasAlpha=w=>w.tex.image.getContext('2d').getContextAttributes().alpha
   const f1Alpha=hasAlpha(f1)
   f1.dispose()
   const gt=make(true)
   gt.mountMirror(hud,()=>{})
   gt.setMirror(true)
   document.getElementById('bBack').hidden=false
   document.getElementById('bDrs').style.display=document.getElementById('bDas').style.display='none'
   return [f1Alpha,hasAlpha(gt)]
 })
 assert.deepEqual(alpha,[true,true],'the compositor must not cut an opaque hole above either mirror')
 let count=0
 for (const [width,height,safe] of [[552,278,0],[667,375,0],[736,358,0],[812,375,21],[852,393,21],[932,430,21],[1024,768,0],[1440,900,0]]){
   await p.setViewportSize({width,height})
   for(const gyro of [true,false])for(const auto of [true,false]){
     const result=await p.evaluate(({gyro,auto,safe})=>{
      document.body.className='gt296 ck swm '+(auto?'autogear ':'')+(gyro?'gyro':'')
      for(const s of ['l','r','b'])document.body.style.setProperty('--safe-'+s,(s==='b'?safe:safe?44:0)+'px')
      const box = s=>document.querySelector(s).getBoundingClientRect()
      const a=box('.swmirror')
      const overlaps=['#bPit','#bBack','#bUp','#bDown','#pThrottle','#pBrake','#steerKnob'].filter(s=>{
        const b=box(s);return b.width && a.top<b.bottom && a.bottom>b.top && a.right>b.left && a.left<b.right
      })
      return [overlaps,a.width,a.height,a.top/innerHeight]
     },{gyro,auto,safe})
     assert.deepEqual(result[0], [], 'control overlap, '+JSON.stringify({width,height,gyro,auto}))
     assert.ok(result[1]>80 && result[3]>.71, 'keep the GT cluster and road visible')
     count++
   }
 }
 console.log('GT3 HUD cases passed',count)
}finally{await b.close()}
