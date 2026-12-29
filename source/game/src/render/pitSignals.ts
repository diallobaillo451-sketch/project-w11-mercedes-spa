import * as T from 'three'

// World centres of the separate lens islands in the shipped Meshopt tiles.
// Shared materials (including Imola's start gantry) must never be tinted
// globally. Columns are x, z, green height, red height and lens radius.
type Head = [number,number,number,number,number]
type Station = [string, RegExp, Head[]]
export const pitHeads:Record<string,Station>={
  barcelona:['t07',/^Merged_materials/,[[-155.343,218.495,.877,1.449,.134],[-154.963,218.664,.877,1.449,.134]]],
  marina:['t00',/^Merged_materials/,[[35.961,152.766,1.975,2.574,.145],[35.565,152.825,1.975,2.574,.145]]],
  sepang:['base',/^Merged_materials/,[[396.175,-17.542,1.761,2.361,.143],[396.14,-17.94,1.762,2.362,.143]]],
  // The actual light is at the end of the garages before the pit tunnel.
  yas:['t00',/^Merged_materials/,[[20.923,68.147,1.498,2.071,.153],[20.584,68.322,1.498,2.071,.153]]],
  redbull:['t01',/^Merged_materials/,[[74.634,-10.855,2.617,3.183,.14],[74.736,-10.492,2.617,3.183,.14]]],
  bahrain:['t08',/^Material_41/, [[-32.882,478.896,2.327,2.934,.147],[-32.478,478.896,2.327,2.934,.147]]],
  hungaroring:['t01',/^Merged_materials/,[[-108.542,-103.304,.375,.975,.155],[-108.313,-103.632,.375,.975,.155]]],
  interlagos:['t09',/^props/,[[14.806,269.406,3.589,4.291,.167]]],
  imola:['t09',/^(red|green)_light/i,[[-221.401,-42.713,3.013,2.707,.146]]],
  albertpark:['t04',/^Merged_materials/,[[-131.905,-141.432,1.431,2.031,.153],[-131.629,-141.721,1.431,2.031,.153]]],
  nurburgring:['t50',/^gantry_b/,[[-355.207,362.1,1.272,2.301,.19]]],
  shanghai:['t20',/^Merged_materials/,[[-157.586,29.601,1.757,2.357,.146],[-157.49,29.989,1.757,2.357,.146]]],
  magnycours:['t00',/^TYREWALLD1.*_93/,[[-24.395,-17.535,.705,1.184,.113],[-24.14,-17.624,.705,1.184,.113]]],
  montreal:['t00',/^EmptyMat/,[[-5.84,145.734,1.794,2.642,.176]]],
}

// Attach to the original material before compilation. Only the surveyed
// bulbs receive emission. There is no substitute pole, sign or extra draw.
export function bindPitSignal(m:T.MeshStandardMaterial,id:string,tile:string,open:{value:number}){
  const station=pitHeads[id]
  if(!station || tile!==station[0] || !station[1].test(m.name) ||
     !m.isMeshStandardMaterial || m.userData.pit82)return
  const heads=station[2],prev=m.onBeforeCompile,key=m.customProgramCacheKey()
  const lenses=heads.map(([x,z,green,red,r])=>{
    const distance=(h:number)=>`(vPit82-vec3(${x.toFixed(4)},${h.toFixed(4)},${z.toFixed(4)}))`
    return `{
      vec3 a=${distance(green)}, b=${distance(red)};
      vec2 l=1.-smoothstep(vec2(${(.6*r*r).toFixed(6)}),vec2(${(r*r).toFixed(6)}),vec2(dot(a,a),dot(b,b)));
      lamp82=max(lamp82,l);
    }`
  }).join('\n')
  m.onBeforeCompile=(sh,r)=>{
    prev.call(m,sh,r)
    sh.uniforms.uRelease82=open
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vPit82;')
      .replace('#include <project_vertex>','#include <project_vertex>\nvPit82=(modelMatrix*vec4(transformed,1.)).xyz;')
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vPit82; uniform float uRelease82;')
      .replace('#include <opaque_fragment>',`
        vec2 lamp82=vec2(0.);
        ${lenses}
        outgoingLight=mix(outgoingLight,vec3(.009),.91*max(lamp82.x,lamp82.y));
        outgoingLight+=mix(vec3(4.,.032,.006)*lamp82.y,vec3(.028,3.8,.135)*lamp82.x,uRelease82);
        #include <opaque_fragment>`)
  }
  m.userData.pit82=true
  m.customProgramCacheKey=()=>key+'|pit82'+id
  m.needsUpdate=true
}
