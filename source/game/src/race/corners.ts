import type { RacingLine } from '../track/racingLine.ts'

/** Indices along the closed ribbon. These are geometric turns, not the
 * organiser's numbered corners. A complex can have several apexes. */
export interface Turn {
  entry:number
  apex:number
  exit:number
  direction:number
  angle:number
}

/** Resolve the phases once per track. A single shared pair of curves keeps
 * the reduced and physical cars on the same line during an LOD change. */
export function readCorners(line:RacingLine){
  const {N,ds,k,e}=line
  const bias=new Float32Array(N),release=new Float32Array(N)
  const turns:Turn[]=[]
  const wrap=(i:number)=>(i%N+N)%N
  const radius=Math.min(Math.floor(N/4),Math.max(1,Math.round(7/ds)))
  const smooth=new Float32Array(N)
  let start=0,sum=0
  for(let j=-radius;j<=radius;j++)sum+=k[wrap(j)]
  for(let i=0;i<N;i++){
    smooth[i]=sum/(2*radius+1)
    if(Math.abs(smooth[i])<Math.abs(smooth[start]))start=i
    sum+=k[wrap(i+radius+1)]-k[wrap(i-radius)]
  }
  // Start on a straight, even when the timing line cuts a corner. Reject
  // short spikes from kerbs by integrating heading over the whole bend.
  for(let p=start;p<start+N;){
    const sign=Math.sign(smooth[wrap(p)])
    if(Math.abs(smooth[wrap(p)])<.00155){p++;continue}
    const from=p
    let angle=0,peak=0
    while(p<start+N && sign*smooth[wrap(p)]>=.00155){
      const bend=sign*smooth[wrap(p++)]
      angle+=bend*ds
      peak=Math.max(peak,bend)
    }
    const length=p-from
    if(angle<.185 || length*ds<11 || peak<.0026)continue
    let best=-Infinity,apex=from
    for(let n=0;n<length;n++){
      const i=wrap(from+n)
      // Prefer the inside clipping point over a curvature spike on entry.
      const score=sign*(smooth[i]/peak+.08*e[i])-.65*(n/length-.52)**2
      if(score>best){best=score;apex=from+n}
    }
    const before=Math.max(1,apex-from),after=Math.max(1,p-1-apex)
    turns.push({entry:wrap(from),apex:wrap(apex),exit:wrap(p-1),direction:sign,angle})
    // V-shaped drivers delay turn-in and hold the inside later. Fade the
    // distinction in very tight corners where steering lock is the limit.
    const space=Math.min(1,length*ds/85,Math.max(0,(.063-peak)/.029))
    for(let j=from;j<p;j++){
      const i=wrap(j),phase=(j-apex)/(j<apex?before:after)
      bias[i]=sign*space*Math.sin(Math.PI*phase)
      if(phase>0)release[i]=space*Math.sin(Math.PI*phase)
    }
  }
  turns.sort((a,b)=>a.apex-b.apex)
  const next=new Int16Array(N)
  let cursor=turns.length-1
  for(let i=N-1;i>=0;i--){
    if(cursor>=0 && i===turns[cursor].apex)cursor--
    next[i]=turns.length?(cursor+1)%turns.length:-1
  }
  return {turns,bias,release,next}
}
