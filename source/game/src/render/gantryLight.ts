import * as T from 'three'

// Project the actual printed face. The circuit probes predate the vinyl.
// One visible gantry, no mirror camera or render target on the phone.
export function gantries(g:T.BufferGeometry){
  const result=[]
  const pos=g.attributes.position,uv=g.attributes.uv
  for(const [kind,,,start] of g.userData.panels){
    if(kind!=='over')continue
    const i=g.index!.getX(start*6)
    const a=new T.Vector3().fromBufferAttribute(pos,i)
    const b=new T.Vector3().fromBufferAttribute(pos,i+2)
    const axis=new T.Vector2(b.x-a.x,b.z-a.z)
    const half=axis.length()*.5
    axis.normalize()
    result.push({
      center:a.clone().lerp(b,.5),
      span:new T.Vector4(axis.x,axis.y,half,b.y-a.y),
      print:new T.Vector3(uv.getX(i+1),uv.getY(i),uv.getY(i+2))
    })
  }
  return result
}

// Reduce a straight strip of vinyl to a plane with a longitudinal grade.
// On curved walls or crests keep the baked cross-section reflection.
export function wallStrips(g:T.BufferGeometry){
  const result=[]
  const pos=g.attributes.position,uv=g.attributes.uv
  for(const [kind,,,start,count] of g.userData.panels){
    if(kind!=='wall')continue
    const first=g.index!.getX(start*6),last=g.index!.getX((start+count-1)*6)+1
    const a=new T.Vector3().fromBufferAttribute(pos,first)
    const b=new T.Vector3().fromBufferAttribute(pos,last)
    const len=Math.hypot(b.x-a.x,b.z-a.z)
    if(len<5)continue
    const x=(b.x-a.x)/len,z=(b.z-a.z)/len,slope=(b.y-a.y)/len
    let error=0
    for(let j=0;j<count;j++){
      const k=g.index!.getX((start+j)*6)+1
      const dx=pos.getX(k)-a.x,dz=pos.getZ(k)-a.z
      error=Math.max(error,Math.abs(dx*z-dz*x),2*Math.abs(pos.getY(k)-a.y-slope*(dx*x+dz*z)))
    }
    if(error>.65)continue
    result.push({center:a.lerp(b,.5),span:new T.Vector4(x,z,len*.5,slope),
      print:new T.Vector4(uv.getX(last),uv.getY(first),uv.getY(first+3),pos.getY(first+3)-pos.getY(first))})
  }
  return result
}

class Wall {
  origin=new T.Vector4(0,0,0,0)
  axis=new T.Vector4()
  ink=new T.Vector4()
  best=Infinity
  next=Infinity
  clear(){
    this.origin.w=0
    this.best=this.next=Infinity
  }
  select(strip:ReturnType<typeof wallStrips>[number],x:number,y:number,z:number){
    const {center,span,print}=strip
    const dx=x-center.x,dz=z-center.z
    const s=T.MathUtils.clamp(dx*span.x+dz*span.y,-span.z,span.z)
    const d=(dx-s*span.x)**2+(dz-s*span.y)**2+(y-center.y-s*span.w)**2
    if(d>=this.best){this.next=Math.min(this.next,d);return}
    this.next=this.best
    this.best=d
    this.origin.set(center.x,center.y,center.z,0)
    this.axis.copy(span)
    this.ink.copy(print)
  }
  fade(){
    if(this.best<26*26)this.origin.w=(1-T.MathUtils.smoothstep(this.best,15*15,26*26))*
      T.MathUtils.smoothstep(this.next-this.best,0,12)
  }
}

const projected = /* glsl */ `
uniform sampler2D uPanel98;
uniform vec4 uCenter98, uSpan98;
uniform vec3 uPrint98;
struct Wall98 { vec4 origin; vec4 axis; vec4 ink; };
uniform Wall98 uLeft98,uRight98;
// Signed distance to the finite face, in world metres. Return a miss
// for the rear and parallel rays without dividing by a grazing angle.
vec3 hitPanel98(vec3 rel,vec3 ray,vec2 axis,bool twoSided){
  vec2 normal98=vec2(-axis.y,axis.x);
  float facing98=-dot(ray.xz,normal98);
  if((twoSided?abs(facing98):facing98)<.001)return vec3(0.,0.,-1.);
  float t=dot(rel.xz,normal98)/facing98;
  vec3 hit=rel+ray*t;
  return vec3(dot(hit.xz,axis),hit.y,t);
}
vec3 vinyl98(vec3 incoming,vec3 hit,vec2 extent,vec3 ink,float wet,float blur){
  if(hit.z<=0. || hit.z>115. || any(greaterThan(abs(hit.xy),extent+blur)))return incoming;
  vec2 edge=smoothstep(vec2(-blur),vec2(blur),extent-abs(hit.xy));
  vec2 uv=clamp(.5+.5*hit.xy/extent,0.,1.);
  vec2 st=vec2(uv.x*ink.x,mix(ink.y,ink.z,uv.y));
  float lod=clamp(log2(1.+blur*float(textureSize(uPanel98,0).y)*.0265/extent.y),0.,4.);
  vec3 colour=textureLod(uPanel98,st,lod).rgb*(.56+.72*uRoute57.z);
  return mix(incoming,colour,wet*edge.x*edge.y/(1.+blur*1.35));
}
`

