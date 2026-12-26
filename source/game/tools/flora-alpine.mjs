// Run after flora-atlas.mjs. Spielberg's long strips follow the actual terrain.
// Bake a seamless spruce / hardwood edge for those strips, never the mountain
// mesh itself. Keep the lower canopy closed where successive strips overlap.
import sharp from 'sharp'
import { breadth, random } from '../src/render/flora/botany.ts'

const dir=process.env.FLORA_OUT??'public/assets/flora66'
const source=await sharp(dir+'/crown.webp').ensureAlpha().raw().toBuffer()
const W=2048,H=256,pixels=Buffer.alloc(W*H*4)
const roll=random(35081)
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const noise=roll()*16
  pixels.set([40+noise,58+noise,37+noise,y>H*.46?255:0],4*(x+y*W))
}
for(let layer=0;layer<5;layer++){
  const n=layer===0?94:79
  for(let j=0;j<n;j++){
    const t=(j+roll())/n,phase=t*2*Math.PI
    const clearing=.5+.35*Math.sin(phase*3)+.15*Math.sin(phase*7)
    const kind=roll()<.92-.09*layer-.19*clearing?0:roll()<.7?1:5
    const slot=(kind*2+(roll()<.5?1:0))
    const gain=(.71+.52*roll())*(.87+.22*clearing)
    const size=H*(.87+.36*roll()-.071*layer)
    const width=size*breadth[kind]*(.75+.29*roll())
    const y0=H*(.024+.128*clearing+.146*layer+.145*roll())-.06*size
    const x0=t*W-width*.5
    for(let v=0;v<size;v++){
      const y=Math.floor(y0+v)
      if(y<0||y>=H)continue
      const row=(2+(slot>>3))*256+Math.floor(v/size*256)
      for(let u=0;u<width;u++){
        const col=(slot%8)*256+Math.floor(u/width*256)
        const i=4*(row*2048+col)
        if(source[i+3]<102)continue
        const k=4*(y*W+((Math.floor(x0+u)+W)%W))
        const light=gain*(.76+.24*u/width)*(.89+.21*roll())
        for(let c=0;c<3;c++)pixels[k+c]=Math.min(255,source[i+c]*light)
        pixels[k+3]=255
      }
    }
  }
}
await sharp(pixels,{raw:{width:W,height:H,channels:4}}).resize(1024,128)
  .webp({quality:93,alphaQuality:100}).toFile(dir+'/alpine.webp')
