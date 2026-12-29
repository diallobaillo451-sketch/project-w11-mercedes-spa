import * as T from 'three'
import { W11 } from '../physics/params.ts'
import type { RaceSim, Racer } from '../race/sim.ts'
import type { Vehicle, Wheel } from '../physics/vehicle.ts'
import { newSample, type Surface } from '../track/surface.ts'
import type { TrackEnv } from '../physics/env.ts'

const smooth=T.MathUtils.smoothstep
const STRIDE=18
const RUBBER=0, GRAVEL=1, GRASS=2
const surfaceKind=(type:number)=>type===5?GRAVEL:type===4?GRASS:RUBBER
const lane=()=>({
  active:false, kind:0, opacity:0, metres:0,
  centre:new T.Vector3(), edge:new T.Vector3(), normal:new T.Vector3(),
})

/** Optical density only. The physical track state already gets tyre work
 * in Vehicle.step. Use the actual signed slip, not car speed minus wheel
 * speed: inner tyres naturally travel more slowly in a tight corner. */
export function rubberTransfer(w:Wheel, speed:number, water:number) {
  if(!w.contact || w.fz<100 || w.type<1 || w.type>3)return 0
  const longitudinal=Math.abs(w.kappa)
  const lock=smooth(longitudinal,W11.tyre.kPeak*1.35,.86)
  const scrub=smooth(Math.abs(w.alpha),W11.tyre.aPeak*1.32,.42)
  const sliding=Math.max(lock*(w.kappa<0?1:.85),scrub*.69)
  const load=smooth(w.fz,100,4600)
  const work=smooth(w.slipVel,1.8,12)
  const speedK=smooth(Math.max(speed,Math.abs(w.r*w.omega)),2,11)
  const film=1-.96*smooth(water,.04,.68)
  return sliding*work*speedK*(.4+.6*load)*film*(w.type===2?.48:1)
}

