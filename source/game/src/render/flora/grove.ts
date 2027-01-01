import * as T from 'three'
import type { CircuitId } from '../../core/circuit.ts'
import type { QualityName } from '../../quality/quality.ts'
import { species,specimen,breadth } from './botany.ts'
import { venues } from './venues.ts'
import { groveMaterials } from './material.ts'
import { canopyShade,terrainFinish } from './terrain.ts'
import { alpineGeometry } from './strips.ts'

export const budgets={
  low:    {counts:[2,8,105],pixels:[191,112,38],extra:5500,area:2.5},
  medium: {counts:[11,42,480],pixels:[88,45,19],extra:23000,area:3.4},
  high:   {counts:[21,74,720],pixels:[75,39,16],extra:40000,area:4.7},
  ultra:  {counts:[36,130,1100],pixels:[61,32,12],extra:68000,area:6.5}
}
type Site={x:number,y:number,z:number,h:number,w:number,model:number,seed:number,lod:number,next:number,fade:number,px:number,stamp:number}
type Cell={sphere:T.Sphere, trees:Site[],distance:number, tallest:number, active:number, pos:Float32Array, traits:Float32Array}
type Range=[string,number,number]
type Header={version:number,id:string,ranges:Range[]}

// Slot zero is the entire near template in local metres. The distance
// representation uses the same silhouette and pivot as the orthographic bake.
function card(level:number){
  const grid=level===2?3:1
  const p:number[]=[],n:number[]=[],uv:number[]=[],leaf:number[]=[],idx:number[]=[]
  for(let i=0;i<=grid;i++)for(let j=0;j<=grid;j++){
    const u=j/grid,v=i/grid,x=(u-.5)*.95/.79,y=(v*.95-.025)/.884
    p.push(x,y,level===2?.14*(1-4*(u-.5)**2):0)
    n.push((u-.5)*1.21,.2+(v-.41)*.84,.77)
    uv.push(u,1-v);leaf.push(1,.17)
    if(i&&j){const k=i*(grid+1)+j;idx.push(k-grid-2,k-grid-1,k,k-grid-2,k,k-1)}
  }
  const g=new T.BufferGeometry()
  for(const [a,b,size] of [['position',p,3],['normal',n,3],['uv',uv,2],['canopy',leaf,2]] as const)
    g.setAttribute(a,new T.Float32BufferAttribute(b,size))
  return g.setIndex(idx)
}

function batch(geometry:T.BufferGeometry,material:T.Material,capacity:number,level:number){
  const g=new T.InstancedBufferGeometry()
  g.setIndex(geometry.index)
  for(const a in geometry.attributes)g.setAttribute(a,geometry.attributes[a])
  const data=()=>new T.InstancedBufferAttribute(new Float32Array(4*capacity),4).setUsage(T.DynamicDrawUsage)
  const pos=data(),traits=data()
  g.setAttribute('aSite66',pos);g.setAttribute('aTrait66',traits)
  g.instanceCount=0
  const mesh=new T.Mesh(g,material)
  mesh.name='flora66_'+level
  mesh.renderOrder=3+level
  mesh.matrixAutoUpdate=false;mesh.frustumCulled=false;mesh.visible=false
  mesh.receiveShadow=level<3;mesh.castShadow=level===0
  const triangles=(g.index?.count??0)/3
  return {mesh,level,triangles,capacity,
    reset(){g.instanceCount=0},
    append(cell:Cell){
      const start=g.instanceCount*4
      pos.array.set(cell.pos,start);traits.array.set(cell.traits,start)
      g.instanceCount+=cell.trees.length
    },
    add(t:Site,amount:number){
      const k=g.instanceCount++
      if(k>=capacity)throw Error('vegetation capacity exceeded')
      pos.setXYZW(k,t.x,t.y,t.z,t.h)
      traits.setXYZW(k,level>1?t.w:t.w/breadth[t.model>>1],t.model,t.seed,amount)
    },
    upload(){
      mesh.visible=g.instanceCount>0
      if(!mesh.visible)return
      for(const a of [pos,traits]){
        a.clearUpdateRanges();a.addUpdateRange(0,4*g.instanceCount);a.needsUpdate=true
      }
    }}
}
type Batch=ReturnType<typeof batch>

