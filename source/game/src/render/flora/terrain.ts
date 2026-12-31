import * as T from 'three'
import type { Habitat } from './venues.ts'

// The imported _90 atlas is made of short grass clumps. Its metadata says
// "trees", as do several chain-link fences. Only these tufts need a lawn
// normal on BOTH faces and a coverage fade before the alpha mips flatten.
export function meadowCards(m:T.MeshStandardMaterial,msaa:boolean){
  if(m.userData.meadow67 || !m.alphaTest || !m.map)return
  m.userData.meadow67=true
  m.userData.skipGroundBake=true
  m.roughness=.94
  m.metalness=0
  m.alphaToCoverage=msaa
  const prev=m.onBeforeCompile,key=m.customProgramCacheKey()
  m.customProgramCacheKey=()=>key+'|meadow67'
  m.onBeforeCompile=(sh,r)=>{
    prev.call(m,sh,r)
    sh.fragmentShader=sh.fragmentShader.replace('#include <alphatest_fragment>',`
      float tuft67=1.-smoothstep(8.,34.,length(vViewPosition));
      diffuseColor.a*=tuft67;
      #include <alphatest_fragment>
      // The photograph includes bright straw along the card edges. Carry
      // that contrast into the local lawn pigment, with a soft ceiling.
      float tuftL=dot(diffuseColor.rgb,vec3(.213,.715,.072));
      vec3 tuftColor=vec3(.065,.092,.032)*clamp(.53+tuftL*2.35,.61,1.31);
      diffuseColor.rgb=mix(tuftColor,min(diffuseColor.rgb,2.*tuftColor),.22);`)
      .replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
        normal=normalize(mat3(viewMatrix)*vec3(0.,1.,0.));
        nonPerturbedNormal=normal;`)
  }
  m.needsUpdate=true
}

// One R8 image per venue. Bake soft occlusion in world XZ instead of
// drawing thousands of floating decals on inclined ground.
export function canopyShade(trees:{x:number,z:number,w:number,h:number}[],size:number){
  let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity
  for(const t of trees){
    x=Math.min(x,t.x);z=Math.min(z,t.z);X=Math.max(X,t.x);Z=Math.max(Z,t.z)
  }
  x-=48;z-=48
  const sx=1/(X-x+48),sz=1/(Z-z+48)
  const pixels=new Uint8Array(size*size*2)
  // Orthographic footprint of the crown at the orientation of the day
  // panorama (215 degrees, elevation 47.89). R stays local even in the rain.
  const az=T.MathUtils.degToRad(215),el=T.MathUtils.degToRad(47.894)
  const ux=-Math.sin(az)/Math.tan(el),uz=-Math.cos(az)/Math.tan(el)
  function stamp(u:number,v:number,a:number,b:number,channel:number,gain:number){
    for(let j=Math.max(0,Math.floor(v-b));j<=Math.min(size-1,v+b);j++){
      const dy=((j+.5-v)/b)**2
      for(let i=Math.max(0,Math.floor(u-a));i<=Math.min(size-1,u+a);i++){
        const k=(i+j*size)*2+channel,d=1-((u-i-.5)/a)**2-dy
        if(d>0)pixels[k]=Math.min(255,pixels[k]+gain*d*(channel?1:d))
      }
    }
  }
  for(const t of trees){
    const u=(t.x-x)*sx*size,v=(t.z-z)*sz*size
    const a=Math.max(1.3,t.w*.64*sx*size),b=Math.max(1.3,t.w*.64*sz*size)
    stamp(u,v,a,b,0,210)
    const dx=ux*t.h*sx*size,dz=uz*t.h*sz*size
    const energy=185*Math.min(1,t.w*t.w*sx*sz*size*size*.48)
    stamp(u+dx*.49,v+dz*.49,a,b,1,energy)
    stamp(u+dx*.74,v+dz*.74,a*.79,b*.79,1,energy)
  }
  const map=new T.DataTexture(pixels,size,size,T.RGFormat)
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true;map.needsUpdate=true
  // Sample the perimeter outside this tree's own footprint, once at load.
  // In a dense stand the adjacent crowns intercept oblique skylight. Use
  // the existing red channel so no neighbour search or extra texture is needed.
  function shelter(px:number,pz:number,width:number){
    const u=(px-x)*sx*size,v=(pz-z)*sz*size
    const a=Math.max(2,width*.76*sx*size),b=Math.max(2,width*.76*sz*size)
    function at(i:number,j:number){
      if(i<0||j<0||i>=size||j>=size)return 0
      return pixels[2*(Math.floor(j)*size+Math.floor(i))]
    }
    const surround=at(u-a,v)+at(u+a,v)+at(u,v-b)+at(u,v+b)
      +at(u-.71*a,v-.71*b)+at(u+.71*a,v+.71*b)+at(u-.71*a,v+.71*b)+at(u+.71*a,v-.71*b)
    return Math.min(1,surround/(8*142))
  }
  return {map,uv:new T.Vector4(x,z,sx,sz),shelter}
}

export function terrainFinish(m:T.MeshStandardMaterial,habitat:Habitat,shade:ReturnType<typeof canopyShade>,
  weather:T.Vector4,ridge:boolean,atlas:T.Texture,treeLine=false,soil?:{map:T.Texture,wind:T.Vector4}){
  if(m.userData.verge66||m.transparent)return
  m.userData.verge66=true
  const prev=m.onBeforeCompile,key=m.customProgramCacheKey()
  const skyline=ridge&&!treeLine&&m.name==='Acuredbullring1051Mtl.003_93'
  const green=new T.Color(habitat.ground)
  green.multiplyScalar(1/(.213*green.r+.715*green.g+.072*green.b))
  const floor=habitat.season>=.16?7:habitat.grove>70?5:6
  m.customProgramCacheKey=()=>key+(treeLine?'|alpine66':skyline?'|skyline90':ridge?'|ridge66':'|verge66'+floor)+(soil?'|soil67':'')
  m.onBeforeCompile=(sh,r)=>{
    prev.call(m,sh,r)
    sh.uniforms.uVerge66={value:green}
    sh.uniforms.uSoil66={value:atlas}
    sh.uniforms.uShade66={value:shade.map}
    sh.uniforms.uRegion66={value:shade.uv}
    sh.uniforms.uForestSky66={value:weather}
    // Spielberg's far panorama folds at the top of the original mesh.
    // Its upper faces point down, creating a straight dark band across
    // a continuous photo. Light both rows as a single canopy.
    if(skyline)sh.fragmentShader=sh.fragmentShader.replace('#include <normal_fragment_begin>',`
      #include <normal_fragment_begin>
      normal=normalize(viewMatrix[1].xyz);
      nonPerturbedNormal=normal;`)
    if(treeLine){
      sh.fragmentShader=sh.fragmentShader.replace('#include <normal_fragment_begin>',
        T.ShaderChunk.normal_fragment_begin.replace(/normal \*= faceDirection;/g,''))
        .replace('#include <opaque_fragment>',`
          // Separate the foot of the wooded slope from the lit ridge. Use
          // world elevation so adjoining strips cannot repeat a UV gradient.
          float ridge89=smoothstep(30.,465.,vLand66.y);
          float open89=clamp(uForestSky66.w*1.6,0.,1.);
          outgoingLight*=mix(vec3(.74,.80,.85),vec3(.98,1.,1.02),ridge89);
          outgoingLight+=diffuseColor.rgb*mix(vec3(.055,.078,.115),vec3(.18,.22,.27),ridge89);
          outgoingLight+=vec3(.011,.019,.032)*ridge89*open89;
          #include <opaque_fragment>`)
    }
    sh.vertexShader=sh.vertexShader.replace('#include <common>',`#include <common>
      varying vec3 vLand66;uniform vec4 uForestSky66;`)
      .replace('#include <project_vertex>',`#include <project_vertex>
        vLand66=(modelMatrix*vec4(transformed,1.)).xyz;`)
    // The exported panoramic forest is already photographed through haze.
    // Reduce its second atmospheric pass only under clear skies.
    if(ridge)sh.vertexShader=sh.vertexShader.replace('#include <fog_vertex>',`#include <fog_vertex>
      #ifdef USE_FOG
        vFogDepth*=mix(.96,${skyline?'.49':'.43'},clamp(uForestSky66.w*1.6,0.,1.));
      #endif`)
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 vLand66;uniform vec3 uVerge66;
      uniform sampler2D uShade66,uSoil66;uniform vec4 uRegion66;
      uniform vec4 uForestSky66;
      float crownShadow72=0.;`)
      .replace('#include <color_fragment>',`#include <color_fragment>
      {
        vec2 p=vLand66.xz;
        float lum=dot(diffuseColor.rgb,vec3(.213,.715,.072));
        ${ridge?`
          float fold=sin(dot(p,vec2(.0071,.011))+vLand66.y*.018);
          float bank=sin(dot(p,vec2(.025,-.014))+.9*fold);
          float stand=sin(dot(p,vec2(-.058,.061))+1.8*bank);
          vec3 slope=mix(vec3(.39,.75,.66),vec3(.78,1.06,.61),.5+.5*bank);
          diffuseColor.rgb=mix(diffuseColor.rgb,lum*slope,.52)*(.87+.16*fold+.10*stand);
        `:`
          vec2 shade72=texture2D(uShade66,(p-uRegion66.xy)*uRegion66.zw).rg;
          float under=shade72.x;
          crownShadow72=shade72.y*clamp(uForestSky66.w,0.,1.);
          float patch66=sin(dot(p,vec2(.073,.131))+sin(p.y*.207));
          float tuft=sin(dot(p,vec2(.53,-.34))+2.*patch66);
          float green66=smoothstep(.002,.035,diffuseColor.g-diffuseColor.b);
          vec3 local=mix(diffuseColor.rgb,lum*uVerge66,.38*green66);
          vec2 uv66=mat2(.82,-.57,.57,.82)*p*.42;
          vec2 dx=dFdx(uv66)*vec2(.115,.23),dy=dFdy(uv66)*vec2(.115,.23);
          vec2 cell=(fract(uv66)*.92+.04+vec2(4.,1.))/vec2(8.,4.);
          vec3 blades=textureGrad(uSoil66,cell,dx,dy).rgb;
          vec3 litter=textureGrad(uSoil66,cell+vec2(${((floor-4)/8).toFixed(3)},0.),dx,dy).rgb;
          float near66=1.-smoothstep(14.,55.,distance(cameraPosition,vLand66));
          float grain=clamp(dot(blades,vec3(2.,5.,1.))-.85,-.54,.56);
          float woodland=under*near66*green66;
          local=mix(local,litter,.56*woodland);
          crownShadow72=clamp(crownShadow72*(1.+.66*near66*grain),0.,1.);
          ${soil?`
          if(woodland>.001){
            vec3 soil=textureGrad(uLoam67,cell+vec2(${((floor-4)/8).toFixed(3)},0.),dx,dy).rgb;
            // Detail.ts already supplies the lawn normals. Only resolve litter below trees.
            vec2 slope=mat2(.82,.57,-.57,.82)*((soil.xy-.5)*vec2(1.,-1.));
            loam67=vec3(slope,soil.b-.82)*woodland*(1.-.72*uLoamWind67.z);
          }`:''}
          diffuseColor.rgb=local*(1.+(.118*patch66+.052*tuft+.43*grain*near66)*green66)*(1.-.47*under);
        `}
      }`)
    if(!ridge)sh.fragmentShader=sh.fragmentShader.replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      reflectedLight.directDiffuse*=1.-.73*crownShadow72;
      reflectedLight.directSpecular*=1.-.80*crownShadow72;`)
    if(soil){
      sh.uniforms.uLoam67={value:soil.map}
      sh.uniforms.uLoamWind67={value:soil.wind}
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
        uniform sampler2D uLoam67; uniform vec4 uLoamWind67; vec3 loam67=vec3(0.);`)
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
          roughnessFactor=clamp(roughnessFactor+.43*loam67.z,.04,1.);`)
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
          vec3 soilN=mat3(viewMatrix)*vec3(loam67.x,0.,loam67.y);
          normal=normalize(normal+.57*(soilN-normal*dot(normal,soilN)));`)
    }
  }
}
