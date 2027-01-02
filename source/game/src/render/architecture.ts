import type { MeshStandardMaterial } from 'three'
import { interior } from './facades.ts'

export type Finish = 'glass' | 'concrete' | 'steel' | 'panel' | 'canopy' | 'garage' | 'suite' | 'tower' | 'stone' | 'cladding' | 'seat' | 'rubber' | 'roof'

// Names come from the texture atlases, not the physical surface classifier.
// In particular, Yas window frames and the start lights share neither finish nor emission.
export function finishOf(id: string, name: string, cls: string): Finish | null {
  // Surveyed Interlagos pit atlases. M11 has black glazing and white
  // mullions, M76 also includes the concrete sill. Preserve cutouts.
  if(id==='interlagos' && cls==='building'){
    if(/^rmbla\.004 M(4|11|76)$/.test(name))return 'suite'
    if(/^rmbla\.004 M(20|32|37|78)$/.test(name))return 'concrete'
  }
  if (id === 'yas') {
    if (/^tentrail_(48|49|51|74)$/.test(name)) return 'suite'
    if (/^tentrail_(50|65|67)$/.test(name)) return 'garage'
    if (name === 'tentrail_6') return 'canopy'
    if (/^tentrail_(17|45|53|54)$/.test(name)) return 'steel'
    if (/^tentrail_(0|10|15|23|61)$/.test(name)) return 'concrete'
  }
  if (id === 'marina') {
    // Merged daylight atlases. Do not scatter office lights across scaffolding,
    // sponsor graphics, bridge trusses, grass or the pit wall.
    const src = /^11001Mtl_(\d+)$/.exec(name)
    if (src) {
      const index = Number(src[1])
      if(index===7)return 'suite'
      if ([20,31,32,44,66,67].includes(index)) return 'stone'
      if ([48,81,82,83,86,90].includes(index)) return 'garage'
      if ([3,4,5,9,79].includes(index)) return 'steel'
      if ([17,21,23,24,25,26,27,28,29,30,33,35,36,37,38,39,40,41,42,45,46,54,55,56,57,58,59,61,62,70].includes(index)) return 'tower'
    }
    if (name === 'Merged_materials') return 'concrete'
  }
  // The Spa kit stores painted pit siding and doors as 50–100% metal.
  // Limit overrides to known, opaque materials without author-supplied ORM.
  if (/^(box1[-_](ppix|map|multimap)|box-door2?|garage[-_]door|metals1)([.]|$)/i.test(name)) return 'garage'
  if (/^(main-gstand|gstand|house[s]?\d+|grandstand|tribune)([._-]|$)/i.test(name)) return 'cladding'
  if (/^(walls?|concrete-barrie-(red|raw))([.]|$)/i.test(name)) return 'concrete'
  if (/^(barriers?|tecpro|wallpaint)([._-]|$)/i.test(name)) return 'panel'
  if (/^(grails?|grail_tess|guardrailmat|metals|galvanized)([.]|$)/i.test(name)) return 'steel'
  if (/^(Hotel\.glasses|glass_B|window_doors|Glass-blend)(\.|$)/i.test(name)) return 'glass'
  if (/^(HotelConcrete|Hotel|building|buildings)(\.|$)/i.test(name)) return name.startsWith('HotelConcrete') ? 'concrete' : 'cladding'
  if (cls === 'glass' || /^(glass|windows?|vitre)([_.]|$)/i.test(name)) return 'glass'
  if (cls === 'banner' || /^(billboard|advert|sponsor)([_.]|$)/i.test(name)) return 'panel'
  if (/^(guardrail|armco|railings?|steel|metallic|metal)([_.]|$)/i.test(name)) return 'steel'
  if (/^(concrete|cement|beton)([_.]|$)/i.test(name)) return 'concrete'
  if (/^(seat|seats|seatplastic)([_.]|$)/i.test(name)) return 'seat'
  if (/^(tyres?wall|tyrewalld1|tyre-wall)([_.]|$)/i.test(name)) return 'rubber'
  if (/^(roof_fabric|roof_membrane|awning|canvas)([_.]|$)/i.test(name)) return 'roof'
  if (cls === 'stand' || cls === 'building' || cls === 'grandstand' || cls === 'houses') return 'cladding'
  if (cls === 'barrier') return 'panel'
  return null
}

const response: Record<Finish, [number, number]> = {
  glass: [0,.05], suite: [0,.05], steel: [.86,.48], garage: [.14,.58],
  concrete: [0,.85], panel: [0,.51], canopy: [0,.77], tower: [0,.54],
  stone: [0,.84], cladding: [0,.65], seat: [0,.57], rubber: [0,.87], roof: [0,.81]
}

