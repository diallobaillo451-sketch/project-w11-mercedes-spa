// ATLAS_DIR=/path/from/flora-sources.py node tools/pavement-atlas.mjs
// CC0 ambientCG. One linear data tile per surface, including mobile mips.
import sharp from 'sharp'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'

const source=process.env.ATLAS_DIR
if(!source)throw Error('Extract the CC0 maps with tools/flora-sources.py --road first')
const out='public/assets/pavement67'
mkdirSync(out,{recursive:true})
const linear=Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4)
const byte=x=>Math.round(Math.max(1,Math.min(254,127.5+255*x)))

async function fields(name,n){
  const load=map=>sharp(join(source,name+'_1K-JPG_'+map+'.jpg'))
    .resize(n,n).removeAlpha().toColourspace('srgb').raw().toBuffer()
  const [col,normal,height,rough,ao]=await Promise.all([
    load('Color'),load('NormalGL'),load('Displacement'),load('Roughness'),
    /025B|Gravel/.test(name)?load('AmbientOcclusion'):null])
  // Recenter each signal after downsampling so swapping profiles preserves energy.
  function centre(fn){
    const values=Float32Array.from({length:n*n},(_,i)=>fn(i*3))
    const mean=values.reduce((a,v)=>a+v,0)/values.length
    const sigma=Math.sqrt(values.reduce((a,v)=>a+(v-mean)**2,0)/values.length)
    return values.map(v=>(v-mean)/Math.max(sigma,.003))
  }
  const albedo=centre(i=>(.213*linear[col[i]]+.715*linear[col[i+1]]+.072*linear[col[i+2]])*
    (ao?.[i]===undefined?1:.4+.6*ao[i]/255))
  return {normal,albedo,rough:centre(i=>rough[i]/255),h:centre(i=>height[i]/255)}
}
for(const n of [256,512]){
  const rubber=await fields('Rubber004',n)
  for(const [name,label] of [['Asphalt015','fine'],['Asphalt025B','worn'],['Gravel022','gravel']]){
    const gravel=label==='gravel'
    if(gravel&&n>256)continue // Performance only, the other profiles have full gravel maps.
    const tile=await fields(name,n),data=Buffer.alloc(n*n*4)
    const h=(x,y)=>tile.h[((y+n)%n)*n+(x+n)%n]
    for(let i=0;i<n*n;i++){
      const x=i%n,y=Math.floor(i/n)
      // flipY=false, +V points down the source map. OpenGL green points up.
      data[4*i]=byte((tile.normal[3*i]-128)/255+.021*(h(x-1,y)-h(x+1,y)))
      data[4*i+1]=byte((128-tile.normal[3*i+1])/255+.021*(h(x,y-1)-h(x,y+1)))
      data[4*i+2]=byte(.128*tile.rough[i]-.033*tile.h[i]+(gravel?0:.036*rubber.rough[i]))
      data[4*i+3]=byte(.133*tile.albedo[i]+.044*tile.h[i])
    }
    await sharp(data,{raw:{width:n,height:n,channels:4}}).png({compressionLevel:9})
      .toFile(join(out,label+'-'+n+'.png'))
  }
}
