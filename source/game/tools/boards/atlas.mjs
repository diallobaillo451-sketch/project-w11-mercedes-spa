// Bake print colours, UV bleed and edge detail offline. One vertical sheet,
// 16 independent rows. The last row is reserved for the gantry metalwork.
// node tools/boards/atlas.mjs INPUT_DIR public/assets/boards96
// Use the original filenames and checksums from sources.json in INPUT_DIR.
import sharp from 'sharp'
import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
const [dir,out]=process.argv.slice(2)
const inks=[
 ['Pirelli','#ffda00',758,76],['Rolex','#006240',346,85],
 ['Aramco','#0879bd',736,74],['Singapore','#09275b',579,81],
 ['Petronas','#00a798',801,64],['GulfAir','#0c214f',564,82],
 ['Etihad','#161619',552,78],['Lenovo','#d42124',616,82],
 ['DHL','#ffcc00',910,70],['MSC','#111d3a',510,82],
 ['Qatar','#610d31',649,80],['Allianz','#003b86',611,74],
 ['ING','#fffaf3',527,73],['AWS','#151e33',296,83],
 ['Bridgestone','#fbfaf6',861,56],['Steel','#333640',0,0]
]
let overlays=[]
for(const [i,[name,paper,w,h]] of inks.entries()){
 const y=i*128
 const gradient=name==='Aramco'?'<linearGradient id="tone"><stop stop-color="#0479bb"/><stop offset="0.5" stop-color="#00a0aa"/><stop offset="1" stop-color="#0479bb"/></linearGradient>':''
 const base=`<svg width="1024" height="128" xmlns="http://www.w3.org/2000/svg"><defs>${gradient}</defs><rect width="1024" height="128" fill="${gradient?'url(#tone)':paper}"/></svg>`
 overlays.push({input:Buffer.from(base),left:0,top:y})
 if(!w)continue
 const file=join(dir,name+(existsSync(join(dir,name+'.svg'))?'.svg':'.png'))
 const {data,info}=await sharp(readFileSync(file),{density:288}).resize(2048).ensureAlpha().raw().toBuffer({resolveWithObject:true})
 const width=info.width,height=info.height
 for(let k=0;k<data.length;k+=4){
   const [r,g,b]=data.subarray(k,k+3)
   const x=(k/4%width)/width, v=Math.floor(k/4/width)/height
   if(name==='Aramco' && (x<.34 || x>.69 || v<.762) ||
      name==='Petronas' && v<.84 ||
      name==='Pirelli' && g>99 || name==='Lenovo' && g<91 ||
      name==='DHL' && g>100) data[k+3]=0
   if(name==='Rolex'){
     data[k]=235;data[k+1]=188;data[k+2]=73
   }else if(['Aramco','Qatar','Petronas','Allianz','MSC','Etihad','Lenovo'].includes(name) ||
     name==='GulfAir' && b>=r || name==='Singapore' && b>=r || name==='AWS' && b>=r){
     data[k]=252;data[k+1]=251;data[k+2]=246
   }
 }
 const trimmed=await sharp(data,{raw:info}).trim({threshold:8}).png().toBuffer()
 const img=await sharp(trimmed).resize(w,h,{fit:'fill'}).png().toBuffer()
 overlays.push({input:img,left:Math.floor((1024-w)/2),top:y+Math.floor((128-h)/2)})
 const edges=`<svg width="1024" height="128" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="shade" x2="0" y2="1">
  <stop stop-color="#fff" stop-opacity=".17"/><stop offset=".25" stop-color="#fff" stop-opacity="0"/>
  <stop offset=".68" stop-opacity="0"/><stop offset="1" stop-opacity=".35"/></linearGradient></defs>
  <rect width="1024" height="128" fill="url(#shade)"/>
  <path d="M1 0V128" stroke="#151617" stroke-opacity=".33" stroke-width="2"/>
  <path d="M4 0V128" stroke="#fff" stroke-opacity=".17" stroke-width="2"/>
  <g fill="#292b30" opacity=".58"><circle cx="13" cy="21" r="2.7"/><circle cx="13" cy="107" r="2.7"/><circle cx="1011" cy="21" r="2.7"/><circle cx="1011" cy="107" r="2.7"/></g></svg>`
 overlays.push({input:Buffer.from(edges),left:0,top:y})
}
const sheet=await sharp({create:{width:1024,height:2048,channels:3,background:'#222'}}).composite(overlays).png().toBuffer()
for(const size of [512,1024])await sharp(sheet).resize(size).removeAlpha().webp({quality:95,smartSubsample:true}).toFile(join(out,'print-'+size+'.webp'))
