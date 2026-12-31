import * as T from 'three'
import profiles from './facadeProfiles.json' with { type: 'json' }

/** No extra room meshes. Trace through the front face of a box in metres
 * using the view direction and the original face normal. The window mask
 * belongs to the source atlas. Disable detail before it becomes subpixel. */
export function interior(m:T.MeshStandardMaterial, kind:string){
  const pane = kind==='glass'
  const solid = kind==='concrete' || kind==='stone'
  const pit = (m.userData.w11_src || m.name)==='11001Mtl_7' && kind==='suite'
  const pitGlass=kind==='suite' && /^rmbla\.004 M(11|76)$/.test(m.userData.w11_src??'')
  const hospitality=kind==='suite' && m.userData.w11_src==='rmbla.004 M4'
  const prior=m.onBeforeCompile,key=m.customProgramCacheKey()
  const vary=pane?'varying vec4 vCell75;':'varying float vBase74;'
  m.onBeforeCompile=(sh,r)=>{
    prior.call(m,sh,r)
    sh.vertexShader=sh.vertexShader.replace('#include <common>',`#include <common>
      attribute ${pane?'vec4':'float'} aBase74; ${vary}`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
      ${pane?'vCell75':'vBase74'}=aBase74/256.;`)
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
      ${vary}`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      ${solid?'':'vec3 light75=vec3(0.); float shade75=1.;'}
      {
        vec3 n74=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
        vec3 ray74=-(vViewPosition*mat3(viewMatrix));
        vec3 world74=cameraPosition+ray74;
        float dist74=length(ray74);
        float vertical74=1.-smoothstep(.10,.43,abs(n74.y));
        float close74=1.-smoothstep(68.,185.,dist74);
        ${pane?'':`
        float noise74=sin(dot(world74.xz,vec2(.157,.24))+.48*sin(world74.z));
        float base74=vertical74*close74*(1.-smoothstep(.04,1.5,vBase74));
        vec3 under74=vec3(.70,.685,.64)+.08*noise74;
        diffuseColor.rgb*=mix(vec3(1.),under74,base74);
        diffuseColor.rgb*=1.+vertical74*noise74*vec3(.036,.024,.016);`}
        ${solid?'':`
        vec3 tangent74=normalize(vec3(n74.z,0.,-n74.x)+vec3(1.e-6,0.,0.));
        vec2 size75=${pit?'vec2(3.35,3.54)':'vec2(3.8,3.25)'};
        vec2 cell74=vec2(dot(tangent74,world74),world74.y${pit?'-10.75':''})/size75;
        ${hospitality?`
        float glazing89=0.;
        roughnessFactor=.72;
        #ifdef USE_MAP
          // Interlagos pit straight. The source packs 16 panes across
          // rows 81..113 of a 256px atlas. Four panes share each suite.
          float band89=fract(vMapUv.y)*256.;
          float edge89=clamp(fwidth(vMapUv.y)*128.,.55,5.);
          glazing89=smoothstep(81.-edge89,81.+edge89,band89)
            *(1.-smoothstep(113.-edge89,113.+edge89,band89));
          size75=vec2(3.56,3.21);
          cell74=vec2(vMapUv.x*4.,(113.-band89)/32.);
          // Independent strips share a texture origin, separate their seeds.
          cell74.y+=floor((world74.y-7.9)/5.7);
        #endif`:''}
        ${pane?`
        if(vCell75.z>.1){
          cell74=vCell75.xy;
          size75=vCell75.zw;
          if(!gl_FrontFacing)tangent74=-tangent74;
        }`:''}
        vec2 fp74=fwidth(cell74);
        float fade74=vertical74*close74*(1.-smoothstep(.065,.34,max(fp74.x,fp74.y)));
        float grey74=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
        ${hospitality?`
        float window74=glazing89*fade74*(1.-smoothstep(.056,.18,grey74));
        // Retain a continuous tinted reflection after parallax fades out.
        float ribbon89=glazing89*vertical74*(1.-smoothstep(.055,.20,grey74));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.035,.052),.71*ribbon89);
        roughnessFactor=mix(roughnessFactor,.21,ribbon89);
        `:pitGlass?`
        // Black panes in the pit atlas have no blue or diffuse energy.
        // Match the source frame, keep the solid sill and retain alpha.
        float window74=fade74*(1.-smoothstep(.064,.22,grey74));
        roughnessFactor=.76;`:pit?`
        float window74=0.;
        roughnessFactor=.64;
        #ifdef USE_MAP
          // The promenade, grille and planting share this Singapore atlas.
          float band75=fract(vMapUv.y);
          window74=fade74*smoothstep(.130,.143,band75)*(1.-smoothstep(.552,.57,band75));
        #endif`:`float window74=fade74*${pane?'1.':`smoothstep(.005,.026,grey74)*(1.-smoothstep(.10,.22,grey74))
          *smoothstep(-.009,.014,diffuseColor.b-diffuseColor.r)`};`}
        if(window74>.005){
          vec3 dir74=ray74/max(.001,dist74);
          vec3 rd74=vec3(vec2(dot(dir74,tangent74),dir74.y)/size75,max(.01,-dot(dir74,n74))/5.);
          vec3 origin74=vec3(fract(cell74),0.);
          vec3 side74=step(vec3(0.),rd74);
          vec3 hitT74=abs(side74-origin74)/max(abs(rd74),vec3(.00001));
          float t74=min(min(hitT74.x,hitT74.y),hitT74.z);
          vec3 hit74=clamp(origin74+rd74*t74,0.,1.);
          float seed74=fract(52.982*fract(dot(floor(cell74),vec2(.06711,.005837))));
          vec3 room74=mix(vec3(.021,.032,.042),vec3(.096,.085,.064),seed74);
          float ceiling74=smoothstep(.985-min(.16,fp74.y*.55),1.,hit74.y);
          room74*=mix(.45,1.3,hit74.y)*(.74+.26*hit74.z);
          vec2 edge74=min(origin74.xy,1.-origin74.xy);
          vec2 mask74=smoothstep(vec2(.006),vec2(.019)+fp74*.55,edge74);
          float frame75=mask74.x*mask74.y;
          float face74=smoothstep(.03,.46,-dot(dir74,n74));
          ${pane||kind==='suite'||kind==='tower'?`
          // A shallow roller shade moves with the frame. Vertical partitions
          // and ceiling strips are sampled at the ray hit, behind the glass.
          float fw75=.008+max(fp74.x,fp74.y)*.65;
          float roll75=.96-.57*pow(seed74,3.);
          float blind75=smoothstep(roll75-fw75,roll75+fw75,origin74.y);
          float stripe75=1.-smoothstep(.055,.075+fw75,abs(fract(hit74.z*2.)-.5));
          float trim75=smoothstep(.04,.04+fw75,abs(hit74.x-.5));
          float lamp75=ceiling74*stripe75*trim75;
          float divider75=1.-smoothstep(.014,.02+fw75,abs(hit74.z-.62));
          // Inner transom and the return of the side partitions, evaluated
          // at the ray hit. Filter narrow edges before they can flicker.
          float corner89=min(min(hit74.x,1.-hit74.x),min(hit74.y,1.-hit74.y));
          float rear89=smoothstep(.96-fw75,1.,hit74.z);
          float base89=1.-smoothstep(.07,.105+fw75,hit74.y);
          room74*=1.-.54*divider75;
          room74*=1.-.32*max(base89,rear89*(1.-smoothstep(.014,.09+fw75,corner89)));
          room74+=vec3(.024,.033,.040)*rear89*hit74.y;
          room74+=lamp75*vec3(.44,.40,.31);
          room74=mix(room74,vec3(.155,.144,.123),blind75);
          vec3 lampTint75=mix(vec3(1.,.65,.36),vec3(.64,.83,1.),smoothstep(.34,.83,seed74));
          float occ75=mix(.09,.92,smoothstep(.14,.37,seed74));
          float illuminate75=window74*frame75*occ75;
          light75=lampTint75*illuminate75*mix((.12+.19*hit74.y+1.15*lamp75)*(1.-.7*divider75),.11,blind75);
          shade75=1.-.76*window74;
          `:`room74+=ceiling74*vec3(.12,.115,.10)*smoothstep(.12,.21,hit74.z)*(1.-smoothstep(.70,.79,hit74.z));`}
          // Trace the short reveal before the room. A grazing view sees
          // more of the dark jamb, while frontal views retain the interior.
          vec2 entry80=origin74.xy+rd74.xy*(.12/max(.12,-dot(dir74,n74)));
          vec2 reveal80=min(entry80,1.-entry80);
          vec2 clear80=smoothstep(-fp74*.45,vec2(.012)+fp74*.55,reveal80);
          float open80=clear80.x*clear80.y;
          float recess80=frame75*(1.-open80);
          room74=mix(vec3(.019,.023,.025),room74,open80);
          room74*=mix(.24,1.,frame75);
          light75*=open80;
          diffuseColor.rgb=mix(diffuseColor.rgb,room74,face74*window74*.82);
          float gloss80=.052+.018*seed74+.32*recess80;
          roughnessFactor=mix(roughnessFactor,gloss80,window74);
          metalnessFactor*=1.-window74;
        }`}
      }`)
  }
  m.customProgramCacheKey=()=>key+'|rooms89:'+kind+':'+Number(pit)+':'+Number(pitGlass)+':'+Number(hospitality)
  m.userData.foot74=true
}

/** Source meshes are frequently batched in absolute world coordinates.
 * Interpolate in metres before clamping. Stores 1/256 m, up to 256 m. */
export function facadeBase(mesh:T.Mesh) {
  const geo=mesh.geometry,p=geo.attributes.position
  if(!p || geo.hasAttribute('aBase74'))return
  const e=mesh.matrixWorld.elements,axis=new T.Vector3(e[1],e[5],e[9])
  const height=(i:number)=>p.getX(i)*axis.x+p.getY(i)*axis.y+p.getZ(i)*axis.z
  let base=Infinity
  for(let i=0;i<p.count;i++)base=Math.min(base,height(i))
  const levels=new Uint16Array(p.count)
  for(let i=0;i<p.count;i++)levels[i]=Math.min(65535,Math.round((height(i)-base)*256))
  geo.setAttribute('aBase74',new T.BufferAttribute(levels,1))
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
    // Give each exclusive quad its own local room coordinates. Never change
    // vertex topology or assign conflicting UVs on welded atlas boundaries.
    const owner=new Int32Array(attributes.position.count)
    for(let i=0;i<index.count;i++){
      const vertex=index.getX(i),quad=1+Math.floor(i/6)
      owner[vertex]=owner[vertex] && owner[vertex]!==quad ? -1 : quad
    }
    let coords:Uint16Array|undefined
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
      let independent=true
      for(let j=0;j<6;j++)if(owner[index.getX(i+j)]<0)independent=false
      if(independent){
        coords??=new Uint16Array(attributes.position.count*4)
        const slot=poses.length
        for(let j=0;j<6;j++){
          const k=index.getX(i+j)*4
          coords[k]=(slot%16)*256+(v[j].dot(x)>left+w*.5?255:1)
          coords[k+1]=Math.floor(slot/16)*256+(v[j].y>bottom+h*.5?255:1)
          coords[k+2]=Math.round(w*256)
          coords[k+3]=Math.round(h*256)
        }
      }
      c.copy(n).multiplyScalar(plane).addScaledVector(x,left+w*.5).addScaledVector(y,bottom+h*.5)
      poses.push(new T.Matrix4().makeBasis(x,y,n).scale(d.set(w,h,1)).setPosition(c).premultiply(inverse))
    }
    if(coords)mesh.geometry.setAttribute('aBase74',new T.BufferAttribute(coords,4))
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
