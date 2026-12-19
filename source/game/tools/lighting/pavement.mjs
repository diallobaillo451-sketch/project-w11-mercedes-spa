// node tools/lighting/pavement.mjs — a periodic 8 × 24 m scan substitute.
// R: fines, exposed aggregate and density. G: longitudinal polishing.
// B: fractures and sealed joints. All channels encode data, never sRGB.
import sharp from 'sharp'
import { mkdirSync } from 'node:fs'

const width=512, height=768, pixels=Buffer.alloc(width*height*3)
const clamp=x=>Math.min(1,Math.max(0,x))
const smooth=x=>x*x*(3-2*x)
const lerp=(a,b,t)=>a+(b-a)*t
function rand(x,y,seed) {
  let n=Math.imul(x,1597334677)^Math.imul(y,3812015801)^Math.imul(seed,972663749)
  n=Math.imul(n^(n>>>16),2246822507)
  return ((n^(n>>>13))>>>0)/4294967296
}
function field(x,y,w,h,seed) {
  const a=x*w,b=y*h,i=Math.floor(a),j=Math.floor(b)
  const p=(u,v)=>rand((u%w+w)%w,(v%h+h)%h,seed)
  const f=smooth(a-i)
  return lerp(lerp(p(i,j),p(i+1,j),f),lerp(p(i,j+1),p(i+1,j+1),f),smooth(b-j))-.5
}
for(let j=0;j<height;j++) for(let i=0;i<width;i++){
  const u=(i+.5)/width,v=(j+.5)/height
  const w=field(u,v,17,58,4), grit=rand(i,j,7)-.5
  const x=u+.012*w+.023*field(u,v,6,14,9)
  const y=v+.007*field(u,v,15,37,18)
  const bed=field(x,y,6,19,51)*.41+w*.28+field(x,y,60,159,67)*.32
  const rock=field(u,v,210,364,27)*.35+grit*.38
  const roll=field(u,v,16,3,17)*.54+field(u+.0009*w,v,63,7,48)*.35+
    field(u,v,220,12,24)*.29+field(u,v,398,41,89)*.19
  // Warped hairline, with gaps and a mix of fresh and older seals.
  const path=field(x,y,4,11,5)+.095*w+.045*field(x,y,73,137,19)+.014*grit
  const fracture=clamp(1.3-62*Math.abs(path))*smooth(clamp(field(u,v,5,12,65)*3.5-.07))
  const seal=clamp(1.65-225*Math.abs(u-.43+.003*w+.0019*grit))*smooth(clamp(.3+field(u,v,1,6,91)*2))
  const k=(j*width+i)*3
  pixels[k]=Math.round(255*clamp(.5+bed+rock))
  pixels[k+1]=Math.round(255*clamp(.5+roll))
  pixels[k+2]=Math.round(255*clamp(fracture+.85*seal))
}
mkdirSync('public/lighting',{recursive:true})
await sharp(pixels,{raw:{width,height,channels:3}}).webp({lossless:true,effort:5}).toFile('public/lighting/pavement.webp')
