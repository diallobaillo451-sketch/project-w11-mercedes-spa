/** Display-space grade shared by the direct shader and the HDR OutputPass.
 * Both adapt to the live weather, with a static fallback for third-party shaders.
 * The 24³ LUT remains available via ?lut=legacy. */
import * as THREE from 'three'
import { LUTPass } from 'three/addons/postprocessing/LUTPass.js'

/** All substitutions start with stock r187 chunks. A changed anchor disables
 * only the corresponding patch instead of generating incomplete GLSL. */
export function patchChunk(source: string, anchor: string, patch: string, report: (error:string)=>void) {
  const offset = source.indexOf(anchor)
  if (offset < 0 || source.indexOf(anchor,offset+anchor.length) !== -1) {
    report('Shader Three r'+THREE.REVISION+' · substitution ignorée · '+anchor)
    return source
  }
  return source.slice(0,offset)+patch+source.slice(offset+anchor.length)
}

export interface Mood { sun: number; cloud: number; rain: number; night: number }
const N = 24
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
// The LUT runs after OutputPass, in display sRGB. Anchor black and white
// and vary the midtones without clipping the graphite paint or white ink.
type Grade = readonly [saturation: number, contrast: number, shadowR: number, shadowB: number, highR: number, highB: number]
const grades: Record<keyof Mood, Grade> = {
  sun: [1.035, .126, .007, -.006, .032, -.036],
  cloud: [.985, .006, -.002, .007, .005, .002],
  rain: [.945, -.015, -.007, .012, -.006, .015],
  night: [1.014, .062, -.007, .014, .021, -.012],
}
const moods = ['sun','cloud','rain','night'] as const
function blendedGrade(mood: Mood,out = new Float32Array(6)) {
  out.fill(0)
  const total = mood.sun + mood.cloud + mood.rain + mood.night || 1
  for (const key of moods) {
    for (let i = 0; i < out.length; i++) out[i] += grades[key][i] * mood[key] / total
  }
  return out
}
/** Asymmetric light adaptation in stops. Same response at 30, 60 and 120 Hz. */
export function adaptExposure(ev:number,target:number,dt:number,open:number,close:number) {
  return ev+(target-ev)*-Math.expm1(-Math.max(0,dt)/(target>ev?open:close))
}
// A cloud deck removes the key light. Meter the lower display range separately
// so the sky and rain lights keep their headroom. Regularise the square root
// to avoid a singular gain on dark dithering. Black and white stay anchored.
export function stormToe(l:number,rain:number){
  return l+.81*rain*(Math.sqrt(Math.max(0,l)+.0025)-.05-.95124922*l)*(1-l)*(1-l)
}
const daylightRain=(m:Mood)=>m.rain*(1-m.night)
function gradeRGB(r: number, g: number, b: number, grade: Float32Array, out: number[],rain:number) {
  const y = .2126*r + .7152*g + .0722*b
  const shoulder = sm(.38, .94, y), toe = 1 - sm(.03,.46,y)
  const shape = 4*y*(1-y)
  const chroma=grade[0]*(1-.15*sm(.68,.99,y))
  const contrast = (grade[1]+.065)*shape*(y-.5)+.013*toe*shape
  const warmR = shape*(toe*grade[2]+shoulder*grade[4])
  const warmB = shape*(toe*grade[3]+shoulder*grade[5])
  const l=stormToe(y+contrast+.036*shape*toe-.043*shape*shoulder,rain)
  const dr=(r-y)*chroma+warmR, db=(b-y)*chroma+warmB
  const dg=(g-y)*chroma-(.2126*warmR+.0722*warmB)/.7152
  const gamut=Math.min(1,(1-l)/Math.max(.0001,dr,dg,db),-l/Math.min(-.0001,dr,dg,db))
  out[0]=l+gamut*dr
  out[1]=l+gamut*dg
  out[2]=l+gamut*db
}
export class WeatherGrade {
  pass: LUTPass
  private tex: THREE.Data3DTexture
  private last: Mood = { sun: -1, cloud: -1, rain: -1, night: -1 }
  constructor(intensity = 1) {
    const d = new Uint8Array(N * N * N * 4).fill(255)
    this.tex = new THREE.Data3DTexture(d, N, N, N); this.tex.format = THREE.RGBAFormat; this.tex.type = THREE.UnsignedByteType
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.wrapS = this.tex.wrapT = this.tex.wrapR = THREE.ClampToEdgeWrapping; this.tex.unpackAlignment = 1
    this.pass = new LUTPass({ lut: this.tex, intensity })
  }
  disposeTexture() { this.tex.dispose() }
  static mood(env: { rainRate: number; cloud: number }, night: boolean): Mood {
    if (night) return { sun: 0, cloud: 0, rain: Math.min(1, env.rainRate / 4) * 0.5, night: 1 }
    const rain = Math.min(1, env.rainRate / 3), cloud = Math.max(0, Math.min(1, (env.cloud - 0.3) / 0.6)) * (1 - rain)
    return { sun: Math.max(0, 1 - cloud - rain), cloud, rain, night: 0 }
  }
  update(M: Mood) {
    const L = this.last
    if (Math.abs(M.sun - L.sun) + Math.abs(M.cloud - L.cloud) + Math.abs(M.rain - L.rain) + Math.abs(M.night - L.night) < 0.04) return
    this.last = { ...M }
    const grade = blendedGrade(M),rain=daylightRain(M)
    const d = this.tex.image.data as Uint8Array, o = [0, 0, 0]
    for (let bz = 0; bz < N; bz++) for (let gy = 0; gy < N; gy++) for (let rx = 0; rx < N; rx++) {
      gradeRGB(rx / (N - 1), gy / (N - 1), bz / (N - 1), grade, o,rain); const i = ((bz * N + gy) * N + rx) * 4
      d[i] = Math.round(Math.min(1, Math.max(0, o[0])) * 255); d[i + 1] = Math.round(Math.min(1, Math.max(0, o[1])) * 255); d[i + 2] = Math.round(Math.min(1, Math.max(0, o[2])) * 255) }
    this.tex.needsUpdate = true
  }
}