// R carries the fine tread striations. G is a continuous field of pressure
// islands, a few centimetres wide. Generate once, mip-filter both together.
function transferMask(){
  const W=128,H=256,pixels=new Uint8Array(W*H*2)
  let seed=807
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const ridges=Float32Array.from({length:W},noise)
  const patches=Float32Array.from({length:W*16},noise)
  const contact=Float32Array.from({length:16*32},noise)
  const at=(x:number,y:number)=>contact[(x&15)+16*(y&31)]
  const mix=(a:number,b:number,t:number)=>a+(b-a)*t
  for(let y=0;y<H;y++){
    const row=(y>>4)*W,next=(row+W)%patches.length
    const f=smooth(y%16,0,16)
    for(let x=0;x<W;x++){
      const clump=patches[row+x]+(patches[next+x]-patches[row+x])*f
      const value=.08+.27*ridges[x]+.39*clump+.4*noise()
      const i=x>>3,j=y>>3,u=smooth(x&7,0,8),v=smooth(y&7,0,8)
      const k=(y*W+x)*2
      pixels[k]=Math.min(255,value*255)
      pixels[k+1]=255*mix(mix(at(i,j),at(i+1,j),u),mix(at(i,j+1),at(i+1,j+1),u),v)
    }
  }
  const map=new T.DataTexture(pixels,W,H,T.RGFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true;map.needsUpdate=true
  return map
}

function material(){
  return new T.ShaderMaterial({
    uniforms:{uTransfer:{value:transferMask()},uAge:{value:0},uWet:{value:0}},
    side:T.DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-3,toneMapped:false,
    vertexShader:`
      attribute vec4 start80,end80,acrossA80,acrossB80;
      attribute vec2 surface80;
      uniform float uAge,uWet;
      varying vec4 vTrack;
      void main(){
        float t=position.y;
        vec4 axis=mix(acrossA80,acrossB80,t);
        vec4 contact=mix(start80,end80,t);
        vec3 p=contact.xyz+axis.xyz*position.x;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        float age=max(0.,uAge-surface80.y);
        float dirt=step(.5,surface80.x);
        float fade=(1.-smoothstep(80.,160.,-eye.z))*
          (1.-smoothstep(.15,1.,age/mix(660.,115.,dirt)));
        fade*=mix(1.-.75*uWet,1.-.28*uWet,dirt);
        vTrack=vec4(position.x,axis.w,contact.w*fade,surface80.x);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform sampler2D uTransfer;
      varying vec4 vTrack;
      void main(){
        float u=vTrack.x;
        // Different phases on each lock-up; keep UVs continuous at joins.
        vec2 uv=vec2(u*.39,vTrack.y*.173);
        float patchiness=texture2D(uTransfer,uv*vec2(.32,1.67)+.31).g;
        vec2 stamp=texture2D(uTransfer,uv+vec2(.013*(patchiness-.5),0.)).rg;
        float aa=min(.42,fwidth(u));
        float pressure=clamp(vTrack.z,0.,1.);
        float edge=abs(u)+.32*(patchiness-.5)+.1*(1.-pressure);
        float taper=1.-smoothstep(.41-aa,1.+aa,edge);
        float loose=step(.5,vTrack.w);
        float transfer=.54*stamp.g+.46*patchiness;
        float film=smoothstep(.38-.26*pressure,.75,transfer);
        float body=mix((.17+.83*film)*(.36+.92*stamp.r),smoothstep(.24,.94,stamp.r),loose);
        float coverage=taper*body*clamp(.48+.75*patchiness,0.,1.);
        vec3 soil=mix(vec3(.104,.074,.042),vec3(.047,.04,.016),step(1.5,vTrack.w));
        // Nearly neutral absorption lets the original stone, paint, shadow
        // and surface lighting show through the deposited rubber.
        gl_FragColor=vec4(soil*loose,pressure*coverage*mix(.56,.79,loose));
        #include <colorspace_fragment>
      }`
  })
}

/** Independent connected ribbons, streamed into one cyclic instance buffer.
 * Each pair of adjacent spans shares its two edge vertices exactly. */
export class SkidMarks {
  readonly mesh:T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>
  private tracks=Array.from({length:4},lane)
  private frame=0
  private rivals=new Map<Racer,{car:Vehicle,stamp:number,tracks:ReturnType<typeof lane>[]}>()
  private buffer:T.InstancedInterleavedBuffer
  private next=0
  private written=0
  playerSegments=0
  rivalSegments=0
  private capacity:number
  private sample=newSample()
  private point=new T.Vector3()
  private boundary=new T.Vector3()
  private direction=new T.Vector3()
  private cross=new T.Vector3()
  private normal=new T.Vector3()
  private age=0
  private lastDeposit=-Infinity

  constructor(capacity=6000){
    this.capacity=capacity
    const geo=new T.InstancedBufferGeometry()
    geo.instanceCount=0
    geo.setIndex([0,1,2,2,1,3])
    geo.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,1,0,0,-1,1,0,1,1,0],3))
    this.buffer=new T.InstancedInterleavedBuffer(new Float32Array(STRIDE*capacity),STRIDE).setUsage(T.DynamicDrawUsage)
    const keys=['start80','end80','acrossA80','acrossB80','surface80']
    keys.forEach((key,i)=>geo.setAttribute(key,new T.InterleavedBufferAttribute(this.buffer,i===4?2:4,i*4)))
    this.mesh=new T.Mesh(geo,material())
    this.mesh.frustumCulled=false;this.mesh.visible=false
    this.mesh.renderOrder=1;this.mesh.name='skidmarks'
  }
  clear(){
    this.mesh.geometry.instanceCount=this.next=0
    this.mesh.visible=false
    this.lastDeposit=-Infinity;this.age=0
    this.playerSegments=this.rivalSegments=0
    this.buffer.clearUpdateRanges()
    this.rivals.clear()
    for(const t of this.tracks)t.active=false
  }
  dispose(){
    this.rivals.clear()
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.uniforms.uTransfer.value.dispose()
    this.mesh.material.dispose()
  }

  update(wheels:Wheel[],speed:number,env:TrackEnv,surface:Surface|null,dt:number,
      field?:RaceSim|null,eye?:T.Vector3,compact=false){
    const uniforms=this.mesh.material.uniforms
    uniforms.uWet.value=smooth(env.wetness,.04,.75)
    if(dt<=0)return
    this.age+=dt*(1+Math.min(12,env.rainRate*.55))
    if(this.mesh.visible && this.age-this.lastDeposit>660)this.clear()
    uniforms.uAge.value=this.age
    const first=this.next
    this.written=0
    this.frame++
    this.deposit(this.tracks,wheels,speed,env,surface,dt)
    const solo=this.written
    this.playerSegments+=solo
    // Only physical rivals have measured tyre slip. Share the ring, the age
    // clock and a single GPU upload. Never join two cars when a slot moves.
    if(field?.hybridOn && eye){
      let budget=compact?3:7
      const range2=compact?65*65:110*110
      for(const r of field.cars){
        if(!budget)break
        if(r.player || r.out || r.inPit || !field.drives(r))continue
        const dx=r.wx-eye.x,dz=r.wz-eye.z
        if(dx*dx+dz*dz>range2)continue
        const car=field.vehicleOf(r)
        if(!car)continue
        let stream=this.rivals.get(r)
        const contiguous=stream && stream.car===car && stream.stamp===this.frame-1
        let active=false
        for(let i=0;i<4;i++){
          const w=car.wheels[i]
          if((contiguous && stream!.tracks[i].active) || (w.contact && w.fz>=100 &&
             (w.type===4 || w.type===5 || (w.slipVel>1.8 &&
             (Math.abs(w.kappa)>W11.tyre.kPeak*1.35 || Math.abs(w.alpha)>W11.tyre.aPeak*1.32))))){
            active=true;break
          }
        }
        if(!active)continue
        if(!stream){
          stream={car,stamp:0,tracks:Array.from({length:4},lane)}
          this.rivals.set(r,stream)
        }
        if(!contiguous)for(const t of stream.tracks)t.active=false
        stream.car=car;stream.stamp=this.frame
        this.deposit(stream.tracks,car.wheels,car.speed,env,surface,dt)
        budget--
      }
    }
    this.rivalSegments+=this.written-solo
    const last=this.next
    if(this.written){
      if(this.written>=this.capacity || this.buffer.updateRanges.length>=16){
        this.buffer.clearUpdateRanges()
        this.buffer.addUpdateRange(0,this.mesh.geometry.instanceCount*STRIDE)
      }else{
        if(last<first)this.buffer.addUpdateRange(first*STRIDE,(this.capacity-first)*STRIDE)
        const offset=last<first?0:first
        if(last>offset)this.buffer.addUpdateRange(offset*STRIDE,(last-offset)*STRIDE)
      }
      this.buffer.needsUpdate=true
      this.lastDeposit=this.age;this.mesh.visible=true
    }
  }
  private deposit(tracks:ReturnType<typeof lane>[],wheels:Wheel[],speed:number,env:TrackEnv,surface:Surface|null,dt:number){
    for(let i=0;i<4;i++){
      const w=wheels[i],t=tracks[i]
      if(!w.contact || w.type<1 || w.type>5 || w.fz<100 || !Number.isFinite(w.sample.h)){
        t.active=false;continue
      }
      const kind=surfaceKind(w.type)
      const mm=env.water[env.idx(w.sample.s,w.sample.d)]??env.wetness
      const density=kind===RUBBER?rubberTransfer(w,speed,mm):.58*smooth(speed,1,7)
      if(!t.active && density<.014)continue
      const x=w.px,z=w.pz,y=w.sample.h
      const dx=x-t.centre.x,dz=z-t.centre.z
      const length=Math.hypot(dx,dz)
      const n=w.sample
      // Do not paint the chord of a reset, pit teleport, or a gap in contact.
      if(!t.active || length>Math.min(12,1+speed*dt*1.7)
          || Math.abs(y-t.centre.y)>.26+length*.34){
        t.active=density>=.014;t.kind=kind;t.opacity=0
        t.centre.set(x,y,z);t.normal.set(n.nx,n.ny,n.nz)
        t.edge.set(0,0,0);t.metres=17*i+this.next%97
        continue
      }
      if(length<.12){
        if(speed<.5 && density<.014)t.active=false
        continue
      }
      const pieces=surface?Math.min(8,Math.ceil(length/1.45)):1
      const x0=t.centre.x,z0=t.centre.z
      const width=(w.front?W11.tyreWidthF:W11.tyreWidthR)*(.75+.23*smooth(w.fz,0,5200))
      for(let j=1;j<=pieces;j++){
        const f=j/pieces,px=x0+dx*f,pz=z0+dz*f
        const hit=j===pieces?n:surface!.sample(px,pz,n.i,this.sample)
        if(hit.type<1 || hit.type>5 || Math.abs(hit.h-t.centre.y)>.28+length/pieces*.34){
          t.active=false;break
        }
        // Build each cross section in the local road plane, including camber.
        const end=this.point.set(px,hit.h,pz)
        const dir=this.direction.subVectors(end,t.centre)
        const normal=this.normal.set(hit.nx,hit.ny,hit.nz)
        const side=this.cross.crossVectors(normal,dir).normalize().multiplyScalar(width*.5)
        if(t.edge.lengthSq()===0)t.edge.crossVectors(t.normal,dir).normalize().multiplyScalar(width*.5)
        if(side.dot(t.edge)<=0){t.active=false;break}
        let span=length/pieces
        // Paint, kerbs and tarmac share the same rubber strip. At a loose
        // surface boundary taper the old print into the new one at mid-span.
        const layer=surfaceKind(hit.type)
        if(layer!==t.kind){
          span*=.5
          this.boundary.lerpVectors(t.centre,end,.5)
          this.append(t,this.boundary,side,span,0)
          t.centre.copy(this.boundary);t.edge.copy(side)
          t.kind=layer;t.metres+=span;t.opacity=0
        }
        const target=j===pieces ? density : layer!==RUBBER ? .58*smooth(speed,1,7)
          : rubberTransfer(w,speed,env.water[env.idx(hit.s,hit.d)]??mm)
        const alpha=t.opacity+(target-t.opacity)*(1-Math.exp(-span/(target>t.opacity ? .45 : 1.04)))
        const amount=alpha<.014 && target<.014 ? 0 : alpha
        this.append(t,end,side,span,amount)
        t.edge.copy(side);t.centre.copy(end);t.normal.copy(normal)
        t.metres+=span;t.opacity=amount
        if(!amount){t.active=false;break}
      }
    }
  }
  private append(t:ReturnType<typeof lane>,b:T.Vector3,edge:T.Vector3,span:number,alpha:number){
    const i=this.next
    this.written++
    this.next=(i+1)%this.capacity
    const buf=this.buffer.array,k=i*STRIDE
    t.centre.toArray(buf,k);buf[k+3]=t.opacity
    b.toArray(buf,k+4);buf[k+7]=alpha
    t.edge.toArray(buf,k+8);buf[k+11]=t.metres
    edge.toArray(buf,k+12);buf[k+15]=t.metres+span
    buf[k+16]=t.kind;buf[k+17]=this.age
    this.mesh.geometry.instanceCount=Math.max(this.mesh.geometry.instanceCount,i+1)
  }
}
