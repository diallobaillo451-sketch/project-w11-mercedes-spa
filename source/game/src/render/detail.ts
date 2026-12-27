/** Détail PBR de près pour le gravier et l'herbe (textures CC0 ambientCG Gravel023 / Grass001, 1024², KTX2 sur mobile) :
 *  projection monde (x, z), deux échelles mélangées contre la répétition, multiplication normalisée de l'albédo d'origine
 *  (la couleur d'ensemble du circuit est conservée) + normale de détail ; fondu avec la distance (au-delà : rendu d'origine).
 *  Coût : 4 lectures de texture sur ces seuls matériaux. */
import { landscape, patina } from './finish.ts'
import * as THREE from 'three'
import { groundRole, GROUND_KEEP } from './groundRoles.ts'
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
export type DetailKind = 'gravel' | 'grass'
const KIND: [RegExp, DetailKind][] = [
  [/^(sand|sand_new|construction_dirt|GravelMat|gravel_ext)(\.\d+)?$/, 'gravel'],
  [/^(GRASS|grass|GrassMat|grass-side1|grass-side1B|grass-side2|grass-side4|grass-ext-shad|sbancamento_D)(\.\d+)?$/, 'grass'],
]
/** taille d'un motif (m), force albédo, force normale, couleur moyenne du motif (linéaire, mesurée), distance de fondu */
const P: Record<DetailKind, { size: number; alb: number; nrm: number; fade: number }> = {
  gravel: { size: 1.08, alb: 1, nrm: 1.12, fade: 68 },
  grass: { size: 1.16, alb: 0.8, nrm: 0.69, fade: 52 },
}
export interface DetailSet { tex: Record<DetailKind, { col: THREE.Texture; nrm: THREE.Texture; mean: THREE.Vector3 }> }
async function load(url: string, ktx: KTX2Loader | null, srgb: boolean, an: number) {
  let t: THREE.Texture
  if (ktx) { try { t = await ktx.loadAsync(url + '.ktx2') } catch { t = await new THREE.TextureLoader().loadAsync(url + '.webp') } }
  else t = await new THREE.TextureLoader().loadAsync(url + '.webp')
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = an
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  if (!(t as THREE.CompressedTexture).isCompressedTexture) { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter }
  t.needsUpdate = true
  return t
}
export async function loadDetail(base: string, ktx: KTX2Loader | null, an: number): Promise<DetailSet> {
  const out = {} as DetailSet['tex']
  // couleurs moyennes linéaires des motifs (mesurées sur les fichiers, tools/make_detail.mjs)
  const MEAN: Record<DetailKind, [number, number, number]> = { gravel: [0.489, 0.471, 0.436], grass: [0.047, 0.084, 0.018] }
  for (const k of ['gravel', 'grass'] as DetailKind[]) {
    const [col, nrm] = await Promise.all([load(base + k + '_col', ktx, true, an), load(base + k + '_nrm', ktx, false, an)])
    out[k] = { col, nrm, mean: new THREE.Vector3(...MEAN[k]) }
  }
  return { tex: out }
}
export function detailKind(name: string, cid?: string): DetailKind | null {
  if(cid==='redbull' && name==='Acuredbullring1051Mtl.003_26')return 'gravel'
  const n = name; for (const [re, k] of KIND) if (re.test(n)) return k
  // phase 10 · rôle lu dans la physique (herbe / gravier aux noms génériques)
  if (cid && !GROUND_KEEP.has(cid)) { const r = groundRole(cid, n); if (r === 'grass' || r === 'gravel') return r }
  return null
}
// These two meshes have stretched UVs and a strong baked colour cast. Retain
// the source's coarse lightness but place scree and soil in metric space.
export function mineralLayer(cid:string|undefined,name:string,mobile:boolean) {
  const bank=cid==='spa' && name==='construction_dirt.001'
  if(!bank && !(cid==='redbull' && name==='Acuredbullring1051Mtl.003_26'))return ''
  return /* glsl */`{
    vec2 p71=${mobile?'vGrain47/.34':'vDW.xz'};
    float source71=dot(diffuseColor.rgb,vec3(.213,.715,.072));
    float bed71=${mobile?'bed52.b+.5':'dBlend'};
    float grit71=${mobile?'texture2D(uGrain47,p71*.22).a':'w11patch(p71*.6)'};
    float shift71=${mobile?'texture2D(uGrain47,p71*.013).r':'w11patch(p71*.063)'};
    ${bank?`
      float cover71=smoothstep(.35,.7,shift71*.65+.37*bed71+.52*(grit71-.5));
      vec3 soil71=mix(vec3(.139,.099,.062),vec3(.052,.085,.023),cover71);
      diffuseColor.rgb=soil71*(.65+.54*grit71+.22*bed71+.28*(clamp(source71,0.,.6)-.34));
    `:`
      vec3 flint71=mix(vec3(.129,.123,.114),vec3(.212,.183,.143),bed71);
      diffuseColor.rgb=flint71*(.67+.40*grit71+.24*shift71+.69*(clamp(source71,0.,.5)-.267));
    `}
  }`
}

