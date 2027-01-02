/** W11_ASSETS=/path/to/gh-pages node tools/flora-bake.mjs [circuit ...]
 * Offline only. Authoritative full detail tiles, not their simplified copies.
 * Keep broad panorama strips, hedges, props, grandstands and ambiguous tiles. */
import * as T from 'three'
import {readFileSync as read,existsSync,mkdirSync,writeFileSync as write} from 'node:fs'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {CIRCUITS} from '../src/core/circuit.ts'
import {venues} from '../src/render/flora/venues.ts'
import {breadth,species,random} from '../src/render/flora/botany.ts'
import {TrackSurface,newSample} from '../src/track/surface.ts'
import {prepTreeGeometry} from '../src/render/trees.ts'
import {selectAlpineFaces} from '../src/render/flora/strips.ts'
const J=p=>JSON.parse(read(p))
globalThis.ProgressEvent??=class{}
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(parser=>{parser.assignTexture=async()=>null;return {name:'geometry-only'}})
const out=process.env.FLORA_OUT??'public/assets/flora66'
mkdirSync(out,{recursive:true})
const root=(process.env.W11_ASSETS??'public')+'/'
const key=(x,z)=>Math.floor(x/8)*65536+Math.floor(z/8)
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v))
function place(cards,terrain,track,profile,circuit){
  const anchors=[],bins=new Map(),sample=newSample()
  let adjusted=0,unsafe=0,moved=0
  // A crossed card can be exported in halves, quads or fans. Take the largest
  // component first. Merge only coincident feet or matching split planes.
  cards.sort((a,b)=>b.h-a.h||b.w-a.w)
  for(const a of cards){
    const {x,y,z,h,w}=a
    const ix=key(x,z)
    let duplicate=false
    for(let i=-1;i<=1&&!duplicate;i++)for(let j=-1;j<=1&&!duplicate;j++){
      const bin=bins.get(ix+65536*i+j)
      if(!bin)continue
      for(const b of bin){
        const d=(x-b.x)**2+(z-b.z)**2
        if(d<.58**2&&Math.abs(y-b.y)<.8 ||
          d<Math.min(7,.47*b.w)**2 && Math.abs(y-b.y)<.019 && Math.abs(b.h-h)<.06*b.h){
          duplicate=true;break
        }
      }
    }
    if(duplicate)continue
    if(!bins.has(ix))bins.set(ix,[])
    bins.get(ix).push(a);anchors.push(a)
  }
  const bytes=[]
  for(const a of anchors){
    let {x,y,z,h,w}=a
    const rand=random((Math.imul(Math.round(x*37),734639)^Math.imul(Math.round(z*41),3571))>>>0)
    const cluster=(Math.sin(x/profile.grove)+Math.cos(z/profile.grove*1.6))*.5
    let pick=(rand()+cluster*.19+1)%1*100
    let kind=species.indexOf(profile.mix.find(([_,p])=>(pick-=p)<0)?.[0]??profile.mix[0][0])
    if(circuit==='spa'&&a.name.startsWith('trees1'))kind=0
    if(circuit==='imola'&&a.name.startsWith('it_pines'))kind=2
    if(circuit==='nurburgring'&&a.name.startsWith('pines'))kind=0
    if(circuit==='spa'&&a.name.startsWith('trees2')&&kind===0&&w>.43*h)kind=rand()<.52?1:3
    let width=clamp(.65*w+.35*h*breadth[kind],...profile.crown)
    width=clamp(width,h*breadth[kind]*.65,h*breadth[kind]*1.18)
    const sm=track.sample(x,z,-1,sample)
    let dist=Math.hypot(x-track.cx[sm.i],z-track.cz[sm.i])
    const edge=sm.d<0?track.wl[sm.i]:track.wr[sm.i]
    // Some card pivots lie inside a runoff. Walk outwards on the same
    // side, stopping at an unoccupied grass site beyond the guard rail.
    const side=sm.d<0?-1:1,wall=side<0?track.WL[sm.i]:track.WR[sm.i]
    if(dist<edge+1.5 || dist<38&&[1,2,3,5].includes(sm.type)&&Math.abs(sm.h-y)<1.5){
      const start=Math.max(edge+4,dist+.9,wall<39?wall+1.4:0)
      let placed=false
      for(let d=start;d<44&&!placed;d+=1.25)for(const step of [0,2,-2,4,-4,7,-7,11,-11,16,-16,22,-22,27,-27,34,-34]){
        const mid=track.centre(sm.s+step)
        const X=mid.x-side*d*mid.tz,Z=mid.z+side*d*mid.tx
        const hit=track.sample(X,Z,mid.i,newSample())
        if(hit.type!==4 || hit.ny<.85 || Math.abs(hit.h-y)>3.5)continue
        const k=key(X,Z)
        let free=true
        for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)
          if(bins.get(k+i*65536+j)?.some(v=>(v.x-X)**2+(v.z-Z)**2<2.8))free=false
        if(!free)continue
        if(!bins.has(k))bins.set(k,[])
        bins.get(k).push({x:X,z:Z})
        x=X;z=Z;y=hit.h;dist=d;placed=true;moved++;break
      }
      // Outside the collision strip its last cell repeats. In those cases
      // require an actual terrain hit beside another authored tree.
      if(!placed){
        const neighbours=anchors.filter(v=>v!==a&&Math.abs(v.y-y)<7&&Math.hypot(x-v.x,z-v.z)<85)
        const ds=v=>(x-v.x)**2+(z-v.z)**2
        neighbours.sort((a,b)=>ds(a)-ds(b))
        search:for(const v of neighbours)for(let j=0;j<12;j++){
          const X=v.x+4*Math.sin(j*2.4),Z=v.z+4*Math.cos(j*2.4),k=key(X,Z)
          if(!terrain.has(k))continue
          const hit=track.sample(X,Z,-1,newSample()),d=Math.hypot(X-track.cx[hit.i],Z-track.cz[hit.i])
          const boundary=hit.d<0?track.WL[hit.i]:track.WR[hit.i]
          if(d<Math.max(33,boundary+2)||hit.d*side<0)continue
          let free=true
          for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++)
            if(bins.get(k+di*65536+dj)?.some(p=>(p.x-X)**2+(p.z-Z)**2<9))free=false
          if(!free)continue
          for(const [x0,z0,y0,u,b,U,V,ay,by,den] of terrain.get(k)){
            const t=((X-x0)*V-(Z-z0)*U)/den,q=((Z-z0)*u-(X-x0)*b)/den
            const Y=y0+t*ay+q*by
            if(t<0||q<0||t+q>1||Math.abs(Y-v.y)>2)continue
            if(!bins.has(k))bins.set(k,[])
            bins.get(k).push({x:X,z:Z})
            x=X;z=Z;y=Y;dist=d;placed=true;moved++;break search
          }
        }
      }
      if(!placed){unsafe++;continue}
    }
    if(dist<32)width=Math.min(width,Math.max(1.7,(dist-edge-1)*1.8))
    // Vertical intersection with the actual ground skin, including slopes
    // beyond the physical strip. Keep the authored foot if there is no hit.
    let best=Math.min(5,.26*h),dy=0
    for(const f of terrain.get(key(x,z))??[]){
      const [x0,z0,y0,u,v,U,V,ay,by,den]=f
      const t=((x-x0)*V-(z-z0)*U)/den,q=((z-z0)*u-(x-x0)*v)/den
      if(t<0||q<0||t+q>1)continue
      const d=y0+t*ay+q*by-y
      if(Math.abs(d)<best){best=Math.abs(d);dy=d}
    }
    if(Math.abs(dy)>.08)adjusted++
    y+=dy;h=clamp(h-dy,...profile.height)
    if(Math.abs(x)>3276||Math.abs(z)>3276||Math.abs(y)>819)throw Error('coordinate overflow')
    const b=Buffer.alloc(12)
    b.writeInt16LE(Math.round(x*10));b.writeInt16LE(Math.round(y*40),2);b.writeInt16LE(Math.round(z*10),4)
    b.writeUInt16LE(Math.round(h*100),6);b.writeUInt16LE(Math.round(width*100),8)
    b[10]=kind*2+(rand()>.5?1:0);b[11]=Math.floor(rand()*256)
    bytes.push(b)
  }
  return {bytes,unsafe,adjusted,moved}
}
function ground(g,map){
  const P=g.attributes.position,I=g.index, A=new T.Vector3(),B=A.clone(),C=A.clone()
  for(let i=0;i<(I?.count??P.count);i+=3){
    A.fromBufferAttribute(P,I?I.getX(i):i)
    B.fromBufferAttribute(P,I?I.getX(i+1):i+1).sub(A)
    C.fromBufferAttribute(P,I?I.getX(i+2):i+2).sub(A)
    const den=B.x*C.z-B.z*C.x
    if(Math.abs(den)<.002||Math.hypot(B.y*C.z-B.z*C.y,B.y*C.x-B.x*C.y)>Math.abs(den)*1.3)continue
    const lo=Math.floor((A.x+Math.min(0,B.x,C.x))/8),hi=Math.floor((A.x+Math.max(0,B.x,C.x))/8)
    const a=Math.floor((A.z+Math.min(0,B.z,C.z))/8),b=Math.floor((A.z+Math.max(0,B.z,C.z))/8)
    if((hi-lo+1)*(b-a+1)>1400)continue
    const f=[A.x,A.z,A.y,B.x,B.z,C.x,C.z,B.y,C.y,den]
    for(let j=lo;j<=hi;j++)for(let k=a;k<=b;k++){
      const ix=j*65536+k
      if(!map.has(ix))map.set(ix,[])
      map.get(ix).push(f)
    }
  }
}
for(const id of Object.keys(CIRCUITS)){
  if(process.argv.length>2&&!process.argv.slice(2).includes(id))continue
  const c=CIRCUITS[id],dir=root+c.sceneDir,tr=root+c.trackDir,profile=venues[id]
  const data=read(tr+'surface.bin'),track=new TrackSurface(J(tr+'surface.json'),new Uint16Array(data.buffer,data.byteOffset,data.length/2))
  const terrain=new Map(),tiles=[],records=[],line=[]
  let before=0,fit=0,tri=0,skip=0,moved=0
  for(const tile of J(dir+'tiles.json').tiles){
    const file=existsSync(dir+tile.file)?tile.file:tile.file.replace('.gltf','_lm.gltf'),j=J(dir+file)
    for(const b of j.buffers)if(b.uri)b.uri='data:application/octet-stream;base64,'+read(dir+b.uri).toString('base64')
    const {scene}=await loader.parseAsync(JSON.stringify(j),'')
    scene.updateMatrixWorld(true)
    const cards=[]
    let tris=0
    scene.traverse(m=>{
      if(!m.isMesh)return
      const mt=m.material,name=mt.name
      if(!profile.cards.test(name)){
        if(mt.userData.w11_class==='grass'||/^(grass|terrain|ground|gazon)/i.test(name))ground(m.geometry.clone().applyMatrix4(m.matrixWorld),terrain)
        return
      }
      let geo=m.geometry.clone().applyMatrix4(m.matrixWorld)
      if(id==='redbull'){
        // A strip spans several streamed sectors. Retain its full, authored
        // world geometry independently of tile swaps. Never bake LOD copies.
        const forest=geo.clone()
        selectAlpineFaces(forest,true)
        const {position:p,uv}=forest.attributes
        for(const i of forest.index.array){
          const x=p.getX(i),z=p.getZ(i),v=uv.getY(i)
          const u=uv.getX(i)+.083*Math.sin(x*.004+z*.006)
          const vertex=Buffer.alloc(10)
          vertex.writeInt16LE(Math.round(x*10))
          vertex.writeInt16LE(Math.round(p.getY(i)*40),2)
          vertex.writeInt16LE(Math.round(z*10),4)
          vertex.writeInt16LE(Math.round(u*1024),6)
          vertex.writeUInt16LE(Math.round(clamp((v+(v<-.5?1:.119))/.118,0,1)*65535),8)
          line.push(vertex)
        }
        if(tile.id==='base')return
        if(!selectAlpineFaces(geo,false))return
        // Discard orphaned strip vertices before computing component bounds.
        geo=geo.toNonIndexed()
        geo.setIndex(Array.from({length:geo.attributes.position.count},(_,i)=>i))
      }
      tris+=(geo.index?.count??geo.attributes.position.count)/3
      prepTreeGeometry(geo,false,true)
      for(const [x,y,z,X,Y,Z] of geo.userData.treeBoxes){
        const h=Y-y,w=Math.hypot(X-x,Z-z)
        if(h>=2.4&&h<=56&&w>=.105*h&&w<2.1*h)cards.push({name,x:(x+X)/2,y,z:(z+Z)/2,h,w})
      }
    })
    if(cards.length)tiles.push({id:tile.id,cards,tris})
  }
  const ranges=[]
  for(const t of tiles){
    const a=place(t.cards,terrain,track,profile,id)
    if(a.unsafe||!a.bytes.length){skip+=a.bytes.length+a.unsafe;console.log(id,'retained',t.id,a.unsafe,a.bytes.length);continue}
    const start=records.length
    records.push(...a.bytes)
    ranges.push([t.id,start,a.bytes.length])
    before+=t.cards.length;tri+=t.tris;fit+=a.adjusted;moved+=a.moved
  }
  if(records.length>profile.limit)throw Error(id+' exceeds maximum')
  if(id==='redbull'){
    if(skip||!line.length||line.length%3)throw Error('Incomplete alpine geometry')
    const header=Buffer.alloc(8)
    header.write('R661')
    header.writeUInt32LE(line.length,4)
    write(out+'/alps.bin',Buffer.concat([header,...line]))
    console.log(id,'ridge triangles',line.length/3)
  }
  const header=Buffer.from(JSON.stringify({version:66,id,ranges,tri,fit})+'\n')
  write(out+'/'+id+'.bin',Buffer.concat([header,...records]))
  console.log(id,'cards',before,'sites',records.length,'reprojected',fit,'tri',tri,'retained',skip,'moved',moved)
}
