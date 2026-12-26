import * as T from 'three'
import type { Habitat } from './venues.ts'

// One R8 image per venue. Bake soft occlusion in world XZ instead of
// drawing thousands of floating decals on inclined ground.
export function canopyShade(trees:{x:number,z:number,w:number}[],size:number){
  let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity
  for(const t of trees){
    x=Math.min(x,t.x);z=Math.min(z,t.z);X=Math.max(X,t.x);Z=Math.max(Z,t.z)
  }
  x-=18;z-=18
  const sx=1/(X-x+18),sz=1/(Z-z+18)
  const pixels=new Uint8Array(size*size)
  for(const t of trees){
    const u=(t.x-x)*sx*size,v=(t.z-z)*sz*size
    const a=Math.max(1.3,t.w*.64*sx*size),b=Math.max(1.3,t.w*.64*sz*size)
    for(let j=Math.max(0,Math.floor(v-b));j<=Math.min(size-1,v+b);j++){
      for(let i=Math.max(0,Math.floor(u-a));i<=Math.min(size-1,u+a);i++){
        const k=i+j*size,d=1-((u-i-.5)/a)**2-((v-j-.5)/b)**2
        if(d>0)pixels[k]=Math.min(255,pixels[k]+210*d*d)
      }
    }
  }
  const map=new T.DataTexture(pixels,size,size,T.RedFormat)
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true;map.needsUpdate=true
  return {map,uv:new T.Vector4(x,z,sx,sz)}
}

export function terrainFinish(m:T.MeshStandardMaterial,habitat:Habitat,shade:ReturnType<typeof canopyShade>,weather:T.Vector4,ridge:boolean,atlas:T.Texture,treeLine?:T.Texture){
  if(m.userData.verge66||m.transparent)return
  m.userData.verge66=true
  const prev=m.onBeforeCompile,key=m.customProgramCacheKey()
  const green=new T.Color(habitat.ground)
  green.multiplyScalar(1/(.213*green.r+.715*green.g+.072*green.b))
  const floor=habitat.season>=.16?7:habitat.grove>70?5:6
  m.customProgramCacheKey=()=>key+(treeLine?'|alpine66':ridge?'|ridge66':'|verge66'+floor)
  m.onBeforeCompile=(sh,r)=>{
    prev.call(m,sh,r)
    sh.uniforms.uVerge66={value:green}
    sh.uniforms.uSoil66={value:atlas}
    sh.uniforms.uShade66={value:shade.map}
    sh.uniforms.uRegion66={value:shade.uv}
    sh.uniforms.uForestSky66={value:weather}
    // Both retained bands are one row high. The vertex remap keeps the
    // horizontal coordinate continuous across repetitions and tile edges.
    // Modulate phase in world space so different slopes do not line up.
    if(treeLine){
      sh.uniforms.uLine66={value:treeLine}
      sh.vertexShader=sh.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
        vec3 base66=(modelMatrix*vec4(position,1.)).xyz;
        float shift66=.083*sin(dot(base66.xz,vec2(.004,.006)));
        vMapUv=vec2(uv.x+shift66,clamp((uv.y+(uv.y<-.5?1.:.119))/.118,0.,1.));`)
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
        uniform sampler2D uLine66;`)
        .replace('#include <map_fragment>', 'diffuseColor *= texture2D(uLine66,vMapUv);')
        .replace('#include <opaque_fragment>',`
          outgoingLight += diffuseColor.rgb*.24;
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
        vFogDepth*=mix(1.,.64,clamp(uForestSky66.w*1.6,0.,1.));
      #endif`)
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 vLand66;uniform vec3 uVerge66;
      uniform sampler2D uShade66,uSoil66;uniform vec4 uRegion66;`)
      .replace('#include <color_fragment>',`#include <color_fragment>
      {
        vec2 p=vLand66.xz;
        float lum=dot(diffuseColor.rgb,vec3(.213,.715,.072));
        ${ridge?`
          float fold=sin(dot(p,vec2(.0071,.011))+vLand66.y*.018);
          float bank=sin(dot(p,vec2(.025,-.014))+.9*fold);
          float stand=sin(dot(p,vec2(-.058,.061))+1.8*bank);
          vec3 slope=mix(vec3(.48,.83,.69),vec3(.84,1.14,.72),.5+.5*bank);
          diffuseColor.rgb=mix(diffuseColor.rgb,lum*slope,.53)*(1.08+.22*fold+.11*stand);
        `:`
          float under=texture2D(uShade66,(p-uRegion66.xy)*uRegion66.zw).r;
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
          local=mix(local,litter,.49*under*near66*green66);
          diffuseColor.rgb=local*(1.+(.085*patch66+.042*tuft+.35*grain*near66)*green66)*(1.-.41*under);
        `}
      }`)
  }
}