/** branche le détail sur un matériau (chaîné avec les autres modifications de shader, ex. AO cuite) */
export function applyDetail(mt: THREE.MeshStandardMaterial, set: DetailSet, cid?: string, enh = false) {
  const k = detailKind(mt.name, cid); if (!mt.isMeshStandardMaterial || !k || mt.userData.detail || mt.userData.asph) return false
  const silver = k === 'grass' && cid === 'silverstone'
  const mineral = mineralLayer(cid,mt.userData.w11_src??mt.name,false)
  mt.userData.detail = k
  const d = set.tex[k], p = P[k], prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    sh.uniforms.dLand = { value: new THREE.Vector3(...landscape(cid)) }
    sh.uniforms.dCol = { value: d.col }; sh.uniforms.dNrm = { value: d.nrm }; sh.uniforms.dMean = { value: d.mean }
    sh.uniforms.dP = { value: new THREE.Vector4(1 / p.size, p.alb, k === 'gravel' && !enh ? 0.9 : p.nrm, k === 'gravel' && !enh ? 45 : p.fade) }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 dw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          dw = instanceMatrix * dw;
        #endif
        vDW = (modelMatrix * dw).xyz; }`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vDW; uniform sampler2D dCol; uniform sampler2D dNrm; uniform vec3 dMean; uniform vec4 dP;
      ${patina}
      uniform vec3 dLand; float dBlend, dRelief; float dW; vec2 dUV1; vec2 dUV2;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        float dist = length(vDW - cameraPosition);
        dW = 1.0 - smoothstep(dP.w * 0.35, dP.w, dist);
        dUV1 = vDW.xz * dP.x; dUV2 = mat2(0.8, -0.6, 0.6, 0.8) * vDW.xz * dP.x * 0.37 + 0.17;
        dRelief = 0.0;
        dBlend = w11patch(vDW.xz / dLand.x);
        ${mineral}
        float blend = mix(0.52, 0.87, dBlend);
        vec2 du1 = dFdx(dUV1), dv1 = dFdy(dUV1), du2 = dFdx(dUV2), dv2 = dFdy(dUV2);
        if (dW > 0.0) {
          vec3 c = mix(textureGrad(dCol,dUV2,du2,dv2).rgb,textureGrad(dCol,dUV1,du1,dv1).rgb,blend);
          vec3 m = c / max(dMean, vec3(0.005));
          dRelief = clamp(dot(m, vec3(0.2126,0.7152,0.0722)) - 1.0, -0.8, 0.75) * dW;
          // Suppress inherited blocky lawn patterns at short range.
          ${k === 'grass' ? `
          float turfL = dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
          float turfMask = smoothstep(.015,.06,turfL) * (1.0 - smoothstep(.24,.45,turfL));
          vec3 turf = vec3(.086,.134,.036) * clamp(.65 + turfL * 2.1, .7, 1.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, turf, turfMask * (.34 + .41 * dW));
          ` : ''}
          diffuseColor.rgb *= mix(vec3(1.0), clamp(m, 0.12, 2.23), dW * dP.y);
        }
      }` + (k === 'gravel' ? `
      {
        // phase 10 · gravier : relief (cavités entre cailloux assombries d'après la luminance du motif, de près) et poussière
        // (voile clair et désaturé en taches de grande échelle, plus marqué en bord de bac où les voitures soulèvent la terre)
        diffuseColor.rgb *= 1.0 + min(0.0, dRelief) * 0.56;
        float dn = w11patch(vDW.xz * 0.17) * 2.0 - 1.0;
        float dust = clamp(0.21 + 0.17 * dn - .12 * dRelief, 0.0, 0.46);
        float lu = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lu) * vec3(1.18, 1.1, 0.96), dust);
        float big = w11patch(vDW.xz * 0.025) * 2.0 - 1.0;
        diffuseColor.rgb *= 0.91 + 0.085 * big;
      }` : '') + (k === 'grass' ? `
      {
        // phase 9 · herbe tondue en bandes (6 m, brins couchés dans un sens puis dans l'autre = clair / foncé), visible de loin,
        // + variation de teinte à grande échelle (zones plus sèches / plus vertes) : casse l'aplat uniforme
        float sc = dot(vDW.xz, ${silver ? 'vec2(.985,.173)' : 'vec2(0.6,0.8)'}) / ${silver ? '12.0' : '9.0'} + .052 * dBlend, fw = max(fwidth(sc), 1e-4);
        float band = clamp((abs(fract(sc) - 0.5) - 0.25) / fw + 0.5, 0.0, 1.0);
        float clumps = w11patch(vDW.xz * 0.37);
        ${silver ? `
        float cut = smoothstep(.18,.84,dBlend*.62+clumps*.38);
        vec3 meadow = mix(vec3(.045,.087,.024),vec3(.112,.155,.05),cut);
        float light = clamp(dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))*6.0,.38,1.42);
        diffuseColor.rgb = mix(diffuseColor.rgb,meadow*(.39+.74*light),.70);
        ` : ''}
        float dry = smoothstep(0.38, 0.85, 0.72 * dBlend + 0.28 * clumps) * dLand.y;
        diffuseColor.rgb *= (1.0 + dLand.z * (band - 0.5) * 0.16)
          * (0.74 + 0.28 * dBlend + 0.14 * clumps);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.54, 1.03, 0.8), dry);
      }` : ''))
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(max(roughnessFactor, 0.76) - dRelief * ${k === 'grass' ? '0.08' : '0.19'}, 0.52, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec2 ndx1 = dFdx(dUV1), ndy1 = dFdy(dUV1), ndx2 = dFdx(dUV2), ndy2 = dFdy(dUV2);
      if (dW > 0.0) {
        vec2 slope1 = textureGrad(dNrm,dUV1,ndx1,ndy1).rg * 2.0 - 1.0;
        vec2 slope2 = textureGrad(dNrm,dUV2,ndx2,ndy2).rg * 2.0 - 1.0;
        vec2 slope = mix(mat2(0.8, 0.6, -0.6, 0.8) * slope2, slope1, mix(0.52, 0.87, dBlend));
        // repère tangent du sol projeté : u = +x monde, v = +z monde (normale OpenGL : vert = +v)
        vec3 pert = (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz;
        normal = normalize(normal + (pert - normal * dot(pert, normal)) * dW * dP.z);
      }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|det' + (silver?'gb':'') + k + (enh ? 'e' : '') + (mineral?'|soil71'+cid:'')
  mt.needsUpdate = true
  return true
}
