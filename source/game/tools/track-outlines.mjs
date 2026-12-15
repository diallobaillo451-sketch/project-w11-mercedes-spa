// node tools/track-outlines.mjs /path/to/gh-pages
import {readFileSync,writeFileSync} from 'node:fs'
import {CIRCUITS} from '../src/core/circuit.ts'
const paths={}
for(const c of Object.values(CIRCUITS)){
 const {cx,cz}=JSON.parse(readFileSync((process.argv[2]||'public')+'/'+c.trackDir+'surface.json','utf8'))
 const lo=Math.min(...cx), top=Math.min(...cz), w=Math.max(...cx)-lo,h=Math.max(...cz)-top
 const scale=Math.min(148/w,84/h)
 const pts=[]
 for(let i=0;i<cx.length;i+=Math.max(1,Math.floor(cx.length/320))){
   const x=Math.round(80+(cx[i]-lo-w/2)*scale), y=Math.round(48+(cz[i]-top-h/2)*scale)
   if(pts.at(-1)!==x+','+y)pts.push(x+','+y)
 }
 paths[c.id]='M'+pts.join(' ')+'Z'
}
writeFileSync('src/ui/outlines.json',JSON.stringify(paths,null,2)+'\n')
