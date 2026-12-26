import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const env = process.env
const base = env.BASE ?? 'http://127.0.0.1:4199/'
const size = { width: Number(env.WIDTH ?? 844), height: Number(env.HEIGHT ?? 390) }
const browser = await chromium.launch({
  executablePath: env.CHROME || undefined,
  args: env.SOFTWARE_GL === '1' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
})
const samples = []
const allowWorker = env.WORKER === '1'
try {
  for (const circuit of (env.CIRCUITS ?? 'spa').split(',')) {
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: Number(env.DPR ?? 1), serviceWorkers: allowWorker ? 'allow' : 'block' })
    const errors = []
    const navigationStart = Date.now()
    page.on('response', r=>{
      if(r.status()>=400&&r.url().includes('/flora66/'))errors.push(r.status()+' '+r.url())
    })
    page.on('pageerror', e => { errors.push(e.message); console.error(circuit,e.message) })
    page.on('console', m => {
      if (/Shader Error|VALIDATE_STATUS|GL_INVALID|WebGL: INVALID|CONTEXT_LOST|WebGLProgram|GLSL|ERROR: 0:/.test(m.text())) {
        if (errors.length < 10) errors.push(m.text())
        console.error(circuit,m.text().slice(-800))
      }
      if (/reflets du ciel/.test(m.text())) console.log(m.text())
    })
    try {
      // Reproduce a slow boot without changing the app. Lighting is ready
      // before the manifest, but later than the former absolute 6 s deadline.
      if (env.SLOW_LIGHT_TEST === '1') {
        await page.route(/\/(lighting\/[^/]+|tiles\.json)$/, async route => {
          const url = route.request().url()
          if (!url.endsWith('-sides.webp'))
            await new Promise(resolve => setTimeout(resolve, url.endsWith('tiles.json') ? 7400 : 6600))
          await route.continue()
        })
      }
      const url = new URL(base)
      url.search = new URLSearchParams({ q: env.QUALITY ?? 'low', circuit, auto: env.SESSION ?? 'timetrial', wx: 'fixed', wxseed:env.SEED ?? '1' })
      for (const [k,v] of new URLSearchParams(env.FLAGS)) url.searchParams.set(k,v)
      await page.goto(url.href, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => window.__w11?.screen === 'drive', null, { timeout: 300000, polling: 150 })
      const coldBootMs = Date.now()-navigationStart
      let bootMs = coldBootMs
      if (allowWorker && env.WARM_RELOAD === '1') {
        await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active)
        const reloadStart = Date.now()
        await page.reload({waitUntil:'domcontentloaded'})
        await page.waitForFunction(() => window.__w11?.screen === 'drive', null, {timeout:300000,polling:150})
        bootMs = Date.now()-reloadStart
      }
      console.log(circuit,'ready',bootMs)
      if (env.SETTLE === '1') {
        await page.waitForFunction(() => {
          const r = window.__w11.ren
          return (!r.probe || r.probe.ok) && (!r.tprobes || r.tprobes.err || r.tprobes.u.uPW.value>.5)
        },null,{timeout:360000,polling:150})
      }
      if (env.SHOTS) await mkdir(env.SHOTS, {recursive:true})
      for (const weather of (env.WEATHER ?? 'dry,rain').split(',')) {
        for (const camera of (env.CAMS ?? 'tcam').split(',')) {
          const result = await page.evaluate(async opts => {
            const w = window.__w11, ren = w.ren, gl = ren.r.getContext()
            const { frames, warmup, distance, speed, step, camera, weather, capture } = opts
            if (opts.live) {
              w.game.autopilot = true
              w.game.paused = false
            } else {
              w.settings.adaptive = false
              w.game.paused = true
              w.fixedDt = 1/60
              ren.setScale(1)
            }
            w.game.setWeather(weather)
            w.setCam(camera)
            ren.trkState?.sync(w.game.env)
            const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
            const debug = gl.getExtension('WEBGL_debug_renderer_info')
            const foliage=[],originalRender=ren.r.renderBufferDirect
            let veg
            if(opts.vegetation)ren.r.renderBufferDirect=function(camera,scene,g,m,o,group){
              const info=o.material?.userData
              if(veg && (info?.treeOrig||info?.flora66||/^trees?$/.test(info?.w11_class)||/^(tree|bush|flora66)/i.test(o.name))){
                const shadow=!!(m.isMeshDepthMaterial||m.isMeshDistanceMaterial)
                const n=o.isInstancedMesh?o.count:g.isInstancedBufferGeometry?g.instanceCount:1
                veg[shadow?2:0]++
                veg[shadow?3:1]+=n*(g.index?.count??g.attributes.position.count)/3
                if((o.isInstancedMesh||g.isInstancedBufferGeometry)&&!shadow)veg[4]+=n
              }
              return originalRender.apply(this,arguments)
            }
            const original = ren.frame
            const cpu = [], intervals = [], gpu = [], pending = [], poses = [], stills = []
            const limits = [], simulation = [], callbacks = []
            const advance = w.game.advance
            let simMs = 0, raf = 0, lastCallback = 0
            w.game.advance = function (...args) {
              const start = performance.now()
              try { return advance.apply(this,args) }
              finally { simMs = performance.now()-start }
            }
            const callback = now => {
              if (lastCallback && count >= warmup) callbacks.push(now-lastCallback)
              lastCallback = now
              raf = requestAnimationFrame(callback)
            }
            let last = 0, draws = 0, triangles = 0, count = 0
            raf = requestAnimationFrame(callback)
            await new Promise((resolve, reject) => {
              const stop = error => {
                clearTimeout(timeout)
                cancelAnimationFrame(raf)
                w.game.advance = advance
                if(opts.vegetation)ren.r.renderBufferDirect=originalRender
                ren.frame = original
                for (const q of pending) gl.deleteQuery(q)
                if (error) reject(error)
                else resolve()
              }
              const timeout = setTimeout(() => stop(new Error('only '+count+' frames on '+w.screen)), 600000)
              ren.frame = function (...args) {
                try {
                  const measured = count >= warmup
                  const s = opts.live ? w.game.car.s : distance + Math.max(0,count-warmup)*speed*step
                  if (!opts.live) {
                    w.game.car.placeAt(s, 0, speed)
                    for (const wheel of w.game.car.wheels) wheel.angle = (s-distance) / wheel.r
                    w.game.snapshot()
                  }
                  const disjoint = ext && gl.getParameter(ext.GPU_DISJOINT_EXT)
                  if (disjoint) for (const q of pending.splice(0)) gl.deleteQuery(q)
                  while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
                    const q = pending.shift()
                    gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
                    gl.deleteQuery(q)
                  }
                  const q = measured && ext && !disjoint && pending.length < 3 ? gl.createQuery() : null
                  if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
                  const start = performance.now()
                  if(opts.vegetation)veg=[0,0,0,0,0]
                  try { original.apply(this, args) }
                  finally { if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q) } }
                  if (measured) {
                    cpu.push(performance.now()-start)
                    if(opts.vegetation)foliage.push([...veg,ren.flora?.stats?{...ren.flora.stats}:null])
                    intervals.push(start-last)
                    simulation.push(simMs)
                    limits.push([w.diag.pace,ren.scale,ren.fxLevel,gl.drawingBufferWidth,gl.drawingBufferHeight,w.game.field?.hybridMax])
                    draws += ren.r.info.render.calls
                    triangles += ren.r.info.render.triangles
                    const cam = ren.cams.cam
                    poses.push([s,cam.fov,...cam.position.toArray(),...cam.quaternion.toArray()])
                    if (capture && (capture === 'all' || count === warmup+frames-1)) {
                      stills.push(ren.r.domElement.toDataURL('image/png').split(',')[1])
                    }
                  }
                  last = start
                  if (++count >= warmup + frames) stop()
                } catch (error) { stop(error) }
              }
            })
            const percentile = (values, fraction) => values.length ? [...values].sort((a,b) => a-b)[Math.ceil(values.length*fraction)-1] : null
            const over = [1.1,1.5,2].map(multiplier => intervals.filter((t,i) => t > multiplier*1000/limits[i][0]).length)
            let streak = 0, worstStreak = 0
            intervals.forEach((t,i) => {
              streak = t > 1500/limits[i][0] ? streak + 1 : 0
              worstStreak = Math.max(streak,worstStreak)
            })
            const finishes = new Map()
            let shell=0, irradiated=0
            ren.rig.root.traverse(o => {
              if (o.geometry?.hasAttribute('bodyCone58'))shell++
              if (o.material?.userData?.irradiance58)irradiated++
              for (const m of [o.material].flat()) if (m?.userData.w11Paint) finishes.set(m.name, [m.type,m.roughness,m.clearcoat,m.envMapIntensity])
            })
            const order = ren.composer?.passes.filter(p=>p.enabled).map(p=>
              p === ren.gtao ? 'gtao' : p === ren.bloom ? 'bloom' : p === ren.resolvePass ? 'hdr-resolve' :
              p === ren.postFx?.pass ? 'postfx' : p === ren.grade?.pass ? 'lut' :
              p.uniforms?.cas ? 'contrast' : p.uniforms?.toneMappingExposure ? 'output' :
              p.scene === ren.scene ? 'scene' : 'other') ?? ['direct']
            const memory = ren.gpuEstimate()
            const runtime = {
              shell,irradiated,css:[innerWidth,innerHeight], dpr:devicePixelRatio, flags:location.search, order,
              worker:navigator.serviceWorker?.controller?.scriptURL ?? null, userAgent:navigator.userAgent,
              context:gl.getContextAttributes(), halfFloatSamples:Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) ?? []),
              maxTextures:gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), anisotropy:ren.an,
              activeProbe:ren.probe?.rt.width ?? ren.tprobes?.state ?? ren.routeLight?.uniforms.uRoute57.value.y,
              transferBytes:ren.routeLight?.bytes ?? 0, volumeBytes:ren.irradiance?.bytes ?? 0, sides:ren.routeLight?.uniforms.uSideBlend58?.value, probeError:ren.tprobes?.err,
              probeFallback:w.diag.log.filter(line=>line.includes('reflets du ciel')),
              memory, counts:{...ren.r.info.memory}, programs:ren.r.info.programs?.length,
              safe:w.diag.safe, reason:w.diag.safeReason || w.diag.limit, adaptive:w.settings.adaptive,
              exposure:ren.r.toneMappingExposure, track:ren.circuit.id, car:w.game.car.id,
              capture:{speed,step,distance,warmup,frames,mode:opts.live?'live':'poses'},
            }
            return {
              backend: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
              quality:ren.q.name, target:ren.q.fps, size:[gl.drawingBufferWidth,gl.drawingBufferHeight],
              tiles:ren.tiles.loaded.size, passes:ren.composer?.passes.filter(p=>p.enabled).length ?? 0,
              probe:ren.probe?.ok ?? (ren.useRouteCar ? 'atlas' : ren.tprobes ? 'track' : 'sky'), shadow:ren.sun.shadow.mapSize.x,
              frames, fps:1000*frames/intervals.reduce((a,b)=>a+b,0), frameP95:percentile(intervals,.95), frameP99:percentile(intervals,.99),
              submitMedianMs:percentile(cpu,.5), gpuMedianMs:percentile(gpu,.5), gpuSamples:gpu.length,
              meanDraws:draws/frames, meanTriangles:triangles/frames, estimatedBytes:memory.total,
              worstStreak, over, longest:Math.max(...intervals), simMedianMs:percentile(simulation,.5),
              probeCheck:ren.probe?.ok, renderSamples:ren.mainSamples, panelSamples:ren.canvasSamples,
              raw:{ foliage, runtime, cpu, intervals, gpu, poses, simulation, limits, callbacks, finishes:Object.fromEntries(finishes) }, stills,
            }
          }, { weather, camera, live:env.MODE === 'live', frames:Number(env.FRAMES ?? 90), warmup:Math.max(1,Number(env.WARMUP ?? 12)),
            distance:Number(env.DISTANCE ?? 95), speed:Number(env.SPEED ?? 0), step:Number(env.STEP ?? 1/60),
            vegetation:env.VEGETATION==='1',
            capture:env.SHOTS ? env.CAPTURE ?? 'last' : '' })
          const {raw,stills,...stats} = result
          if (env.SLOW_LIGHT_TEST === '1') {
            const r = raw.runtime
            if (!r.transferBytes || !r.volumeBytes || !r.irradiated || !r.shell)
              errors.push('Lost track or body lighting during slow bootstrap')
          }
          const row = { circuit, weather, camera, coldBootMs, bootMs, mode:env.MODE ?? 'poses', captures:stills.length, ...stats, errors }
          console.log(JSON.stringify(row))
          samples.push({...row, raw})
          for (const [i, data] of stills.entries()) {
            const name = [circuit, weather, camera, String(i).padStart(3,'0')].join('-')
            await writeFile(join(env.SHOTS, name+'.png'), Buffer.from(data,'base64'))
          }
          if (env.TRACE) await writeFile(env.TRACE, JSON.stringify(samples))
        }
      }
      if (errors.length) process.exitCode = 1
    } catch (e) { console.error(circuit, String(e), errors); process.exitCode = 1 }
    finally { await page.context().close() }
  }
} finally { await browser.close() }
