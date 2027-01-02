// One full revolution. Bake once, never run in a frame or on game startup.
// R/G = tangent normal XY of transverse tears, B = blister depth,
// A = pickup height with a non-zero baseline (avoid transparent RGB loss).
import sharp from 'sharp'
import {fileURLToPath} from 'node:url'

const width=1024, height=256, size=width*height
const tear=new Float32Array(size), pit=new Float32Array(size), pebble=new Float32Array(size)
let seed=0x488713
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
const clamp=x=>Math.max(0,Math.min(1,x))
const index=(x,y)=>(x+width)%width+Math.min(height-1,Math.max(0,y))*width

// Ragged, discontinuous shear ridges and short folds. Scatter both the
// lateral angle and the spacing, with multiple ridges in each local patch.
for(let i=0;i<1850;i++){
  const u=random()*width, v=random()*height
  const len=2+random()**2*18, thick=.55+random()*1.25, tilt=(random()-.5)*1.3
  const strength=.15+random()*.85
  for(let y=Math.floor(v-len);y<v+len;y++){
    const t=(y-v)/len, centre=u+(y-v)*tilt+1.4*Math.sin(5*t+i)+.8*random()
    for(let x=Math.floor(centre-2*thick);x<centre+2*thick;x++){
      const d=(x-centre)/thick
      tear[index(x,y)]+=strength*(1-t*t)*Math.exp(-d*d*1.6)*(.62+.52*random())
    }
  }
}
// Irregular pits in hot patches and loose pellets on top. Heights for
// these two layers are independently gated by the simulation in the shader.
for(const holes of [true,false]){
  for(let i=0;i<(holes?76:153);i++){
    const u=random()*width, v=holes ? 24+208*random() : height*random()
    for(let j=0;j<2+random()*9;j++){
      const x0=u+70*(random()-.5),y0=v+40*(random()-.5)
      const radius=.85+random()**2*(holes?4.7:3.2)
      const rw=radius*(.75+1.1*random()), strength=.6+.4*random()
      for(let y=Math.floor(y0-radius*1.5);y<=y0+radius*1.5;y++){
        if(y<0||y>=height)continue
        for(let x=Math.floor(x0-1.6*rw);x<=x0+1.6*rw;x++){
          const dx=(x-x0)/rw,dy=(y-y0)/radius, d=dx*dx+dy*dy
          const value=clamp((1.1-d+random()*.38)* (holes?1.7:.94))*strength
          const target=holes?pit:pebble, k=index(x,y)
          target[k]=Math.max(target[k],value)
        }
      }
    }
  }
}
const data=Buffer.alloc(size*4)
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const k=index(x,y)
  const dx=(tear[index(x-1,y)]-tear[index(x+1,y)])*.8+(random()-.5)*.11
  const dy=(tear[index(x,y-1)]-tear[index(x,y+1)])*.67+(random()-.5)*.1
  const scale=127/Math.hypot(dx,dy,1)
  data[4*k]=Math.round(128+scale*dx)
  data[4*k+1]=Math.round(128+scale*dy)
  data[4*k+2]=Math.round(pit[k]*255)
  data[4*k+3]=64+Math.round(191*pebble[k])
}
await sharp(data,{raw:{width,height,channels:4}}).png({compressionLevel:9})
  .toFile(fileURLToPath(new URL('../public/fx/tyre-relief87.png',import.meta.url)))
