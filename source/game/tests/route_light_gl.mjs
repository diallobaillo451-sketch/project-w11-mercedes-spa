// Run this in the game directory. CHROME and SOFTWARE_GL select the local browser.
import { build } from 'vite'
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

const { output } = (await build({
  configFile:false, logLevel:'error',
  build:{write:false,lib:{entry:resolve('tests/route_light_scene.ts'),name:'probeTest',formats:['iife']}},
}))[0]
const browser=await chromium.launch({executablePath:process.env.CHROME || undefined,
  args:process.env.SOFTWARE_GL==='1'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]})
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',msg=>{if(/INVALID|Shader Error|WebGLProgram|GLSL/.test(msg.text()))errors.push(msg.text())})
  await page.addScriptTag({content:output.find(x=>x.type==='chunk').code})
  assert.deepEqual(errors,[])
  const data=await page.evaluate(()=>window.probeResult)
  const panels=await page.evaluate(()=>window.panelSamples)
  assert.equal(panels.length,2)
  for(const s of panels){
    assert.ok(s.green>Math.max(s.back,s.dry,s.fallback)+50,JSON.stringify(panels))
    assert.equal(s.back,s.fallback)
    assert.ok(s.wall>Math.max(s.lightMode,s.otherSide)+50,JSON.stringify(panels))
  }
  assert.equal(data.mineral.length,2)
  for(const samples of data.mineral){
    const [pit,tip,wetPit,wetTip,deepPit,deepTip]=samples
    assert.ok(pit[0]>tip[0]+45 && pit[2]<tip[2]-40,JSON.stringify(samples))
    assert.ok(wetPit[1]>wetTip[1]+35 && wetTip[0]>wetPit[0],JSON.stringify(samples))
    assert.deepEqual(deepPit,deepTip)
    assert.ok(deepTip[1]===255 && deepTip[0]>12 && deepTip[0]<32,JSON.stringify(samples))
  }
  for(const id of ['marina','yas']){
    const [darkGreen,pitRed,housing,pitGreen,darkRed,unchanged]=data.fixtures[id]
    assert.ok(pitRed[0]>200 && pitRed[1]<40 && darkRed[0]<10,id)
    assert.ok(pitGreen[1]>200 && pitGreen[0]<40 && darkGreen[1]<10,id)
    assert.deepEqual(housing,unchanged)
  }
  assert.ok(data.detail.contrast>.86 && data.detail.contrast<1.07,JSON.stringify(data.detail))
  assert.ok(data.detail.rmse<.009,JSON.stringify(data.detail))
  assert.ok(data.fast.contrast>.92 && data.fast.contrast<1.07,JSON.stringify(data.fast))
  assert.ok(data.fast.rmse<.006,JSON.stringify(data.fast))
  assert.equal(data.error,0)
  const cover=await page.evaluate(()=>window.shadowResult)
  assert.ok(cover.open<cover.covered && cover.covered===cover.night && cover.night<255,JSON.stringify(cover))
  for(const sample of data.receivers) {
    const {surface,red,blue,dry,off}=sample
    assert.ok(red[0]>red[2] && blue[2]>blue[0],JSON.stringify(sample))
    if(surface!=='window'){
      assert.deepEqual(dry,off)
      assert.ok(sample.lit>sample.dark,JSON.stringify(sample))
    }
    else assert.deepEqual(dry,blue)
  }
  const [red,blue,off]=data.reflected
  assert.ok(red[0]>red[2] && blue[2]>blue[0] && off[0]===off[2], JSON.stringify(data.reflected))
  const {changed,flat,line,bytes}=data.direct
  assert.ok(changed>12 && flat<=1 && line<=1,JSON.stringify(data.direct))
  assert.deepEqual(bytes,[4096,0,4224,0])
  const fog=data.colors.fog
  const [centre,edge,hill,storm,stormHill]=data.colors.aerial
  assert.ok(centre>.03 && Math.abs(centre-edge)<.00025,JSON.stringify(data.colors.aerial))
  assert.ok(hill>0 && hill<centre*.85 && storm>centre,JSON.stringify(data.colors.aerial))
  assert.ok(Math.abs(storm-stormHill)<.002,JSON.stringify(data.colors.aerial))
  for(const [a,b] of fog)for(let k=0;k<3;k++)assert.ok(Math.abs(a[k]-b[k])<=2,JSON.stringify(fog))
  assert.ok(fog[0][0][1]+12<fog[2][0][1] && fog[2][0][1]<fog[3][0][1],JSON.stringify(fog))
  const samples=data.temporal
  assert.deepEqual([data.motion.first[0],data.motion.moved[0],data.motion.fresh[0]],[0,1,0])
  assert.ok(data.motion.moved[1]>data.motion.fresh[1]+2,JSON.stringify(data.motion))
  assert.deepEqual(samples.map(s=>s[0]),[false,true,true,false,false,false,false,true])
  assert.deepEqual(samples.map(s=>s[1]),[8192,16384,16384,16384,8712,0,8712,17424])
  assert.ok(samples[1][2]>samples[2][2],JSON.stringify(samples))
  assert.equal(samples[2][2],samples[3][2])
  const {identity,lutPixel,results}=data.colors
  for(const rgb of identity)for(const channel of rgb)assert.ok(Math.abs(channel-118)<=1,JSON.stringify(identity))
  for(const channel of lutPixel)assert.ok(Math.abs(channel-46)<=1,JSON.stringify(lutPixel))
  for(const {ramp,primary} of results){
    for(const [a,b] of [...ramp,...primary]){
      for(let k=0;k<3;k++)assert.ok(Math.abs(a[k]-b[k])<=2,JSON.stringify({a,b}))
    }
    for(let i=1;i<ramp.length;i++)assert.ok(ramp[i][0][1]>=ramp[i-1][0][1])
    assert.ok(ramp[1][0][1]>0 && ramp[9][0][1]<255)
    assert.ok(primary[4][0][0]>primary[4][0][1]+80)
  }
  assert.notDeepEqual(results[0].ramp,results[1].ramp)
  const [dim,spark,lamp,dayDim,,dayLamp]=data.bloom
  assert.ok(dim===0 && spark>0 && spark<lamp && dayDim===0 && dayLamp===255,JSON.stringify(data.bloom))
  assert.equal(data.materials.length,40)
  assert.deepEqual(data.structures.map(x=>x[1]),['concrete','steel','glass','garage','cladding','suite','suite','cladding'])
  for(const [name,,r,g,b] of data.structures) assert.ok(r+g+b>0,name)
  for(const [tier,mat,on,off] of data.materials) {
    assert.ok(on>0 && off>0 && on<off,tier+' '+mat+' '+on+' '+off)
  }
  assert.ok(data.seam[0]>data.seam[1])
  assert.ok(data.seam[2]>data.seam[1])
  assert.ok(Math.abs(data.seam[0]-data.seam[2])<=1)
  console.log(data)
} finally { await browser.close() }
