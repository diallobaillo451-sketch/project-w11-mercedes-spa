import * as THREE from 'three'
import { roadFinish, waterRoughness } from './roadFinish.ts'
import { wetU } from './weatherfx.ts'
import { landscape } from './finish.ts'
import { asphaltKind, asphaltU } from './asphalt.ts'
import { detailKind, mineralLayer } from './detail.ts'
import { binder67, mineralBed, type Pavement } from './pavement.ts'

/** One shared tile for Performance. RG = gradient, B = fine aggregate, A = low frequency mottling.
 * Reuses the projection of road vertices, with no external image or extra draw pass. */
export function mobileGrain() {
  const size = 256, data = new Uint8Array(size * size * 4)
  let state = 391
  const noise = new Uint8Array(size * size)
  for (let i = 0; i < noise.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    noise[i] = state >>> 24
  }
  const sample = (x: number, y: number) => noise[(y & 255) * size + (x & 255)]
  const coarse = (x: number, y: number) => {
    const i = x >> 4, j = y >> 4, u = (x & 15) / 16, v = (y & 15) / 16
    const a = sample(i & 15, j & 15), b = sample((i + 1) & 15, j & 15)
    const c = sample(i & 15, (j + 1) & 15), d = sample((i + 1) & 15, (j + 1) & 15)
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = (y * size + x) * 4
    data[k] = 128 + (sample(x - 1,y) - sample(x + 1,y)) * .49
    data[k + 1] = 128 + (sample(x,y - 1) - sample(x,y + 1)) * .49
    data[k + 2] = sample(x,y)
    data[k + 3] = coarse(x,y)
  }
  const map = new THREE.DataTexture(data, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

export function applyMobileGround(m: THREE.MeshStandardMaterial, id: string, tex: THREE.Texture, maps?: Pavement) {
  if (m.userData.mobileGround || m.userData.asph || m.userData.detail || m.transparent || m.alphaTest || m.normalMap) return
  const kind = detailKind(m.name, id) ?? asphaltKind(m.name, id)
  if (!kind) return
  const track = kind === 'track', kerb = kind === 'kerb', projected = track || kerb
  const [span, dry] = landscape(id)
  const turf = kind === 'grass', gravel = kind === 'gravel'
  const base = track && maps ? m.userData.pavement67 : 0
  const packed = base ? maps?.road : gravel ? maps?.gravel : null
  const silver = turf && id === 'silverstone'
  const mineral = mineralLayer(id,m.userData.w11_src??m.name,true)
  const [tileFrequency, dryRoughness] = roadFinish(id)
  const scale = turf ? .49 : gravel ? .34 : track ? .64 * tileFrequency : .64
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey()
  m.userData.mobileGround = kind
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r)
    if (projected) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSD; varying vec3 vRoad52;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvRoad52 = aSD;')
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoad52;')
    }
    if (track) {
      sh.uniforms.uWet = wetU.uWet
      sh.uniforms.uCloudFilm = wetU.uCloudFilm
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vRoadUp;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvRoadUp = inverseTransformDirection(normalize(normalMatrix * normal), viewMatrix).y;')
      sh.uniforms.uATrk = asphaltU.uATrk
      sh.uniforms.uATP = asphaltU.uATP
      sh.uniforms.uABrk = asphaltU.uABrk
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uATrk, uABrk; uniform vec4 uATP; uniform float uWet; varying float vRoadUp;\n' + waterRoughness + (base?mineralBed:''))
    }
    sh.uniforms.uGrain47 = { value: packed ?? tex }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGrain47;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vGrain47 = (modelMatrix * vec4(transformed,1.)).xz * ${scale};`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uGrain47; varying vec2 vGrain47;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 micro47 = texture2D(uGrain47, vGrain47) - .5;
        ${packed ? 'micro47 = vec4(micro47.rg,micro47.a,-micro47.b);' : ''}
        float close47 = 1.0 - smoothstep(12., 55., length(vViewPosition));
        // Second footprint breaks repetition and preserves meso-scale variation beyond 55 m.
        vec4 bed52 = texture2D(uGrain47,mat2(.8,.6,-.6,.8)*vGrain47*${(1 / span).toFixed(4)})-.5;
        float age52 = bed52.a * (1.-smoothstep(42.,135.,length(vViewPosition)));
        ${mineral}
        float wear52 = 0.;
        float filteredGrit = 1.-smoothstep(.012,.065,max(fwidth(vGrain47.x),fwidth(vGrain47.y)));
        ${track ? `
        vec2 st52 = vRoad52.xy;
        float along52 = st52.x * uATP.z;
        vec4 surface52 = texture2D(uATrk,vec2((st52.y-uATP.x)*uATP.y,along52));
        vec4 stop52 = texture2D(uABrk,vec2(.5,along52));
        float lateral52 = st52.y - (stop52.g-.5)*20.;
        float up = smoothstep(.70, .95, vRoadUp);
        float valid52 = up*uATP.w*clamp(vRoad52.z,0.,1.)*(1.-smoothstep(8.6,10.2,abs(st52.y)));
        float fallbackMm = up * uWet * (.25 + 2.8 * smoothstep(.05,.34,bed52.a) * smoothstep(.3,.9,uWet));
        float waterMm = mix(fallbackMm, 4. * surface52.b, valid52);
        float wetM = smoothstep(.03,.50,waterMm);
        float pool = roadPool(waterMm,.5+.51*bed52.a-.4*micro47.b);
        // Polishing is broader than an individual tyre print. Follow the actual
        // groove through corners and retain the original patches and paint.
        float fragments52 = surface52.g * valid52;
        wear52 = valid52*surface52.r;
        ${base ? binder67(base,'diffuseColor.rgb',m.userData.grid98) : `
        float grey52 = dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
        float chroma52 = max(max(diffuseColor.r,diffuseColor.g),diffuseColor.b) - min(min(diffuseColor.r,diffuseColor.g),diffuseColor.b);
        float binder52 = up*(1.-smoothstep(.02,.085,chroma52))*smoothstep(.008,.04,grey52)*(1.-smoothstep(.26,.46,grey52));
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.975,.994,1.02)*(.034+.55*grey52),binder52*.68);
        `}
        vec3 film81=roadPass81(uGrain47,st52,lateral52,stop52,valid52,wetM);
        float deposit77=film81.x;
        pool=filledBed90(pool,waterMm,bed52.a,film81.z);
        pool=brokenFilm(pool,waterMm,lateral52,deposit77,micro47.b);
        diffuseColor.rgb = rubber77(diffuseColor.rgb,deposit77,micro47.b,length(vViewPosition),wetM,film81.z,film81.y);
        diffuseColor.rgb *= (1.+.18*age52)*(1.-wear52*.09);
        wear52 = clamp(wear52*.62+.24*max(0.,deposit77)+film81.y*(.82-.36*film81.z),0.,1.);
        ${base ? `
        // micro47 was swizzled to slope, albedo, negative roughness above.
        vec2 span90=fwidth(vGrain47)/${scale.toFixed(5)};
        float width90=max(span90.x,span90.y);
        bed90=mineralBed90(micro47.b,-micro47.a,film81.z,width90,wear52,
          up*(1.-wetM)*(1.-max(fragments52,surface52.a*valid52)));
        diffuseColor.rgb=mineralDiffuse90(diffuseColor.rgb,bed90);
        filteredGrit=1.-smoothstep(.035,.18,width90);` : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.17,.125,.076),surface52.a*valid52*.42);
        diffuseColor.rgb *= 1.-fragments52*close47*(.18+.42*smoothstep(.22,.485,micro47.b));
        ` : kerb ? `
        float phase52 = vRoad52.x*1.25, pix52 = fwidth(phase52);
        float joint52 = (1.-smoothstep(.006,.036+pix52,abs(fract(phase52+.5)-.5)))*(1.-smoothstep(.045,.22,pix52))*vRoad52.z;
        float ramp52 = fract(phase52);
        float rib52 = smoothstep(.01,.20,ramp52)*(1.-smoothstep(.35,.99,ramp52))*(1.-smoothstep(.035,.21,pix52))*vRoad52.z;
        float scuff52 = smoothstep(.03,.36,bed52.a+.32*micro47.a)*close47;
        wear52 = smoothstep(.19,.42,.55*micro47.a+.45*micro47.b+.32*age52)*close47;
        diffuseColor.rgb *= 1.-.26*scuff52;
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.145,.139,.135),wear52*.74)*(1.-.41*joint52);
        ` : turf ? `
        float cut52 = dot(vGrain47,vec2(.123,.164))+.065*age52;
        float mow52 = (1.-smoothstep(.14,.55,fwidth(cut52)))*sin(cut52*6.283185);
        diffuseColor.rgb *= 1.+.065*mow52;
        float straw52 = smoothstep(.03,.46,age52+.24*micro47.a)*${dry.toFixed(3)};
        diffuseColor.rgb *= mix(vec3(1.+.24*age52),vec3(1.48,1.,.72),straw52);
        ` : gravel ? `
        float cavity52 = max(0.,-micro47.b*.7-bed52.b*.3);
        diffuseColor.rgb *= (1.+.37*age52+.29*bed52.b*close47)*(1.-.32*cavity52*close47);
        ` : 'diffuseColor.rgb *= 1.+.16*age52;'}
        ${silver ? `
        float turf49 = dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
        float mow49 = sin(dot(vGrain47,vec2(1.05,.184))+.3*sin(vGrain47.y*.15));
        vec3 lawn49 = mix(vec3(.046,.089,.024),vec3(.104,.154,.047),clamp(turf49*3.4+.12*mow49,0.,1.));
        diffuseColor.rgb = mix(diffuseColor.rgb,lawn49*(.68+clamp(turf49*2.,0.,.66)),.68);
        ` : turf ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.082,.128,.038), .38 * close47);' : ''}
        diffuseColor.rgb *= 1.0 + close47 * (.38+.62*filteredGrit) * ${packed ? (gravel ? '(1.23*micro47.b)' : '(.86*micro47.b)') : `(micro47.b * ${gravel ? '.84' : '.38'} + micro47.a * ${turf ? '.38' : '.15'})`};
        ${track ? 'diffuseColor.rgb *= mix(1.,.55,wetM) * mix(1.,.84,pool);' : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        ${track ? `roughnessFactor = mix(clamp(roughnessFactor,.62,.94),${dryRoughness.toFixed(2)},.55);` : ''}
        roughnessFactor = clamp(roughnessFactor - ${packed ? 'micro47.a * .27' : 'micro47.b * .14'} * close47 + age52*.09 + wear52*${track ? "-.25" : ".17"}, .08, 1.);
        ${track ? `
        // Only packed maps store roughness. The procedural alpha channel
        // describes broad colour variation, not individual polished stones.
        float grit81 = ${packed ? '-micro47.a' : 'micro47.b*.59-.08*micro47.a'};
        roughnessFactor = roadDry(roughnessFactor,.5+grit81*close47,wear52,fragments52+surface52.a*valid52);` : ''}
        ${kerb ? 'roughnessFactor = mix(.51,.91,clamp(wear52+.28*scuff52,0.,1.));' : ''}
        ${track ? 'roughnessFactor = mix(roughnessFactor,roadWaterRoughness(waterMm,pool,length(vViewPosition)),wetM);' : ''}`)
      .replace('#include <opaque_fragment>',track ?
        'outgoingLight=dryRoad77(outgoingLight,wetM,up);\noutgoingLight=cloudFilm(outgoingLight,wetM*up,pool,roughnessFactor,dot(normal,geometryViewDir),micro47.b);\n#include <opaque_fragment>' : '#include <opaque_fragment>')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${kerb ? `
        vec3 dx52 = dFdx(-vViewPosition), dy52 = dFdy(-vViewPosition);
        vec3 rx52 = cross(dy52,normal), ry52 = cross(normal,dx52);
        float j52 = dot(dx52,rx52), shape52 = joint52 - 3.2*rib52;
        vec3 g52 = dFdx(shape52)*rx52 + dFdy(shape52)*ry52;
        normal = normalize(normal + g52 * (.005/max(abs(j52),1.e-8))*sign(j52));` : ''}
        ${base?`
        roughnessFactor=mineralGloss90(roughnessFactor,bed90,wear52);
        // Restore signed slope scale on dry scans only. Keep the existing
        // wet response and the cheaper procedural fallback unchanged.
        micro47.rg*=1.+(1.-wetM)*(1.02+.46*bed90.y+.21*bed90.z);`:''}
        vec2 slope90 = micro47.rg * filteredGrit * ${track ? '(1.-.82*wetM-.17*pool)*(1.-.37*wear52)*' : ''} ${gravel ? '1.1' : '.54'};
        ${track?`slope90+=mat2(.8,-.6,.6,.8)*shallowSlope90(bed52.rg,wetM,pool,waterMm);`:''}
        vec3 grit = mat3(viewMatrix) * vec3(slope90.x,0.,slope90.y);
        normal = normalize(normal + (grit-normal*dot(normal,grit))*close47);`)
  }
  m.customProgramCacheKey = () => key + '|mobile47-' + (silver?'gb':'') + kind + '-' + id + (packed?'|surface67':'') + (mineral?'|soil71':'') + (m.userData.grid98?'|grid98':'')
  m.needsUpdate = true
}