export class Grove {
  group=new T.Group()
  tiles=new Set<string>()
  private cells:Cell[]=[]
  private models=new Map<number,Batch>()
  private moving:Site[]=[]
  private seen:Cell[]=[]
  private candidates:Site[]=[]
  private bins:Site[][]=Array.from({length:512},()=>[])
  private materials:ReturnType<typeof groveMaterials>
  private textures:T.Texture[]
  private readonly soil?:T.Texture
  private treeLine?:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>
  private shade:ReturnType<typeof canopyShade>
  auxiliaryBytes:number
  private profile:typeof budgets[QualityName]
  private amounts:number[]
  private far:Batch
  private clip=new T.Matrix4()
  private view=new T.Frustum()
  private eye=new T.Vector3(1e8,1e8,1e8)
  private orientation=new T.Quaternion()
  private stamp=0
  private elapsed=0
  private pressure=1
  private lastPixel=0
  private lastLoad=-1
  private maxDetail:number
  private venue:typeof venues[CircuitId]
  stats={sites:0,submitted:0,l0:0,l1:0,l2:0,l3:0,triangles:0,draws:0,casting:0,selected:0,transitions:0,ms:0,overlap:0,pressure:1}
  constructor(data:ArrayBuffer,id:CircuitId,quality:QualityName,atlas:T.Texture,surface:T.Texture|undefined,msaa:boolean,night:boolean,sector?:string,animate=true){
    const raw=new Uint8Array(data),end=raw.indexOf(10)
    if(end<0||end>16384)throw Error('Unknown forest format')
    const header:Header=JSON.parse(new TextDecoder().decode(raw.subarray(0,end)))
    const rows=new DataView(data,end+1)
    this.venue=venues[id]
    if(header.version!==66||header.id!==id||rows.byteLength%12||rows.byteLength/12>this.venue.limit)
      throw Error('Incompatible forest data')
    const cells=new Map<number,Cell>(),kinds=new Set<number>()
    let offset=0
    for(const [tile,first,count] of header.ranges){
      if(!Number.isInteger(count)||count<=0||first!==offset||this.tiles.has(tile))throw Error('Invalid forest range')
      offset+=count
      if(sector&&tile!==sector)continue
      this.tiles.add(tile)
      for(let k=first;k<first+count;k++){
        const o=k*12,x=rows.getInt16(o,true)/10,y=rows.getInt16(o+2,true)/40,z=rows.getInt16(o+4,true)/10
        const h=rows.getUint16(o+6,true)/100,w=rows.getUint16(o+8,true)/100,model=rows.getUint8(o+10),seed=rows.getUint8(o+11)
        if(model>=species.length*2||h<=0||w<=0)throw Error('Invalid tree record')
        const key=Math.floor(x/52)*65536+Math.floor(z/52)
        let cell=cells.get(key)
        if(!cell){
          cell={trees:[],sphere:new T.Sphere(),distance:0,tallest:0,active:-1,pos:new Float32Array(),traits:new Float32Array()}
          cells.set(key,cell)
        }
        cell.sphere.union(new T.Sphere(new T.Vector3(x,y+h*.5,z),.64*Math.hypot(w,h)+7))
        cell.tallest=Math.max(cell.tallest,h)
        cell.trees.push({x,y,z,h,w,model,seed,lod:3,next:3,fade:1,px:0,stamp:-1})
        kinds.add(model);this.stats.sites++
      }
    }
    if(offset*12!==rows.byteLength||!this.stats.sites)throw Error('Incomplete forest sector')
    this.cells=[...cells.values()]
    this.shade=canopyShade(this.cells.flatMap(c=>c.trees),quality==='low'?512:1024)
    for(const c of this.cells){
      c.pos=new Float32Array(c.trees.length*4);c.traits=new Float32Array(c.pos.length)
      c.trees.forEach((t,i)=>{
        // Integer byte = original seed. Fraction = half the shelter, leaving
        // room for rounding. Both draw paths now send the same packed float.
        t.seed+=.5*this.shade.shelter(t.x,t.z,t.w)
        c.pos.set([t.x,t.y,t.z,t.h],4*i);c.traits.set([t.w,t.model,t.seed,1],4*i)
      })
    }
    this.profile=budgets[quality]
    this.amounts=this.profile.counts.map(x=>Math.ceil(x*this.venue.render))
    this.maxDetail=Math.ceil(this.profile.extra*this.venue.render)
    this.soil=surface
    this.textures=surface?[atlas,surface]:[atlas]
    this.auxiliaryBytes=Math.ceil((2*this.shade.map.image.width**2+(surface?2048*1024*4:0))*4/3)
    this.group.name='forest66'
    this.materials=groveMaterials(atlas,surface,this.venue,msaa,night,animate)
    for(const model of kinds)for(const level of [0,1]){
      const b=batch(specimen(model>>1,model%2,level),this.materials.near,2*this.amounts[level],level)
      b.mesh.customDepthMaterial=this.materials.depth
      this.models.set(level*16+model,b);this.group.add(b.mesh)
    }
    for(const level of [2,3]){
      const b=batch(card(level),level===2?this.materials.far:this.materials.mass,level===2?2*this.amounts[2]:this.amounts.reduce((a,b)=>a+b)*2,level)
      this.models.set(16*level,b);this.group.add(b.mesh)
    }
    this.far=batch(card(3),this.materials.mass,this.stats.sites,3)
    this.group.add(this.far.mesh)
  }
  // Existing CORS / network / decoding fallback is atomic. Until every
  // resource is ready the renderer keeps the complete original vegetation.
  static async load(id:CircuitId,q:QualityName,msaa:boolean,night:boolean,sector?:string,animate=true){
    const base='./assets/flora66/',loader=new T.TextureLoader()
    const files=[loader.loadAsync(base+(q==='low'?'compact.webp':'crown.webp'))]
    if(q!=='low')files.push(loader.loadAsync(base+'surface.webp'))
    const alpine=id==='redbull'?files.length:-1
    if(alpine>=0)files.push(loader.loadAsync(base+'alpine.webp'))
    const binary=async(name:string)=>{
      const r=await fetch(base+name+'.bin')
      if(!r.ok)throw Error(name+' forest '+r.status)
      return r.arrayBuffer()
    }
    const hills=!sector && (id==='spa'||id==='redbull')
    const sites=hills?binary(id+'72').catch(()=>binary(id)):binary(id)
    const res=await Promise.allSettled([sites,alpine>=0?binary('alps'):null,...files] as const)
    try{
      const [data,line]=res
      if(data.status==='rejected')throw data.reason
      if(line.status==='rejected')throw line.reason
      const tex=files.map((_,i)=>{
        const v=res[i+2]
        if(v.status==='rejected')throw v.reason
        const t=v.value as T.Texture<HTMLImageElement>
        const strip=i===alpine,width=q==='low'||strip?1024:2048
        if(t.image.width!==width||t.image.height!==(strip?128:width/2))throw Error('Atlas dimensions')
        t.flipY=false;t.colorSpace=i&&!strip?T.NoColorSpace:T.SRGBColorSpace;t.anisotropy=q==='ultra'?4:2
        if(strip)t.wrapS=T.RepeatWrapping
        t.name='flora66_'+i
        return t
      })
      const geometry=line.value?alpineGeometry(line.value):undefined
      const grove=new Grove(data.value,id,q,tex[0],q==='low'?undefined:tex[1],msaa,night,sector,animate)
      if(geometry){
        const material=new T.MeshStandardMaterial({map:tex[alpine],roughness:1,side:T.DoubleSide,alphaTest:.39,alphaToCoverage:msaa})
        terrainFinish(material,grove.venue,grove.shade,grove.materials.sunlight,true,tex[0],true)
        const mesh=grove.treeLine=new T.Mesh(geometry,material)
        mesh.name='flora66_spielberg'
        mesh.renderOrder=7
        grove.group.add(mesh)
        grove.textures.push(tex[alpine])
      }
      return grove
    }catch(error){
      for(const v of res)if(v.status==='fulfilled'&&v.value instanceof T.Texture)v.value.dispose()
      throw error
    }
  }
  replaces(tile:string,name:string){return (this.tiles.has(tile)||!!this.treeLine&&tile==='base')&&this.venue.cards.test(name)}
  get wind(){return this.materials.wind}
  ground(m:T.MeshStandardMaterial,ridge:boolean){
    terrainFinish(m,this.venue,this.shade,this.materials.sunlight,ridge,this.textures[0],false,
      !ridge&&this.soil&&!m.normalMap ? {map:this.soil,wind:this.wind} : undefined)
  }
  private target(t:Site,k:number){return this.models.get(16*k+(k<2?t.model:0))!}
  private select(cam:T.PerspectiveCamera,pixel:number,load:number,cut:boolean){
    const s=this.stats
    const focal=pixel*.5*cam.projectionMatrix.elements[5]
    this.clip.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
    this.view.setFromProjectionMatrix(this.clip)
    this.eye.copy(cam.position);this.orientation.copy(cam.quaternion)
    const {x,y,z}=this.eye,stamp=++this.stamp
    const direction=cam.matrixWorld.elements
    this.candidates.length=0;this.seen.length=0;this.moving.length=0;this.far.reset()
    let area=0
    cells:for(const c of this.cells){
      const d=c.sphere.center.distanceTo(this.eye)
      c.distance=d-c.sphere.radius
      // Pad the side planes for the maximum turn between selections.
      if(c.distance>85)for(const p of this.view.planes){
        if(p.distanceToPoint(c.sphere.center)<-c.sphere.radius-.14*d)continue cells
      }
      this.seen.push(c)
    }
    this.seen.sort((a,b)=>a.distance-b.distance)
    const thresholds=this.profile.pixels
    const scale=this.pressure*(1+Math.min(load,3)*.17)
    for(const c of this.seen){
      // Entire distant cells are contiguous static records. A transitioning
      // cell stays on the individual path until its last fade finishes.
      if(c.active!==stamp-1&&c.distance>focal*c.tallest/(thresholds[2]*scale)){
        this.far.append(c);continue
      }
      for(const t of c.trees){
        const recent=t.stamp===stamp-1&&!cut
        if(!recent){t.lod=t.next=3;t.fade=1}
        t.stamp=stamp
        const d=Math.sqrt((t.x-x)**2+(t.z-z)**2+(t.y+t.h*.48-y)**2)
        const depth=(x-t.x)*direction[8]+(y-t.y-t.h*.48)*direction[9]+(z-t.z)*direction[10]
        // Keep a cheap representation for mirrors, spend geometry in front.
        t.px=focal*t.h/Math.max(1,d)*T.MathUtils.smoothstep(depth/Math.max(.01,d),-.18,.34)
        if(t.px>=thresholds[2]*scale || t.lod<3 || t.next<3){
          // One-pixel priority buckets avoid comparison-sorting entire
          // woods. Prefer an established LOD for equal projected sizes.
          const priority=Math.min(511,Math.floor(t.px*(1+.055*(3-t.next))))
          this.bins[priority].push(t)
          c.active=stamp
          area+=Math.min(.25,t.px*t.px*t.w/t.h/(pixel*pixel*cam.aspect))
        }else this.far.add(t,1)
      }
    }
    s.overlap=area;s.pressure=scale
    this.pressure+=.14*(T.MathUtils.clamp(Math.sqrt(area/this.profile.area),1,1.55)-this.pressure)
    for(let i=this.bins.length-1;i>=0;i--){
      const bin=this.bins[i]
      for(let j=0;j<bin.length;j++)this.candidates.push(bin[j])
      bin.length=0
    }
    const used=[0,0,0],reserved=[0,0,0]
    let remaining=this.maxDetail
    for(const t of this.candidates){
      if(t.lod<3)reserved[t.lod]++
      if(t.fade<1&&t.next<3)reserved[t.next]++
    }
    for(const t of this.candidates){
      let k=3
      for(let j=0;j<3;j++){
        if(used[j]>=this.amounts[j]||t.px<thresholds[j]*scale*(t.next<=j?.82:1.04))continue
        const cost=this.target(t,j).triangles-2
        if(cost>remaining)continue
        remaining-=cost;used[j]++;k=j;break
      }
      if(cut){t.next=t.lod=k;t.fade=1}
      else if(t.next!==k&&t.fade>=1&&(k===3||reserved[k]<2*this.amounts[k])){
        if(k<3)reserved[k]++
        t.next=k;t.fade=0
      }
      if(t.lod===3&&t.next===3)this.far.add(t,1)
      else this.moving.push(t)
    }
    this.far.upload()
    s.submitted=this.far.mesh.geometry.instanceCount+this.moving.length
    s.selected++
  }
  update(cam:T.PerspectiveCamera,height:number,dt:number,env:{wind:number[],wetness:number,cloud:number},sun:T.Vector3,load=0){
    const start=performance.now(),s=this.stats
    const {wind,sunlight}=this.materials
    const amount=.00125*(1+env.wetness*.28)
    if (this.materials.animate) wind.set(T.MathUtils.clamp(env.wind[0],-8,8)*amount,T.MathUtils.clamp(env.wind[2],-8,8)*amount,env.wetness,wind.w+dt)
    else wind.z=env.wetness
    sunlight.set(sun.x,sun.y,sun.z,Math.max(0,1-env.cloud)*Math.max(0,sun.y*2))
    this.elapsed+=dt
    const movement=cam.position.distanceToSquared(this.eye),angle=Math.abs(cam.quaternion.dot(this.orientation))
    const cut=movement>75**2||angle<.76
    const rebuild=cut||angle<.998||movement>25||height!==this.lastPixel||load!==this.lastLoad||this.elapsed>.24
    if(rebuild){
      this.select(cam,height,load,cut)
      this.lastPixel=height;this.lastLoad=load;this.elapsed=0
    }
    if(rebuild||s.transitions){
      for(const b of this.models.values())b.reset()
      s.transitions=0
      for(const t of this.moving){
        if(t.fade<1){
          t.fade=Math.min(1,t.fade+Math.min(dt,.05)/.21)
          if(t.fade<1){
            this.target(t,t.lod).add(t,t.fade-1);s.transitions++
          }else t.lod=t.next
        }
        this.target(t,t.next).add(t,t.fade)
      }
      s.l0=s.l1=s.l2=0;s.l3=this.far.mesh.geometry.instanceCount
      s.draws=s.l3?1:0;s.triangles=s.l3*2
      if(this.treeLine){s.draws++;s.triangles+=this.treeLine.geometry.getAttribute('position').count/3}
      for(const b of this.models.values()){
        b.upload()
        const count=b.mesh.geometry.instanceCount
        if(!count)continue
        s.draws++;s.triangles+=b.triangles*count
        if(b.level===0)s.l0+=count
        if(b.level===1)s.l1+=count
        if(b.level===2)s.l2+=count
        if(b.level===3)s.l3+=count
      }
      s.casting=s.l0
    }
    s.ms=performance.now()-start
  }
  dispose(){
    this.group.removeFromParent()
    for(const b of this.models.values())b.mesh.geometry.dispose()
    this.far.mesh.geometry.dispose();this.group.clear()
    this.treeLine?.geometry.dispose();this.treeLine?.material.dispose()
    this.materials.near.dispose();this.materials.depth.dispose();this.materials.far.dispose()
    this.materials.mass.dispose()
    for(const t of this.textures)t.dispose()
    this.shade.map.dispose()
    this.cells.length=this.seen.length=this.candidates.length=this.moving.length=0
    this.tiles.clear();this.models.clear()
  }
}