// Same display-domain curve for direct rendering and the final HDR resolve.
// Both paths consume the same six coefficients, without copying the frame.
function displayCurve(levels: string, tones: string, rain='0.') {
  return `{
    vec2 levels56 = ${levels};
    vec4 tones56 = ${tones};
    vec3 input56 = clamp(gl_FragColor.rgb,0.,1.);
    float y56 = dot(input56,vec3(.2126,.7152,.0722));
    float shape56 = 4.*y56*(1.-y56);
    float toe61=1.-smoothstep(.03,.46,y56);
    float shoulder61=smoothstep(.38,.94,y56);
    vec2 tint56 = shape56*(toe61*tones56.xy + shoulder61*tones56.zw);
    vec3 delta56 = vec3(tint56.x,-dot(tint56,vec2(.2126,.0722))/.7152,tint56.y);
    // Preserve coloured inks in the midtones and desaturate specular peaks.
    float sat60=levels56.x*(1.-.15*smoothstep(.68,.99,y56));
    // Reduce chroma along a single ray when a saturated livery would
    // exceed the display gamut. Keep the hue even in shoulder highlights.
    float l61=y56+shape56*((levels56.y+.065)*(y56-.5)+.049*toe61-.043*shoulder61);
    l61+=.81*${rain}*(sqrt(max(0.,l61)+.0025)-.05-.95124922*l61)*(1.-l61)*(1.-l61);
    vec3 diff61=(input56-y56)*sat60+delta56;
    float hi61=max(.0001,max(max(diff61.x,diff61.y),diff61.z));
    float lo61=min(-.0001,min(min(diff61.x,diff61.y),diff61.z));
    float chroma61=min(1.,min((1.-l61)/hi61,-l61/lo61));
    gl_FragColor.rgb = l61+diff61*chroma61;
  }`
}
export function directGrade(night: boolean) {
  const v = grades[night ? 'night' : 'sun'].map(value => value.toFixed(5))
  return `
    #ifdef TONE_MAPPING
      #ifdef W11_WEATHER58
        ${displayCurve('uLevels56','uTones56','uRainToe79')}
      #else
        ${displayCurve('vec2('+v.slice(0,2)+')','vec4('+v.slice(2)+')')}
      #endif
    #endif
  `
}

