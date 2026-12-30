import type { Mesh, MeshStandardMaterial, Object3D } from 'three'

// Shared by the four tyre and rim programs, including rivals. Half a frame
// at real playback speed, bounded for frame stalls and paused replay.
export const wheelExposure={value:1/120}

/** Invert the local wheel-plane Jacobian to map both axes of rotation
 * into the material's UV chart. Four extra shutter samples, same cost in
 * texture reads as the old tangent filter. Works with mirrored UVs. */
export const angularSamples = /* glsl */ `
#ifdef USE_MAP
{
  vec2 p74=vWheel74;
  vec2 a74=dFdx(p74),b74=dFdy(p74);
  vec2 x74=dFdx(vMapUv),y74=dFdy(vMapUv);
  float area74=a74.x*b74.y-a74.y*b74.x;
  float blend74=smoothstep(11.1111,17.,uSpin)*wheelMask74*smoothstep(0.,.002,uExposure74);
  if(blend74>.001 && abs(area74)>1.e-10){
    vec2 arc74=(y74*dot(p74,a74)-x74*dot(p74,b74))/area74;
    vec2 radial86=(x74*(p74.x*b74.y-p74.y*b74.x)+y74*(a74.x*p74.y-a74.y*p74.x))/area74;
    // Sample R(+/-a)p and R(+/-2a)p. Bound the chart displacement
    // near the tyre shoulder, where the plane is almost edge-on.
    float angle86=min(.16,uSpin*uExposure74*(.2/.33));
    angle86=min(angle86,.032/max(.0001,length(arc74)+angle86*length(radial86)));
    float s86=sin(angle86),c86=cos(angle86);
    vec2 side86=arc74*s86, inset86=radial86*(c86-1.);
    vec2 outer86=side86*(2.*c86), curve86=radial86*(-2.*s86*s86);
    vec2 room86=.5-abs(fract(vMapUv)-.5)-abs(outer86)-abs(curve86);
    blend74*=smoothstep(0.,.006,min(room86.x,room86.y));
    if(blend74>.001){
      vec2 uv86=vMapUv+inset86, uvFar86=vMapUv+curve86;
      vec3 sum74=textureGrad(map,uv86+side86,x74,y74).rgb
                +textureGrad(map,uv86-side86,x74,y74).rgb
                +textureGrad(map,uvFar86+outer86,x74,y74).rgb
                +textureGrad(map,uvFar86-outer86,x74,y74).rgb;
      diffuseColor.rgb=mix(diffuseColor.rgb,(diffuseColor.rgb+diffuse*sum74)*.2,blend74);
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
        const wheelVaryings='\nvarying vec2 vWheel74; varying vec3 vAxis87, vRadius87;'
        sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>'+wheelVaryings)
          .replace('#include <begin_vertex>',`#include <begin_vertex>
            vWheel74=position.yz;
            vAxis87=normalize(normalMatrix[0]);
            vRadius87=normalMatrix*vec3(0.,position.yz);`)
        sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>'+wheelVaryings+' uniform float uSpin,uExposure74;')
          .replace('#include <map_fragment>',`#include <map_fragment>
            float radius87=length(vWheel74);
            float wheelMask74=smoothstep(.02,.07,radius87)*(1.-smoothstep(8.,26.,length(vViewPosition)));
            ${angularSamples}
            // Once the shutter sweeps across a spoke, the time-averaged
            // highlight follows the rim's cross section, not individual facets.
            float arc87=smoothstep(11.1111,20.,uSpin)*smoothstep(.19,.89,uSpin*uExposure74/.33);
            float spoke87=arc87*wheelMask74*(1.-smoothstep(.117,.147,radius87));
            #ifdef USE_MAP
              // Keep high-contrast stamps on narrow spoke UV islands
              // from flashing when the arc no longer fits the chart.
              diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.033,.035,.038),.95*arc87*wheelMask74);
            #endif`)
          .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
            roughnessFactor=mix(roughnessFactor,.54,wheelMask74*smoothstep(11.1111,31.,uSpin)*smoothstep(0.,.004,uExposure74));`)
          .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
            vec3 axial87=vAxis87*(dot(vAxis87,isOrthographic?vec3(0.,0.,1.):vViewPosition)<0.?-1.:1.);
            vec3 radial87=vRadius87*inversesqrt(max(1.e-10,dot(vRadius87,vRadius87)));
            vec3 mean87=normalize(axial87-radial87*mix(.25,1.45,smoothstep(.057,.124,radius87)));
            normal=normalize(mix(normal,mean87,.94*spoke87));`)
      }
      m.customProgramCacheKey=()=>key+'|rim-exposure87'
      copies.set(src,m)
      owned?.push(m)
    }
    mesh.material=m
  })
}
