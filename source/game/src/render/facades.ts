import * as T from 'three'
import profiles from './facadeProfiles.json' with { type: 'json' }

/** No extra room meshes. Trace through the front face of a box in metres
 * using the view direction and the original face normal. The window mask
 * belongs to the source atlas. Disable detail before it becomes subpixel. */
export function interior(m:T.MeshStandardMaterial, kind:string){
  const pane = kind==='glass'
  const solid = kind==='concrete' || kind==='stone'
  const hotel = /^Hotel\.glasses/i.test(m.name)
  const prior=m.onBeforeCompile,key=m.customProgramCacheKey()
  m.onBeforeCompile=(sh,r)=>{
    prior.call(m,sh,r)
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute float aBase74; varying float vBase74;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvBase74=aBase74;')
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying float vBase74;')
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      {
        vec3 n74=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
        vec3 ray74=-(vViewPosition*mat3(viewMatrix));
        vec3 world74=cameraPosition+ray74;
        float dist74=length(ray74);
        float vertical74=1.-smoothstep(.10,.43,abs(n74.y));
        float close74=1.-smoothstep(68.,185.,dist74);
        float noise74=sin(dot(world74.xz,vec2(.157,.24))+.48*sin(world74.z));
        float base74=vertical74*close74*(1.-smoothstep(.04,1.,vBase74));
        vec3 under74=vec3(.70,.685,.64)+.08*noise74;
        diffuseColor.rgb*=mix(vec3(1.),under74,base74);
        diffuseColor.rgb*=1.+vertical74*noise74*vec3(.036,.024,.016);
        ${solid?'':`
        vec3 tangent74=normalize(vec3(-n74.z,0.,n74.x)+vec3(1.e-6,0.,0.));
        vec2 cell74=vec2(dot(tangent74,world74),world74.y)/${hotel?'vec2(3.105,3.78)':'vec2(3.8,3.25)'};
        vec2 fp74=fwidth(cell74);
        float fade74=vertical74*close74*(1.-smoothstep(.065,.34,max(fp74.x,fp74.y)));
        float grey74=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
        float window74=fade74*${pane?'1.':`smoothstep(.005,.026,grey74)*(1.-smoothstep(.10,.22,grey74))
          *smoothstep(-.009,.014,diffuseColor.b-diffuseColor.r)`};
        if(window74>.005){
          vec3 dir74=ray74/max(.001,dist74);
          vec3 rd74=vec3(dot(dir74,tangent74)/3.8,dir74.y/3.25,max(.01,-dot(dir74,n74))/5.);
          vec3 origin74=vec3(fract(cell74),0.);
          vec3 side74=step(vec3(0.),rd74);
          vec3 hitT74=abs(side74-origin74)/max(abs(rd74),vec3(.00001));
          float t74=min(min(hitT74.x,hitT74.y),hitT74.z);
          vec3 hit74=clamp(origin74+rd74*t74,0.,1.);
          float seed74=fract(52.982*fract(dot(floor(cell74),vec2(.06711,.005837))));
          vec3 room74=mix(vec3(.021,.032,.042),vec3(.096,.085,.064),seed74);
          float ceiling74=step(.997,hit74.y);
          room74*=mix(.45,1.3,hit74.y)*(.74+.26*hit74.z);
          room74+=ceiling74*vec3(.12,.115,.10)*smoothstep(.12,.21,hit74.z)*(1.-smoothstep(.70,.79,hit74.z));
          // Interior mullions and blind shadows are filtered in room space.
          vec2 edge74=min(origin74.xy,1.-origin74.xy);
          vec2 mask74=smoothstep(vec2(.006),vec2(.019)+fp74*.55,edge74);
          room74*=mix(.24,1.,mask74.x*mask74.y);
          float face74=smoothstep(.03,.46,-dot(dir74,n74));
          diffuseColor.rgb=mix(diffuseColor.rgb,room74,face74*window74*.72);
          roughnessFactor=mix(roughnessFactor,.05,window74);
          metalnessFactor*=1.-window74;
        }`}
      }`)
  }
  m.customProgramCacheKey=()=>key+'|rooms:'+kind+':'+Number(hotel)
  m.userData.foot74=true
}

/** Source meshes are frequently batched in absolute world coordinates.
 * Work relative to the actual base, never to sea level. One byte per vertex. */
export function facadeBase(mesh:T.Mesh) {
  const geo=mesh.geometry,p=geo.attributes.position
  if(!p || geo.hasAttribute('aBase74'))return
  const e=mesh.matrixWorld.elements,axis=new T.Vector3(e[1],e[5],e[9])
  const height=(i:number)=>p.getX(i)*axis.x+p.getY(i)*axis.y+p.getZ(i)*axis.z
  let base=Infinity
  for(let i=0;i<p.count;i++)base=Math.min(base,height(i))
  const levels=new Uint8Array(p.count)
  for(let i=0;i<p.count;i++)levels[i]=Math.round(255*Math.min(1,(height(i)-base)/1.5))
  geo.setAttribute('aBase74',new T.BufferAttribute(levels,1,true))
}

// Pairs of triangles on surveyed window meshes only. Skip tilted panels,
// rail glass, merged atlases and LOD proxies. One draw per tile, no network.
export function windowFrames(root:T.Object3D,id:string,cast:boolean){
  const name=({silverstone:'Hotel.glasses.001',imola:'windows.001',monza:'glass_B.005'} as Record<string,string>)[id]
  if(!name)return
  const poses:T.Matrix4[]=[], inverse=root.matrixWorld.clone().invert()
  const v=Array.from({length:6},()=>new T.Vector3())
  const n=new T.Vector3(),x=new T.Vector3(),y=new T.Vector3(0,1,0),c=new T.Vector3(),d=new T.Vector3()
  root.traverse(o=>{
    const mesh=o as T.Mesh
    if(!mesh.isMesh || Array.isArray(mesh.material) || mesh.material.name!==name)return
    const {index,attributes}=mesh.geometry
    if(!index || !attributes.position)return
    for(let i=0;i+5<index.count && poses.length<256;i+=6){
      for(let j=0;j<6;j++)v[j].fromBufferAttribute(attributes.position,index.getX(i+j)).applyMatrix4(mesh.matrixWorld)
      n.crossVectors(c.subVectors(v[1],v[0]),d.subVectors(v[2],v[0]))
      const area=n.length()
      if(area<.9 || Math.abs(n.normalize().y)>.006)continue
      x.crossVectors(y,n).normalize()
      let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
      for(const p of v){
        const u=p.dot(x)
        left=Math.min(left,u);right=Math.max(right,u)
        bottom=Math.min(bottom,p.y);top=Math.max(top,p.y)
      }
      const w=right-left,h=top-bottom
      if(w<.85 || w>5 || h<1.12 || h>4.1 || Math.abs(w*h-area)>.012*area)continue
      const plane=n.dot(v[0])
      let mask=0
      for(const p of v){
        const u=x.dot(p)
        if(Math.abs(n.dot(p)-plane)>.008 || Math.min(right-u,u-left)>.008 || Math.min(top-p.y,p.y-bottom)>.008){mask=0;break}
        mask|=1<<((u>left+w*.5?1:0)+(p.y>bottom+h*.5?2:0))
      }
      if(mask!==15)continue
      c.copy(n).multiplyScalar(plane).addScaledVector(x,left+w*.5).addScaledVector(y,bottom+h*.5)
      poses.push(new T.Matrix4().makeBasis(x,y,n).scale(d.set(w,h,1)).setPosition(c).premultiply(inverse))
    }
  })
  if(!poses.length)return
  const data=id==='silverstone'?profiles.hotel:profiles.window
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(data.pos,3))
  geometry.setAttribute('color',new T.Uint8BufferAttribute(data.color.flatMap(k=>[k,k,k]),3,true))
  geometry.computeVertexNormals()
  const material=new T.MeshStandardMaterial({color:0xbac1c5,roughness:.43,metalness:.46,vertexColors:true})
  const frames=new T.InstancedMesh(geometry,material,poses.length)
  frames.name='window_reveals'
  poses.forEach((m,i)=>frames.setMatrixAt(i,m))
  frames.castShadow=cast
  frames.receiveShadow=true
  root.add(frames)
}
