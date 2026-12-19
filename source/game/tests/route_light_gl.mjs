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
  assert.equal(data.error,0)
  const [dim,spark,lamp,dayDim,,dayLamp]=data.bloom
  assert.ok(dim===0 && spark>0 && spark<lamp && dayDim===0 && dayLamp===255,JSON.stringify(data.bloom))
  assert.equal(data.materials.length,40)
  assert.deepEqual(data.structures.map(x=>x[1]),['concrete','steel','glass','garage','cladding','suite'])
  for(const [name,,r,g,b] of data.structures) assert.ok(r+g+b>0,name)
  for(const [tier,mat,on,off] of data.materials) {
    assert.ok(on>0 && off>0 && on<off,tier+' '+mat+' '+on+' '+off)
  }
  assert.ok(data.seam[0]>data.seam[1])
  assert.ok(data.seam[2]>data.seam[1])
  assert.ok(Math.abs(data.seam[0]-data.seam[2])<=1)
  console.log(data)
} finally { await browser.close() }