export function finishArchitecture(m: MeshStandardMaterial, id: string) {
  if (m.userData.finish52 || m.metalnessMap || m.roughnessMap) return
  const finish = finishOf(id, m.userData.w11_src || m.name, m.userData.w11_class)
  if (!finish || ((m.transparent || m.alphaTest) && finish !== 'glass' && finish !== 'suite')) return
  m.userData.finish52 = finish
  const [metal, rough] = response[finish]
  m.metalness = metal
  m.roughness = rough
  if ((finish === 'garage' || finish === 'cladding') && id !== 'yas' && id !== 'marina') {
    // Keep windows, frames and painted panels in the original atlas. Only dark,
    // cool, vertical texels get a glass-like response. Wash out subpixel seams.
    const old = m.onBeforeCompile, key = m.customProgramCacheKey()
    const door = /door/i.test(m.name)
    const fascia = id==='interlagos' && m.userData.w11_src==='rmbla.004 M44'
    m.onBeforeCompile = (sh,r) => {
      old.call(m,sh,r)
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec4 vFacade;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 wallPos = vec4(transformed,1.);
          #ifdef USE_INSTANCING
            wallPos = instanceMatrix*wallPos;
          #endif
          vFacade = vec4((modelMatrix*wallPos).xyz,inverseTransformDirection(normalize(normalMatrix*normal),viewMatrix).y);`)
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec4 vFacade;')
        .replace('#include <metalnessmap_fragment>',  `#include <metalnessmap_fragment>
      {
        vec3 facade = diffuseColor.rgb;
        float value = dot(facade,vec3(.2126,.7152,.0722));
        float upright = 1.-smoothstep(.17,.65,abs(vFacade.w));
        float pane = smoothstep(.005,.025,value)*(1.-smoothstep(.075,.19,value))
          *smoothstep(-.009,.014,facade.b-facade.r)*upright;
        float clouding = sin(dot(vFacade.xz,vec2(.71,.55))+vFacade.y*.33);
        // Resolve recessed glazing and narrow frame lips from the existing
        // atlas. The derivatives fade the bevel when it falls below a pixel.
        float px77=length(fwidth(vFacade.xyz));
        float resolve77=(1.-smoothstep(.078,.39,px77))*upright;
        float border77=clamp(fwidth(pane)*1.3,0.,1.)*resolve77;
        float lip77=clamp(dFdy(pane)*1.8,-1.,1.)*resolve77;
        float panel77=sin(dot(vFacade.xz,vec2(.082,-.071))+.26*clouding);
        diffuseColor.rgb*=1.+.037*panel77*upright-.15*border77+.11*lip77;
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.84,.95,1.08),.67*pane);
        roughnessFactor = mix(roughnessFactor+.038*clouding,.15+.034*clouding,pane);
        roughnessFactor=mix(roughnessFactor,.64,border77);
        metalnessFactor *= 1.-pane;
        // Pressure-folded seams in the metal siding. Separate the footprint
        // of each axis so a receding wall loses vertical joints first.
        ${fascia?`
        vec2 sheet89=vec2((vFacade.z+17.45)/3.14,(vFacade.y-6.39)/.99);
        vec2 width89=max(fwidth(sheet89),vec2(.0001));
        vec2 folded89=fract(sheet89+.5)-.5;
        vec2 joint89=(1.-smoothstep(vec2(.003,.009),vec2(.009,.027)+width89*.59,abs(folded89)))
          *(1.-smoothstep(vec2(.12),vec2(.5),width89));
        float enamel89=upright*(1.-pane)*smoothstep(.15,.43,value);
        float seam89=max(joint89.x,joint89.y)*enamel89;
        float lip89=joint89.y*clamp(folded89.y/max(.012,width89.y),-1.,1.);
        float weather89=smoothstep(6.4,8.35,vFacade.y)*(1.-smoothstep(8.35,8.58,vFacade.y));
        diffuseColor.rgb*=1.-.40*seam89+enamel89*(.18*lip89-.14*weather89-.075);
        roughnessFactor=mix(roughnessFactor,.43+.19*seam89,enamel89);
        metalnessFactor=mix(metalnessFactor,.12,enamel89);` : ''}
        ${door ? `
        float panel = vFacade.y*5.2;
        float footprint = max(fwidth(panel),.001);
        float joint = (1.-smoothstep(.015,.05+footprint,abs(fract(panel+.5)-.5)))
          *(1.-smoothstep(.06,.36,footprint))*upright*(1.-pane);
        diffuseColor.rgb *= 1.-.19*joint;
        roughnessFactor += .15*joint;` : ''}
      }`)
    }
    m.customProgramCacheKey = () => key + (door ? '|pit-door' : fascia ? '|pit-fascia89' : '|facade')
  }
  if (['glass','suite','tower','cladding','stone','concrete'].includes(finish) ||
      (finish==='garage' && !/door|metals/i.test(m.name))) interior(m,finish)
  if (finish === 'glass' || finish === 'suite') {
    if (m.transparent) m.depthWrite = false
    if(id==='interlagos' && finish==='suite' && 'specularIntensity' in m)m.specularIntensity=.82
    m.envMapIntensity *= 1.18
  }
}

// Analytic area fill tied to the existing lux map. No extra light, sampler or pass.
// Uses view-space normals AFTER the normal maps, and leaves original alpha intact.
export function nightFinish(finish: Finish | undefined, yas: boolean) {
  if (!finish) return ''
  const tint = yas ? 'vec3(.69,.85,1.08)' : 'vec3(1.,.88,.71)'
  return `{
    vec3 n52 = inverseTransformDirection(normal, viewMatrix);
    float lux52 = dot(nl, vec3(.2126,.7152,.0722));
    float vertical52 = 1. - abs(n52.y);
    float h52 = vNLW.y;
    float al52 = dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
    vec3 fill52 = mix(${tint},vec3(.91,.97,1.),lux52);
    ${finish === 'canopy' ? `
      float edge = smoothstep(18.,29.,h52);
      float rim = (1.-smoothstep(18.32,18.54,h52)) * smoothstep(17.9,18.2,h52);

      totalEmissiveRadiance = totalEmissiveRadiance * .32 + rim * vec3(2.4,2.7,3.1);
      totalEmissiveRadiance += diffuseColor.rgb * mix(vec3(.045,.15,.23),vec3(.32,.23,.14),edge) * (.6+.4*abs(n52.y));`
    : finish === 'suite' || finish === 'glass' ? `
      float f52 = pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);
      float pane52 = smoothstep(.015,.05,al52)*(1.-smoothstep(.26,.65,al52));
      vec2 uv52 = vec2(dot(vNLW.xz,vec2(-n52.z,n52.x)), h52)/vec2(4.2,3.55);
      float detail52 = 1.-smoothstep(.18,.75,max(fwidth(uv52.x),fwidth(uv52.y)));
      float room52 = fract(sin(dot(floor(uv52),vec2(13.71,85.14)))*4391.);
      float interior52 = mix(.38, smoothstep(.32,.67,room52), detail52);
      totalEmissiveRadiance += vec3(.94,.63,.36)*interior52*pane52*vertical52*.52*uWin*shade75 + light75*uWin;
      totalEmissiveRadiance += fill52*(.027+.16*f52)*(.5+lux52);`
    : finish === 'tower' ? `
      // Use the dark/cool panes of the existing atlas as an occupancy mask.
      float pane52 = (1.-smoothstep(.085,.245,al52))*smoothstep(-.045,.012,diffuseColor.b-diffuseColor.r);
      vec2 unit52 = vec2(dot(vNLW.xz,vec2(-n52.z,n52.x))*.22,h52*.296);
      vec2 delta52 = fwidth(unit52);
      float seed52 = fract(sin(dot(floor(unit52),vec2(12.177,41.125)))*5273.);
      float offices52 = mix(.29,smoothstep(.45,.86,seed52),1.-smoothstep(.2,.82,max(delta52.x,delta52.y)));
      vec3 lamp52 = mix(vec3(1.,.61,.32),vec3(.62,.85,1.),smoothstep(.63,.91,seed52));
      totalEmissiveRadiance += lamp52*offices52*pane52*smoothstep(3.,11.,h52)*vertical52*.83*uWin*shade75 + light75*uWin*smoothstep(3.,11.,h52);
      roughnessFactor = mix(roughnessFactor,.05,pane52*vertical52);`
    : finish === 'stone' ? `
      float uplight52 = (1.-smoothstep(2.,24.,h52))*vertical52;
      totalEmissiveRadiance += diffuseColor.rgb*vec3(.84,.5,.21)*uplight52*(.55+lux52);`
    : finish === 'garage' && !yas ? `
      float glass52 = smoothstep(.005,.04,al52)*(1.-smoothstep(.055,.19,al52))*vertical52;
      float floors52 = smoothstep(2.,6.,h52)*(1.-smoothstep(17.,24.,h52));
      totalEmissiveRadiance *= .68;
      totalEmissiveRadiance += glass52*floors52*vec3(.12,.22,.29)*uWin;
      roughnessFactor = mix(roughnessFactor,.34,glass52);`
    : finish === 'garage' ? `
      float wash52 = smoothstep(.05,3.3,h52)*(1.-smoothstep(3.3,5.,h52));
      totalEmissiveRadiance += diffuseColor.rgb * fill52 * (.24+1.35*wash52)*vertical52;`
    : finish === 'panel' ? `
      totalEmissiveRadiance += diffuseColor.rgb * (.12+.38*lux52)*(.35+.65*vertical52);`
    : `
      float bounce52 = (1.-smoothstep(4.,28.,h52))*(.22+.78*lux52);
      totalEmissiveRadiance += diffuseColor.rgb*fill52*bounce52*(.12+.32*vertical52);`}
  }`
}
