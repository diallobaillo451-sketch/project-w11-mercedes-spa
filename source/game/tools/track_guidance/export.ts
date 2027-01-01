// node tools/track_guidance/export.ts /tmp/w11-lines
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {CIRCUITS} from '../../src/core/circuit.ts'
import {TrackSurface} from '../../src/track/surface.ts'
import {buildRacingLine} from '../../src/track/racingLine.ts'

const dir=process.argv[2]
if(!dir)throw Error('Provide a scratch directory')
mkdirSync(dir,{recursive:true})
for(const {id,trackDir} of Object.values(CIRCUITS)) {
  const root=join(process.env.W11_ASSETS??'public',trackDir)
  const meta=JSON.parse(readFileSync(join(root,'surface.json'),'utf8'))
  const bin=readFileSync(join(root,'surface.bin'))
  const t=new TrackSurface(meta,new Uint16Array(bin.buffer,bin.byteOffset,bin.length/2))
  const l=buildRacingLine(t,1600,id==='barcelona'?.9:1,id==='yas'?2:.95,id)
  const ribbon=Array.from({length:t.N},(_,i)=>
    [t.cx[i],t.cz[i],t.cy[i],t.wl[i],t.wr[i],t.wlR[i],t.wrR[i],l.e[i]].map(x=>+x.toFixed(2)))
  writeFileSync(join(dir,'track-'+id+'.gz'),gzipSync(JSON.stringify({L:t.length,ds:t.ds,ribbon})))
}
