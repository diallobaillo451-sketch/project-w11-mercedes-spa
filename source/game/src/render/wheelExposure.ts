import type { Mesh, MeshStandardMaterial, Object3D } from 'three'

// Shared by the four tyre and rim programs, including rivals. Half a frame
// at real playback speed, bounded for frame stalls and paused replay.
export const wheelExposure={value:1/120}

/** Local YZ is the wheel plane. Differentiate the UV chart along the tangent
 * of rotation, not across the circular paint bands. Clamp at atlas borders.
 * For very wide arcs the filtered annulus in the tyre shader takes over. */
export const angularSamples = /* glsl */ `
#ifdef USE_MAP
{
  vec2 p74=vWheel74;
  vec2 a74=dFdx(p74),b74=dFdy(p74);
  vec2 x74=dFdx(vMapUv),y74=dFdy(vMapUv);
  float area74=a74.x*b74.y-a74.y*b74.x;
  float blend74=smoothstep(11.1111,17.,uSpin)*wheelMask74;
  if(blend74>.001 && abs(area74)>1.e-10){
    vec2 arc74=(y74*dot(p74,a74)-x74*dot(p74,b74))/area74;
    vec2 delta74=arc74*min(.34,uSpin*uExposure74/.33)*.2;
    delta74*=min(1.,.026/max(1.e-6,length(delta74)));
    vec2 span74=abs(delta74)*2.;
    if(all(greaterThan(fract(vMapUv),span74)) && all(lessThan(fract(vMapUv),1.-span74))){
      vec3 sum74=vec3(0.);
      for(int j=-2;j<=2;j++){
        if(j!=0)sum74+=textureGrad(map,vMapUv+float(j)*delta74,x74,y74).rgb;
      }
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.2+diffuse*sum74*.2,blend74);
    }
  }
}
#endif
`

/** Keep the original buffers and shader hooks. Only the spin value differs
 * per wheel. Never attach wheel uniforms to a shared team prototype. */
export function bindRimExposure(spin:Object3D, speed:{value:number}, owned?:MeshStandardMaterial[]){
  const copies=new Map<MeshStandardMaterial,MeshStandardMaterial>()
  spin.traverse(o=>{
    const mesh=o as Mesh
    if(!mesh.isMesh || Array.isArray(mesh.material))return
    const src=mesh.material as MeshStandardMaterial
    if(!src.isMeshStandardMaterial || !/wheel_hub|rim/i.test(src.name) || /blur/i.test(src.name))return
    let m=copies.get(src)
    if(!m){
      m=src.clone()
      const key=src.customProgramCacheKey(),prev=src.onBeforeCompile
      m.onBeforeCompile=(sh,r)=>{
        prev.call(src,sh,r)
        Object.assign(sh.uniforms,{uSpin:speed,uExposure74:wheelExposure})
        sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vWheel74;')
          .replace('#include <begin_vertex>','#include <begin_vertex>\nvWheel74=position.yz;')
        sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vWheel74; uniform float uSpin,uExposure74;')
          .replace('#include <map_fragment>',`#include <map_fragment>
            float wheelMask74=smoothstep(.02,.07,length(vWheel74))*(1.-smoothstep(8.,26.,length(vViewPosition)));
            ${angularSamples}`)
          .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
            roughnessFactor=mix(roughnessFactor,.54,wheelMask74*smoothstep(11.1111,31.,uSpin));`)
      }
      m.customProgramCacheKey=()=>key+'|rim-exposure'
      copies.set(src,m)
      owned?.push(m)
    }
    mesh.material=m
  })
}
