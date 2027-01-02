// node tools/flora-atlas.mjs [species count]. Deterministic branch and bark
// textures plus orthographic renders of botany.ts, no external art dependency.
import {specimen,breadth,random,species} from '../src/render/flora/botany.ts'
import sharp from 'sharp'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {FloatType} from 'three'
const S=256,W=S*8,H=S*4,A=Buffer.alloc(W*H*4),M=Buffer.alloc(W*H*3,128)
// Mature blades and new growth in sRGB. Vary pigment independently from
// light. Do not bake yellow sun, white glints or tinted skylight into albedo.
const rgb=[[64,87,68],[83,104,64],[76,93,65],[85,109,66],[77,105,58],[91,112,74],[84,107,89],[63,97,62]]
const tips=[[95,112,81],[118,134,80],[107,119,75],[121,139,90],[120,143,68],[128,142,90],[107,130,101],[98,132,72]]
const K=Number(process.argv[2]||species.length)
const clamp=(v)=>Math.max(0,Math.min(255,Math.round(v)))
const pixel=(cell,x,y)=>(cell%8*S+x)+(Math.floor(cell/8)*S+y)*W
const bark=[111,89,66]
function set(p,c,g,nx,ny,rough){
  for(let i=0;i<3;i++)A[p*4+i]=clamp(c[i]*g)
  A[p*4+3]=255;M[p*3]=clamp(128+nx*113);M[p*3+1]=clamp(128+ny*113);M[p*3+2]=clamp(rough)
}
for(let cell=0;cell<K;cell++){
  const rand=random(72+cell*1681),needles=cell===0||cell===2,palm=cell===4
  function pen(x,y,X,Y,r,c,g,nx,ny){
    const L=Math.max(1,Math.hypot(X-x,Y-y)),dx=(X-x)/L,dy=(Y-y)/L
    for(let i=0;i<=L;i+=.75){
      const size=r*(.2+.8*Math.sin(i/L*Math.PI)**.65)
      for(let j=-size;j<=size;j+=.65){
        const u=Math.round(x+dx*i-dy*j),v=Math.round(y+dy*i+dx*j)
        if(u<5||v<5||u>S-6||v>S-6)continue
        set(pixel(cell,u,v),c,g*(1+.09*j/size+.085*rand()),nx+.14*j/size,ny,c===bark?234:195+rand()*40)
      }
    }
  }
  function blade(x,y,angle,d,r,t,l){
    const young=Math.min(1,Math.max(0,t*.84+.36*rand()-.29))
    const c=rgb[cell].map((v,i)=>v+(tips[cell][i]-v)*young)
    pen(x,y,x+d*Math.cos(angle),y+d*Math.sin(angle),r,c,l,.86*rand()-.43,.9*rand()-.45)
  }
  pen(6,128,240,130,palm?2.7:1.55,bark,.79,0,.2)
  const twigs=palm?65:needles?19:15
  for(let k=0;k<twigs;k++){
    const t=(k+rand())/twigs,sgn=k%2?-1:1, x=7+t*222,y=128+Math.sin(3*t)*2
    const L=(.53+.47*rand())*Math.pow(Math.sin(.17+t*2.94),.48)
    const X=Math.min(234,x+(palm?66:34+rand()*41)*L),Y=y+sgn*(palm?119:96)*L
    const lum=.71+.09*t+.28*rand()
    if(palm){
      blade(x,y,Math.atan2(Y-y,X-x),Math.hypot(X-x,Y-y),1.25+1.26*rand(),t,lum)
      continue
    }
    pen(x,y,X,Y,1.06,bark,lum*.74,.04,.22)
    const sprays=needles?11:8
    for(let q=0;q<sprays;q++){
      const s=(q+rand())/sprays,mx=x+(X-x)*s,my=y+(Y-y)*s
      const ang=Math.atan2(Y-y,X-x)+(q%2?1:-1)*(.48+.91*rand())
      const length=(.44+.56*rand())*(needles?34:39)
      const bx=mx+Math.cos(ang)*length,by=my+Math.sin(ang)*length
      pen(mx,my,bx,by,.83,bark,lum*.72,.1,.15)
      const glow=lum*(.78+.32*rand())
      for(let j=0;j<(needles?22:9);j++){
        const f=.1+.9*rand(),u=mx+(bx-mx)*f,v=my+(by-my)*f
        const a=ang+(j%2?1:-1)*(.35+rand()*1.27),d=(.55+rand()*.55)*(needles?14:cell===6?20:14)
        blade(u,v,a,d,needles?.83:cell===6?1.86:2.1+rand()*1.95,.35*t+.65*f,glow*(.73+.52*rand()))
      }
    }
  }
}
for(let k=0;k<4;k++){
  const r=random(k+41)
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){
    const u=x+1.6*Math.sin(y*.086+x*.031)+Math.sin(y*.17)
    const line=Math.sin(u*(.23+.082*k)+Math.cos(u*.17)+y*.009+Math.cos(y*.055+x*.04)*2)
    const l=.67+.17*line-.16*(line<-.81?1:0)+.13*Math.sin(u*1.52+y*.092)+.09*Math.sin(u*.134)+.22*r()
    set(pixel(8+k,x,y),bark,l,.3*line,r()*.28,225)
  }
}
// ATLAS CC0 sources (ambientCG + Poly Haven), see flora-sources.py.
const input=process.env.ATLAS_DIR
if(!input&&K===species.length)throw Error('Set ATLAS_DIR for the production atlas')
if(input){
  for(const [index,name] of ['Bark001','Grass004','Moss002','Ground023','Ground031'].entries()){
    const load=map=>sharp(input+'/'+name+'_1K-JPG_'+map+'.jpg').resize(S,S).removeAlpha().toColourspace('srgb').raw().toBuffer()
    const [albedo,nrm,rough,ao]=await Promise.all([load('Color'),load('NormalGL'),load('Roughness'),index?load('AmbientOcclusion'):null])
    for(let y=0;y<S;y++)for(let x=0;x<S;x++){
      const k=(y*S+x)*3
      for(let j=0;j<(index?1:4);j++){
        const p=pixel(index?11+index:8+j,x,y)
        const gain=ao?.[k]??255
        for(let c=0;c<3;c++){
          const base=albedo[k+c]*(.68+.32*gain/255)
          A[4*p+c]=clamp(index?base:base*(.53+j*.047)+.2*A[4*p+c])
        }
        A[4*p+3]=255
        M[3*p]=nrm[k];M[3*p+1]=nrm[k+1];M[3*p+2]=rough[k]
      }
    }
  }
  // Integrate the upper and lower hemispheres with solid-angle and cosine
  // weights. Only chromaticity is used, exposure and sun belong to the game.
  const lights={}
  for(const name of ['forest_slope','goegap','table_mountain_1','kloofendal_43d_clear','overcast_soil','autumn_park','rural_asphalt_road','shanghai_bund']){
    const buf=readFileSync(input+'/'+name+'_1k.hdr')
    const {width,height,data}=new HDRLoader().setDataType(FloatType).parse(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length))
    const lobes=[[0,0,0],[0,0,0]]
    for(let y=0;y<height;y++){
      const theta=Math.PI*(y+.5)/height,w=Math.abs(Math.sin(theta)*Math.cos(theta))
      for(let x=0;x<width;x++)for(let c=0;c<3;c++)lobes[+(y>=height/2)][c]+=w*data[4*(y*width+x)+c]
    }
    lights[name]=lobes.map(([r,g,b])=>[r,g,b].map(v=>+(v/(.213*r+.715*g+.072*b)).toFixed(4)))
  }
  writeFileSync('src/render/flora/light.json',JSON.stringify(lights,null,2)+'\n')
}
// Z-buffer bake. The distant atlas uses the exact branch positions, AO
// gradients and botanical proportions of the close model.
for(let id=0;id<K*2;id++){
  const kind=id>>1,g=specimen(kind,id%2,0),{position:P,normal:N,uv:U,canopy:C}=g.attributes
  const depth=new Float32Array(S*S).fill(-100)
  const point=i=>[S*(.5+P.getX(i)/breadth[kind]*.79),S*(.95-P.getY(i)*.884),P.getZ(i)]
  for(let j=0;j<g.index.count;j+=3){
    const [a,b,c]=g.index.array.slice(j,j+3),[x,y,z]=point(a),[X,Y,Z]=point(b),[q,r,s]=point(c)
    const den=(Y-r)*(x-q)+(q-X)*(y-r)
    if(Math.abs(den)<.002)continue
    for(let iy=Math.max(4,Math.floor(Math.min(y,Y,r)));iy<=Math.min(S-5,Math.ceil(Math.max(y,Y,r)));iy++)
    for(let ix=Math.max(4,Math.floor(Math.min(x,X,q)));ix<=Math.min(S-5,Math.ceil(Math.max(x,X,q)));ix++){
      const f=((Y-r)*(ix-q)+(q-X)*(iy-r))/den,h=((r-y)*(ix-q)+(x-q)*(iy-r))/den,l=1-f-h
      if(Math.min(f,h,l)<-.001)continue
      const d=z*f+Z*h+s*l,k=iy*S+ix
      if(d<depth[k])continue
      const sample=(t,v)=>t.array[a*t.itemSize+v]*f+t.array[b*t.itemSize+v]*h+t.array[c*t.itemSize+v]*l
      const tex=Math.floor(sample(U,0)*W)+W*Math.floor(sample(U,1)*H)
      if(!A[tex*4+3])continue
      depth[k]=d
      const p=pixel(id+16,ix,iy),shade=sample(C,0)
      for(let i=0;i<3;i++)A[4*p+i]=clamp(A[4*tex+i]*shade**.455)
      A[4*p+3]=255
      for(let i=0;i<2;i++)M[3*p+i]=clamp(128+sample(N,i)*90+(M[3*tex+i]-128)*.35)
      M[3*p+2]=M[3*tex+2]
    }
  }
}
const dir=process.env.FLORA_OUT??'public/assets/flora66'
mkdirSync(dir,{recursive:true})
// Keep chroma and tangent normals in the transparent margin. The shader
// compensates for diminishing alpha coverage on the lower mip levels.
const used=new Uint8Array(W*H)
for(let i=0;i<used.length;i++)used[i]=A[i*4+3]?1:0
for(let d=1;d<=5;d++)for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
  const i=x+y*W
  if(used[i])continue
  for(const j of [i-1,i+1,i-W,i+W])if(used[j]===d){
    for(let k=0;k<3;k++){ A[i*4+k]=A[j*4+k];M[i*3+k]=M[j*3+k] }
    used[i]=d+1;break
  }
}
for(const [name,buf,channels] of [['crown',A,4],['surface',M,3]]){
  const result=await sharp(buf,{raw:{width:W,height:H,channels}}).webp({quality:93,alphaQuality:100,effort:5}).toFile(dir+'/'+name+'.webp')
  console.log(name,result.size)
  if(name==='crown')await sharp(buf,{raw:{width:W,height:H,channels}}).resize(W/2,H/2).webp({quality:95,alphaQuality:100}).toFile(dir+'/compact.webp')
}
