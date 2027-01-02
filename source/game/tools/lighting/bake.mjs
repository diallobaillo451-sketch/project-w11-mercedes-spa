// W11_ASSETS=/path/to/site node tools/lighting/bake.mjs [spa monza ...]
// Requires Embree 4 (libembree-dev) and C++17 only on the bake machine.
// The browser loads the two WebP maps for its circuit, never the source scene here.
import { NodeIO, Logger } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { Matrix4, Vector3 } from 'three'
import sharp from 'sharp'
import { CIRCUITS } from '../../src/core/circuit.ts'

// --volume rebuilds only the sparse irradiance volumes.
const sides = process.argv.includes('--sides')
const volume = process.argv.includes('--volume')
const assets = process.env.W11_ASSETS || 'public'
const dest = 'public/lighting'
const scratch = mkdtempSync(join(tmpdir(),'w11-light-'))
const json = path => JSON.parse(readFileSync(path,'utf8'))
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.decoder':MeshoptDecoder}).setLogger(new Logger(Logger.Verbosity.ERROR))
await MeshoptDecoder.ready
const ray = join(scratch,'trace')
const out = join(scratch,'scene')
const wp = 96, hp = 48, cols = 16, stride = wp+2, row = hp+2 + hp/2+2
const texSize = 64
async function bake(c) {
  const dir = join(assets,c.sceneDir), track = join(assets,c.trackDir)
  const surface = json(join(track,'surface.json'))
  const lamps = c.night ? json(join(track,'lamps.json')).p : []
  const count = Math.max(2,Math.round(surface.length/24))
  const rows = Math.ceil(count/cols)
  if (rows*row>4096) throw Error('Atlas too large')
  const sky = json(join(assets,c.skyDir || 'assets/sky','sky.json'))
  const fd = openSync(out,'w')
  const write = data => writeSync(fd,data)
  const word = (...v)=>write(new Uint32Array(v))
  word(surface.N,count,lamps.length/3,!!c.night)
  write(new Float32Array([sky.sun.elev,...lamps]))
  for(const a of [surface.cx,surface.cy,surface.cz]) write(new Float32Array(a))
  const maps = new Map(), p = new Vector3(), v = [], uv = []
  for (const tile of json(join(dir,'tiles.json')).tiles) {
    const file = join(dir,tile.file)
    const doc = await io.read(existsSync(file) ? file : file.replace('.gltf','_lm.gltf'))
    for (const node of doc.getRoot().listNodes()) {
      if (!node.getMesh()) continue
      const matrix = new Matrix4().fromArray(node.getWorldMatrix())
      for (const prim of node.getMesh().listPrimitives()) {
        if (prim.getMode()!==4) continue
        const mt = prim.getMaterial(), a = prim.getAttribute('POSITION')
        if (!mt || !a || (mt.getAlphaMode() !== 'OPAQUE' && mt.getBaseColorFactor()[3]<.25)) continue
        const name = mt.getName()+' '+(mt.getExtras().w11_class || '')
        // Exclude sky shells, transparent overlays and painted shadow cards.
        if (/skydome|skybox|shadow|groove|skidmark|waterplane|cloud/i.test(name)) continue
        const road=/asph|road|tarmac|track|sepang691mtl_22/i.test(name)
        const foliage=/tree|bush|forest|leaves/i.test(name)
        if (road && mt.getAlphaMode() === 'BLEND' && !foliage) continue // translucent tyre and paint decals
        const index = prim.getIndices(), idx = index ? Uint32Array.from(index.getArray()) : Uint32Array.from({length:a.getCount()},(_,i)=>i)
        const info = mt.getBaseColorTextureInfo(), tex = mt.getBaseColorTexture()
        const t = info?.getExtension('KHR_texture_transform')
        const coord = prim.getAttribute('TEXCOORD_'+(t?.getTexCoord() ?? info?.getTexCoord() ?? 0))
        const offset = t?.getOffset() ?? [0,0], scale = t?.getScale() ?? [1,1]
        const cs = Math.cos(t?.getRotation() ?? 0), sn = Math.sin(t?.getRotation() ?? 0)
        const vertices = new Float32Array(a.getCount()*5)
        for(let i=0;i<a.getCount();i++){
          p.fromArray(a.getElement(i,v)).applyMatrix4(matrix).toArray(vertices,5*i)
          if(coord){
            coord.getElement(i,uv)
            const x=uv[0]*scale[0], y=uv[1]*scale[1]
            vertices[i*5+3]=offset[0]+cs*x-sn*y
            vertices[i*5+4]=offset[1]+sn*x+cs*y
          }
        }
        let pixels, slot=0
        if(tex && coord && tex.getImage()){
          const key = tex.getURI() || tex
          if(!maps.has(key)){
            pixels = await sharp(tex.getImage()).resize(texSize,texSize,{fit:'fill'}).toColourspace('srgb').ensureAlpha().raw().toBuffer()
            maps.set(key,maps.size+1)
          }
          slot=maps.get(key)
        }
        const col=mt.getBaseColorFactor().slice(0,3)
        const tint=road ? .55 : foliage ? .64 : .93
        word(a.getCount(),idx.length,slot,pixels ? 1 : 0,mt.getAlphaMode() !== 'OPAQUE')
        if(pixels) write(pixels)
        write(new Float32Array([...col.map(x=>x*tint),...mt.getEmissiveFactor()]))
        write(vertices); write(idx)
      }
    }
  }
  word(0)
  closeSync(fd)
  if(sides) {
    execFileSync(ray,[out,'--sides'],{stdio:'inherit'})
    await sharp(readFileSync(out+'.sides'),{raw:{width:128,height:4096,channels:4}})
      .webp({quality:93,alphaQuality:96,effort:3}).toFile(join(dest,c.id+'-sides.webp'))
    console.log(c.id,'reflection profiles')
    return
  }
  if(volume) {
    execFileSync(ray,[out,'--volume'],{stdio:'inherit'})
    const data=readFileSync(out+'.volume')
    await sharp(data,{raw:{width:1024,height:data.length/4096,channels:4}})
      .webp({lossless:true,effort:3}).toFile(join(dest,c.id+'-light.webp'))
    console.log(c.id,'irradiance',data.length,'GPU bytes')
    return
  }
  execFileSync(ray,[out],{stdio:'inherit'})
  const read = suffix => readFileSync(out+suffix)
  // Levels packed with a wrapping gutter around each panorama. Alpha is the
  // fraction of directions intercepted by geometry, not an opacity in game.
  await sharp(read('.rgba'),{raw:{width:cols*stride,height:rows*row,channels:4}})
    .webp({quality:91,alphaQuality:96,effort:4}).toFile(join(dest,c.id+'.webp'))
  await sharp(read('.vis'),{raw:{width:64,height:4096,channels:3}})
    .webp({lossless:true,effort:4}).toFile(join(dest,c.id+'-vis.webp'))
  console.log(c.id,count,'panoramas',maps.size,'textures')
}
try {
  mkdirSync(dest,{recursive:true})
  execFileSync('c++',['-std=c++17','-O3','-fopenmp','tools/lighting/trace.cpp','-o',ray,process.env.EMBREE_LIB || '-lembree4'],{stdio:'inherit'})
  const ids = process.argv.slice(2).filter(x=>x!=='--volume'&&x!=='--sides')
  for(const id of ids.length ? ids : Object.keys(CIRCUITS)) await bake(CIRCUITS[id])
} finally { rmSync(scratch,{recursive:true,force:true}) }