export class GantryLight {
  private tiles=new WeakMap<T.Object3D,{faces:ReturnType<typeof gantries>,walls:ReturnType<typeof wallStrips>}>()
  readonly uniforms={
    uCenter98:{value:new T.Vector4(0,0,0,0)},
    uSpan98:{value:new T.Vector4()},
    uPrint98:{value:new T.Vector3()},
    uLeft98:{value:new Wall()},uRight98:{value:new Wall()},
  }
  register(root:T.Object3D,g:T.BufferGeometry){
    const faces=gantries(g),walls=wallStrips(g)
    if(faces.length||walls.length)this.tiles.set(root,{faces,walls})
  }
  update(track:T.Object3D,eye:T.Vector3,anchor?:T.Vector4){
    let best=105*105
    const {uCenter98:c,uSpan98:s,uPrint98:p}=this.uniforms
    c.value.w=0
    const left=this.uniforms.uLeft98.value,right=this.uniforms.uRight98.value
    left.clear();right.clear()
    for(const root of track.children){
      const tile=this.tiles.get(root)
      if(!root.visible || !tile)continue
      const {faces,walls}=tile
      if(anchor)for(const wall of walls){
        const align=wall.span.x*anchor.z+wall.span.y*anchor.w
        if(Math.abs(align)<.86)continue
        const dx=eye.x-wall.center.x,dz=eye.z-wall.center.z
        if(dz*wall.span.x-dx*wall.span.y<1)continue
        const side=align>0?left:right
        side.select(wall,eye.x+18*anchor.z,eye.y,eye.z+18*anchor.w)
      }
      for(const {center,span,print} of faces){
        const d=eye.distanceToSquared(center)
        if(d>=best)continue
        best=d
        c.value.set(center.x,center.y,center.z,1-T.MathUtils.smoothstep(d,65*65,105*105))
        s.value.copy(span)
        p.value.copy(print)
      }
    }
    left.fade();right.fade()
  }
  patch(m:T.MeshStandardMaterial,map:T.Texture,compact:boolean,night:boolean,added:boolean){
    if(m.userData.gantry98 || m.userData.route57!=='track')return
    const prev=m.onBeforeCompile,key=m.customProgramCacheKey()
    m.onBeforeCompile=(sh,r)=>{
      prev.call(m,sh,r)
      Object.assign(sh.uniforms,this.uniforms,{uPanel98:{value:map}})
      // Route uniforms must precede the helper that samples the print.
      sh.fragmentShader=sh.fragmentShader.replace('void main() {',projected+'\nvoid main() {')
        .replace('#include <lights_fragment_end>',`
        #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
        if(uRoute57.w>.5 && (uCenter98.w+uLeft98.origin.w+uRight98.origin.w)>.001) {
          vec3 pos98=cameraPosition-vViewPosition*mat3(viewMatrix);
          vec3 rel98=pos98-uCenter98.xyz;
          vec2 half98=vec2(uSpan98.z,.5*uSpan98.w);
          ${added&&!night?`
          #if NUM_DIR_LIGHTS > 0
            vec3 sun98=inverseTransformDirection(directionalLights[0].direction,viewMatrix);
            vec3 h98=hitPanel98(rel98,sun98,uSpan98.xy,true);
            if(uCenter98.w>0. && h98.z>0. && h98.z<75.){
              float penumbra98=.04+h98.z*.009;
              vec2 edge98=smoothstep(vec2(-penumbra98),vec2(penumbra98),half98-abs(h98.xy));
              float mask98=1.-.91*uCenter98.w*edge98.x*edge98.y;
              reflectedLight.directDiffuse*=mask98;
              reflectedLight.directSpecular*=mask98;
            }
          #endif`:''}
          float sheet98=smoothstep(.35,1.52,${compact?'waterMm':'aWmm'});
          if(sheet98>.001 && uQuality57<2.5) {
            vec3 roadN98=normalize(mix(nonPerturbedNormal,geometryNormal,.33));
            vec3 ray98=inverseTransformDirection(reflect(-geometryViewDir,roadN98),viewMatrix);
            float cone98=.003+.62*material.roughness*material.roughness;
            if(uCenter98.w>0.){
              vec3 hit98=hitPanel98(rel98,ray98,uSpan98.xy,false);
              radiance=vinyl98(radiance,hit98,half98,uPrint98,sheet98*uCenter98.w,.021+abs(hit98.z)*cone98);
            }
            float dx98=dot(ray98.xz,vec2(-uAnchor57.w,uAnchor57.z));
            if(abs(dx98)>.12 && uQuality57<1.5){
              Wall98 wall98=uLeft98;
              if(dx98>0.)wall98=uRight98;
              if(wall98.origin.w>0.){
                vec3 w98=hitPanel98(pos98-wall98.origin.xyz,ray98,wall98.axis.xy,false);
                w98.y-=w98.x*wall98.axis.w;
                float mask98=wall98.origin.w*(1.-smoothstep(20.,44.,w98.z))*smoothstep(.12,.29,abs(dx98));
                radiance=vinyl98(radiance,w98,vec2(wall98.axis.z,.5*wall98.ink.w),wall98.ink.xyz,
                  sheet98*mask98*.84,.055+abs(w98.z)*cone98);
              }
            }
          }
        }
        #endif
        #include <lights_fragment_end>`)
    }
    m.customProgramCacheKey=()=>key+'|gantry98:'+Number(added)+':'+Number(night)
    m.userData.gantry98=true
    m.needsUpdate=true
  }
}