class DisplayGrade {
  protected rain={value:0}
  protected levels = new THREE.Vector2()
  protected tones = new THREE.Vector4()
  private values = new Float32Array(6)
  constructor(night:boolean) { this.update(WeatherGrade.mood({rainRate:0,cloud:0},night)) }
  update(mood: Mood) {
    this.rain.value=daylightRain(mood)
    const v = blendedGrade(mood,this.values)
    this.levels.fromArray(v)
    this.tones.fromArray(v,2)
  }
}
export class DirectWeatherGrade extends DisplayGrade {
  // Materials such as shared track furniture can survive a WebGLRenderer.
  // Keep one hook per material and rebind its inputs when the circuit changes.
  private static bindings = new WeakMap<THREE.Material, {levels:THREE.Vector2,tones:THREE.Vector4,rain:{value:number}}>()
  patch(m:THREE.Material) {
    if (!m.toneMapped || (m as THREE.RawShaderMaterial).isRawShaderMaterial) return
    const saved=DirectWeatherGrade.bindings.get(m)
    if(saved){
      if(saved.levels!==this.levels){
        saved.levels=this.levels; saved.tones=this.tones; saved.rain=this.rain
        m.needsUpdate=true
      }
      return
    }
    const binding={levels:this.levels,tones:this.tones,rain:this.rain}
    DirectWeatherGrade.bindings.set(m,binding)
    const prev=m.onBeforeCompile,key=m.customProgramCacheKey()
    m.onBeforeCompile=(sh,r)=>{
      prev.call(m,sh,r)
      if(!sh.fragmentShader.includes('#include <colorspace_fragment>'))return
      sh.uniforms.uLevels56={value:binding.levels}
      sh.uniforms.uTones56={value:binding.tones}
      sh.uniforms.uRainToe79=binding.rain
      // A clone may carry a copy of the donor's onBeforeCompile chain.
      if(sh.fragmentShader.includes('#define W11_WEATHER58'))return
      sh.fragmentShader='#define W11_WEATHER58\nuniform vec2 uLevels56; uniform vec4 uTones56; uniform float uRainToe79;\n'+sh.fragmentShader
    }
    m.customProgramCacheKey=()=>key+'|grade58'
    m.needsUpdate=true
  }
  bind(root:THREE.Object3D) {
    root.traverse(o=>{
      const mat=(o as THREE.Mesh).material
      if(Array.isArray(mat)) for(const m of mat)this.patch(m)
      else if(mat)this.patch(mat)
    })
  }
}
export class OutputGrade extends DisplayGrade {
  constructor(mat: THREE.RawShaderMaterial, night: boolean) {
    super(night)
    const anchor = 'gl_FragColor = sRGBTransferOETF( gl_FragColor );'
    if (mat.fragmentShader.split(anchor).length !== 2) throw new Error('OutputPass sRGB incompatible')
    mat.uniforms.uLevels56 = {value:this.levels}
    mat.uniforms.uTones56 = {value:this.tones}
    mat.uniforms.uRainToe79=this.rain
    mat.fragmentShader = mat.fragmentShader.replace('void main()', 'uniform vec2 uLevels56; uniform vec4 uTones56; uniform float uRainToe79;\nvoid main()')
      .replace(anchor,anchor + displayCurve('uLevels56','uTones56','uRainToe79'))
  }
}
