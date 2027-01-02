// W11_ASSETS=/path/to/site CHROME=/usr/bin/chromium node tools/lighting/reflectionAtlas.mjs
// Four orthographic elevations per entry, 30 px/m. Bake with the game's own
// meshes and liveries. The runtime samples one mip chain for the whole grid.
import { chromium } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { fieldTeams } from '../../src/render/fieldOcclusion.ts'

const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try {
  const page=await browser.newPage()
  const origin='http://localhost:8383/'
  const three=resolve('node_modules/three'), root=resolve(process.env.W11_ASSETS||'public')
  await page.route(origin+'**',async r=>{
    const url=new URL(r.request().url()).pathname
    if(url==='/') return r.fulfill({contentType:'text/html',body:'<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>'})
    const module=url.startsWith('/three/')
    const folder=module?three:root
    const path=resolve(folder,url.slice(module?7:1))
    if(!path.startsWith(folder+sep))return r.abort()
    await r.fulfill({path})
  })
  await page.goto(origin)
  page.on('console',m=>{ if(m.type()==='error')console.error(m.text()) })
  const data=await page.evaluate(async teams=>{
    const T=await import('three')
    const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js')
    const {KTX2Loader}=await import('three/addons/loaders/KTX2Loader.js')
    const {MeshoptDecoder}=await import('three/addons/libs/meshopt_decoder.module.js')
    const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
    const ktx=new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)
    const loader=new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder)
    const atlas=document.createElement('canvas')
    atlas.width=576;atlas.height=48*teams.length
    const ctx=atlas.getContext('2d')
    ctx.imageSmoothingQuality='high'
    const scene=new T.Scene()
    scene.add(new T.HemisphereLight(0xffffff,0x939497,3.8))
    const key=new T.DirectionalLight(0xffffff,1.3)
    key.position.set(0,6,-1);scene.add(key)
    for (const [i,id] of teams.entries()){
      const {scene:car}=await loader.loadAsync(id==='mercedes'?'/assets/w11_lh2020_high_ktx2.glb':'/cars/'+id+'_hi.glb')
      const dispose=new Set()
      car.traverse(o=>{
        if(!o.isMesh)return
        dispose.add(o.geometry)
        if(/^(dmg_|damage_|broken_)/i.test(o.name))o.visible=false
        for(const m of [o.material].flat()){
          dispose.add(m)
          for(const t of Object.values(m))if(t?.isTexture)dispose.add(t)
          if(m.isMeshStandardMaterial){
            m.roughness=1;m.metalness=0
            m.normalMap=m.metalnessMap=m.roughnessMap=null
            if(m.isMeshPhysicalMaterial)m.clearcoat=0
          }
        }
      })
      scene.add(car)
      for (const [x,z,start,width] of [[1,0,0,192],[-1,0,192,192],[0,1,384,96],[0,-1,480,96]]) {
        const half=width/60
        const camera=new T.OrthographicCamera(-half,half,.8,-.8,.1,18)
        camera.position.set(x*8,.5,z*8);camera.lookAt(0,.5,0)
        renderer.setSize(width*2,96,false)
        renderer.render(scene,camera)
        ctx.drawImage(renderer.domElement,start,48*i,width,48)
      }
      scene.remove(car)
      for(const item of dispose)item.dispose()
    }
    renderer.dispose();ktx.dispose()
    return atlas.toDataURL('image/webp',.95)
  },fieldTeams)
  if(!data.startsWith('data:image/webp'))throw Error('WebP unavailable')
  const bytes=Buffer.from(data.split(',')[1],'base64')
  await writeFile('public/lighting/grid63.webp',bytes)
  console.log(fieldTeams.length,'liveries',bytes.length,'bytes')
} finally { await browser.close() }
