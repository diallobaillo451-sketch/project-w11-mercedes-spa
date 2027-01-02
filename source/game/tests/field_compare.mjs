import {chromium} from '@playwright/test'
import {mkdir, writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const env=process.env, out=env.SHOTS, quality=env.QUALITY||'medium'
const mobile=env.PHONE==='1'
const browser=await chromium.launch({executablePath:env.CHROME||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try {
 const page=await browser.newPage({viewport:{width:+(env.WIDTH||920),height:+(env.HEIGHT||460)},deviceScaleFactor:1,serviceWorkers:'block',
  ...(mobile?{isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'}:{})})
 const errors=[]
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 page.on('console',m=>{if(/Shader Error|VALIDATE_STATUS|GL_INVALID|WebGL: INVALID|CONTEXT_LOST|WebGLProgram|GLSL|ERROR: 0:/.test(m.text())){errors.push(m.text());console.error(m.text().slice(-800))}})
 await mkdir(out,{recursive:true})
 await page.goto((env.BASE||'http://127.0.0.1:8475/')+'?auto=timetrial&wx=fixed&wxseed=1&q='+quality+'&circuit='+(env.CIRCUIT||'sepang')+(env.FLAGS||''),{waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>window.__w11?.screen==='drive',null,{timeout:300000})
 await page.evaluate(weather=>{
  const w=window.__w11
  w.settings.adaptive=false
  const start = w.game.startField
  w.game.startField = options => start.call(w.game,{...options,seed:7})
  try { w.startQuick() } finally { w.game.startField=start }
  w.game.paused=true
  w.fixedDt=0
  w.ren.setScale(1)
  if(weather)w.game.setWeather(weather)
 },env.WEATHER)
 await page.waitForFunction(()=>window.__w11.fview?.ready&&window.__w11.fview.views.length===19,null,{timeout:300000})
 const lineup=await page.evaluate(compound=>{
   const w=window.__w11,f=w.fview,ren=w.ren
   w.game.paused=true
   if(compound)for(const v of f.views)v.r.tyre.c=compound
   f.reveal=99
   f.update(w.game.field,1/60,ren.cams.cam)
   // Freeze this grid. Use the actual scene, meshes, LOD selector and output chain.
   ren.frame=()=>{}
   const draw=f.update.bind(f); f.update=()=>{}
   window.place=draw
   return f.views.map(v=>[v.r.team,v.r.id,v.hasHi,v.tw.length,v.r.tyre.c,v.r.wx,v.r.wz])
 },env.COMPOUND)
 console.log('lineup',lineup.length)
 await writeFile(out+'/grid.json',JSON.stringify(lineup))
 const shots=[
  ['redbull','tyre',[1.94,.53,-2.36],[.81,.32,-1.81],36],
  ['ferrari','front',[-3.85,1.05,-5.18],[0,.44,-.48],29],
  ['mclaren','side',[4.95,.80,2.52],[0,.44,.28],31],
  ['redbull','rear',[-3.7,1.29,4.87],[0,.48,.41],29],
  ['ferrari','left',[-1.95,.54,1.28],[-.81,.32,1.81],38],
  ['redbull','grid',[1.1,1.54,8],[0,.46,-2.7],39],
 ]
 if(env.COMPOUND)shots.push(['redbull','tread',[-1.40,.56,-2.91],[-.83,.32,-1.82],35])
 for(let n=0;n<Number(env.PAN||0);n++) shots.push(['ferrari','pan'+n,[-3.85,1.05,-5.18],[0,.44,-.48],29])
 if(env.PAIR)shots.push(['redbull','mirrorOff',[1.28,1.04,-3.04],[.52,.46,.36],39],['redbull','duel',[1.28,1.04,-3.04],[.52,.46,.36],39])
 if(env.PAIR)shots.push(['mclaren','nose',[.92,.76,-2.62],[.25,.25,-1.7],31],['ferrari','wing',[.96,.79,3.54],[.46,.74,2.38],31])
 for(let i=0;i<Number(env.MOVE||0);i++)shots.push(['redbull','move'+i,[-3.7,1.29,4.87],[0,.48,.41],29])
 const records=[]
 for (const [team,label,eye,target,fov] of shots) {
  if(env.ONLY&&!env.ONLY.split(',').includes(label)&&!label.startsWith('pan')&&!label.startsWith('move'))continue
  const shot=await page.evaluate(async({team,eye,target,fov,label})=>{
    const w=window.__w11,ren=w.ren, f=w.fview, r=ren.r, cam=ren.cams.cam
    const v=f.views.find(x=>x.r.team===team)
    const p=a=>v.obj.localToWorld(cam.position.clone().set(...a))
    cam.position.copy(p(eye));cam.up.set(0,1,0);cam.lookAt(p(target));cam.fov=fov;cam.updateProjectionMatrix();cam.updateMatrixWorld()
    if(label.startsWith('pan'))cam.setViewOffset(r.domElement.width,r.domElement.height,+label.slice(3)*.25,0,r.domElement.width,r.domElement.height)
    window.place(w.game.field,1/60,cam)
    if(label==='duel'||label==='mirrorOff') {
      const other=f.views.find(x=>x.r.team==='ferrari')
      const shift=v.obj.matrix.clone().makeTranslation(2.42,0,-.16)
      other.obj.matrix.multiplyMatrices(v.obj.matrix,shift)
      other.obj.updateWorldMatrix(true,false)
      other.obj.update(cam)
      other.blob.matrix.multiplyMatrices(v.blob.matrix,shift)
      other.blob.matrixWorldNeedsUpdate=true
    }
    if(label.startsWith('move')){
      const shift=v.obj.matrix.clone().makeTranslation(.026*Number(label.slice(4)),0,0)
      for(const obj of [v.obj,v.blob]){obj.matrix.multiply(shift);obj.updateWorldMatrix(true,false)}
    }
    ren.reflections?.update(ren.scene,ren.car,ren.carId,cam,label==='mirrorOff'?3:0)
    ren.routeLight?.update(v.obj.matrixWorld?cam.position.clone().setFromMatrixPosition(v.obj.matrixWorld):v.obj.position,w.game.env.cloud,0)
    ren.irradiance?.update(w.game.env.cloud,0,false)
    const C=ren.composer
    const render=()=>{
      if(C && ren.renderComposer)ren.renderComposer(1/60)
      else if(C){C.readBuffer=C.renderTarget1;C.writeBuffer=C.renderTarget2;C.render(1/60)}else {r.render(ren.scene,cam);ren.directResolve?.render(r,ren.fxLevel,.10)}
    }
    const before=performance.now()
    render()
    const submit=performance.now()-before
    const data=r.domElement.toDataURL('image/png').split(',')[1]
    const ms=performance.now()-before
    const materials=new Set()
    v.obj.traverseVisible(m=>{if(m.isMesh)materials.add(m.material)})
    const cavity=[]
    v.obj.traverseVisible(m=>{if(m.geometry?.attributes.cavity59)cavity.push(m.geometry.attributes.cavity59.count)})
    const summary=[...materials].filter(m=>/paint|tyre/i.test(m.name)).map(m=>[m.name,m.map?.image?.width,m.userData.irradiance58,m.userData.shell58,m.userData.route57,m.roughness,m.clearcoat])
    return {data,ms,submit,edgeBytes:ren.directResolve?.bytes||0,atlas:ren.reflections?.uniforms.uAtlasReady63?.value,apple:ren.appleGPU,vehicles:ren.history?.vehicles,reflections:ren.reflections?.uniforms.uCount60.value,summary,cavity,compound:v.r.tyre.c,pattern:v.tw[0]?.u.uPattern?.value,wet:w.game.env.wetness,history:ren.history?.bytes||0,reuse:!!ren.resolvePass?.uniforms.uReuse59?.value,camera:cam.position.toArray(),level:v.obj.getCurrentLevel(),draws:r.info.render.calls,tris:r.info.render.triangles,memory:ren.gpuEstimate(),quality:ren.q.name}
  },{team,eye,target,fov,label})
  const {data,...record}=shot
  console.log(team,label,JSON.stringify(record))
  await writeFile(out+'/'+label+'.png',Buffer.from(data,'base64'))
  if(env.BENCH) {
    // GPU fences bound the queue to one frame. These are synchronized frame
    // rates on a stationary grid, including field updates and command submission.
    const timings=await page.evaluate(async count=>{
      const w=window.__w11,R=w.ren,r=R.r,C=R.composer,gl=r.getContext()
      const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
      const samples=[]
      for(let i=-2;i<count;i++){
        r.info.reset()
        const q=ext && gl.createQuery()
        if(q)gl.beginQuery(ext.TIME_ELAPSED_EXT,q)
        const start=performance.now()
        window.place(w.game.field,1/60,R.cams.cam)
        R.reflections?.update(R.scene,R.car,R.carId,R.cams.cam,R.fxLevel)
        if(C && R.renderComposer)R.renderComposer(1/60)
        else if(C){C.readBuffer=C.renderTarget1;C.writeBuffer=C.renderTarget2;C.render(1/60)}
        else {r.render(R.scene,R.cams.cam);R.directResolve?.render(r,R.fxLevel,.10)}
        const submit=performance.now()-start
        if(q)gl.endQuery(ext.TIME_ELAPSED_EXT)
        const sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
        gl.flush()
        const wait=()=>new Promise(resolve=>setTimeout(resolve,2))
        while(gl.clientWaitSync(sync,0,0)===gl.TIMEOUT_EXPIRED)await wait()
        gl.deleteSync(sync)
        const ms=performance.now()-start
        let gpu=null
        if(q){
          for(let k=0;k<30 && !gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE);k++)await wait()
          if(gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)&&!gl.getParameter(ext.GPU_DISJOINT_EXT))gpu=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6
          gl.deleteQuery(q)
        }
        if(i>=0)samples.push({ms,submit,gpu,draws:r.info.render.calls,tris:r.info.render.triangles})
      }
      return samples
    },+env.BENCH)
    record.timings=timings
    console.log('bench',timings)
  }
  records.push({team,label,...record})
  await writeFile(out+'/stats.json',JSON.stringify({records,errors}))
 }
 assert.equal(errors.length,0)
}finally{await browser.close()}
