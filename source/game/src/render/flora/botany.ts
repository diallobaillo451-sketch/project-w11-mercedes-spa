import * as T from 'three'

// One metre high in local space. The same geometry drives the offline orthographic
// bake and the two near LODs. UVs count down from the top left of a WebP atlas.
export const species = ['spruce','oak','stonePine','plane','palm','poplar','gum','rainTree'] as const
export type Species = typeof species[number]
export const breadth=[.44,.83,.94,.76,.67,.36,.78,1.04]
export const sway=[.63,.88,.67,1,1.35,1.16,1.13,.98]
export function random(seed:number) {
  let n=seed|0
  return ()=>{n=Math.imul(n,1664525)+1013904223|0;return (n>>>0)/4294967296}
}
export const cellUV=(slot:number,u:number,v:number)=>[(slot%8+.025+.95*u)/8,(Math.floor(slot/8)+.025+.95*v)/4]
export function specimen(kind:number,variant:number,level:number){
  const rand=random(3038+kind*1021+variant*7391)
  const p:number[]=[],n:number[]=[],uv:number[]=[],leaf:number[]=[],idx:number[]=[]
  const V=T.Vector3, up=new V(0,1,0),twist=rand()*6.28, wide=breadth[kind]
  const conifer=kind===0,palm=kind===4,pine=kind===2
  const bottom=[.105,.255,.53,.27,.87,.16,.34,.36][kind]+variant*.032
  const lean=(rand()-.5)*(palm?.24:conifer?.04:.13)
  function stem(t:number){
    return new V(t*lean+.011*Math.sin(t*7+twist)*t,t,.018*Math.sin(t*5+twist)*t)
  }
  function vertex(v:T.Vector3,normal:T.Vector3,slot:number,u:number,w:number,ao:number,flex:number){
    p.push(...v.toArray()); n.push(...normal.normalize().toArray())
    uv.push(...cellUV(slot,u,w));leaf.push(ao,flex)
  }
  function limb(a:T.Vector3,b:T.Vector3,ra:number,rb:number,count:number,start:number,end:number){
    const d=b.clone().sub(a).normalize(),x=d.clone().cross(new V(0,0,1)).normalize(),z=d.clone().cross(x)
    const s=p.length/3
    for(let i=0;i<=count;i++){
      const u=i/count,angle=u*Math.PI*2
      const dir=x.clone().multiplyScalar(Math.cos(angle)).addScaledVector(z,Math.sin(angle))
      vertex(a.clone().addScaledVector(dir,ra),dir,8+(kind%4),u,start,.63,0)
      vertex(b.clone().addScaledVector(dir,rb),dir,8+(kind%4),u,end,.74,0)
      const k=s+i*2
      if(i)idx.push(k-2,k,k-1,k-1,k,k+1)
    }
  }
  const rings=level===0?8:4
  const top=palm?.91:pine?.83:conifer?.994:.86
  const R=(t:number)=> (palm?.011:.014)*(1+(1-Math.min(1,t*9))*.52)*(1-(palm?.25:.89)*t)
  for(let i=0;i<rings;i++){
    const t=i/rings, b=(i+1)/rings, low=i?t*top:-.055
    limb(stem(low),stem(b*top),R(Math.max(0,low)),R(b*top),level===0?8:5,t,b)
  }
  // Whorls on conifers, high umbrellas on stone pines, arched fronds
  // on palms. Irregular scaffold forks support broadleaf sprays.
  const count=[66,45,38,44,22,44,39,45][kind]
  for(let i=0;i<count;i++){
    const t=i/(count-1),angle=twist+i*2.39996+.59*(rand()-.5)
    const radial=new V(Math.cos(angle),0,Math.sin(angle)), across=new V(-radial.z,0,radial.x)
    const scatter=rand(),curl=rand()-.5
    const base=bottom+t*(top-bottom)
    const r=wide*.5*(.69+.37*rand())
    let a=stem(base),end:T.Vector3,span:number,bend:number
    if(conifer){
      const ext=r*(.045+.955*Math.pow(1-t,.79))*(.78+.38*scatter)
      end=a.clone().addScaledVector(radial,ext).addScaledVector(up,ext*(.64*t-.21+curl*.66))
      span=.021+.54*ext; bend=-.018*(1-t)
    }else if(palm){
      const ext=r*(1-.79*t*t)
      end=a.clone().addScaledVector(radial,ext).addScaledVector(up,(t-.67)*.31+curl*.05)
      span=.035+.17*ext;bend=.083
    }else{
      // Neighbouring leaders share an asymmetry. Long, low lateral forks
      // for oaks, narrow upright poplars, high open crowns for eucalypts.
      const lobe=Math.sin(angle*3+twist)+.49*Math.sin(angle*5-twist)
      const k=t*.84+scatter*.16
      const umbrella=pine||kind===7
      const profile=umbrella?Math.pow(1-k,.36):Math.pow(Math.sin(.79+2.33*k),kind===5?.52:.39)
      const ext=r*(.09+.91*profile)*(.98+.14*lobe)
      const y=bottom+(1-bottom)*(.07+.89*(umbrella?Math.sqrt(k):k))+curl*.155+.057*lobe*(1-t)
      const fork=stem(Math.max(.12,base-(pine?.28:.19)))
      end=a.clone().addScaledVector(radial,ext);end.y=y
      a.lerp(end,.33+.24*scatter);a.y-=.024+scatter*(kind===5?.093:.037)
      a.addScaledVector(across,curl*wide*.18)
      const elbow=fork.clone().lerp(a,.55).addScaledVector(up,curl*.10).addScaledVector(across,.036*lobe)
      if(!level){
        limb(fork,elbow,.007,.004,3,.1,.56);limb(elbow,a,.004,.0018,3,.56,.98)
      }else if(i%2===0)limb(fork,a,.006,.002,3,.18,.98)
      span=(.156+rand()*.122)*(kind===5?.58:kind===6?.82:1)
      bend=.016+.03*scatter
    }
    const ao=.66+.24*t+rand()*.17
    // Keep eight foliage triangles per limb. Fork the lateral sprays from
    // the branch instead of crossing two large planes at the same tip.
    const sides=level?1:palm?2:3
    for(let side=0;side<sides;side++){
      const tip=end.clone(),start=a.clone()
      if(side&&!palm){
        const sign=side===1?-1:1
        start.lerp(end,.13+.27*scatter)
        tip.lerp(a,.09+.32*(side===1?scatter:1-scatter))
        tip.addScaledVector(across,sign*span*(conifer?.38:.38+curl*.27))
        tip.y+=span*(conifer?-.46+.22*sign*curl:sign*(.23+.24*curl)-.04)
      }
      const tilt=palm?curl*.65:(side?side===1?-1.15:1.04:0)+curl*1.12+(level&&i%2?.94:.18)
      const sideVec=across.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(up,Math.sin(tilt))
      // Avoid grazing folds where an oblique fork and its width axis align.
      if(!palm){
        const axis=tip.clone().sub(start).normalize()
        sideVec.addScaledVector(axis,-sideVec.dot(axis)).normalize()
      }
      const half=span*(level?1.37:side?.82:1)*.5
      const steps=level?1:palm?4:side?1:2
      const first=p.length/3
      for(let j=0;j<=steps;j++){
        const d=j/steps,m=start.clone().lerp(tip,d)
        m.y+=Math.sin(Math.PI*d)*bend
        for(const sign of [-1,1]){
          const v=m.clone().addScaledVector(sideVec,sign*half)
          const normal=radial.clone().multiplyScalar(.33+.24*d).addScaledVector(across,sign*.36).addScaledVector(up,.4+.53*t+.12*sign)
          vertex(v,normal,kind,d,(sign+1)*.5,ao*(.72+.33*d),(.05+.95*d)*sway[kind])
        }
        const k=first+j*2
        if(j)idx.push(k-2,k-1,k,k,k-1,k+1)
      }
    }
  }
  const g=new T.BufferGeometry()
  for(const [key,values,size] of [['position',p,3],['normal',n,3],['uv',uv,2],['canopy',leaf,2]] as const)
    g.setAttribute(key,new T.Float32BufferAttribute(values,size))
  g.setIndex(idx)
  return g
}
