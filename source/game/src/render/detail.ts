/** Détail PBR de près pour le gravier et l'herbe (textures CC0 ambientCG Gravel023 / Grass001, 1024², KTX2 sur mobile) :
 *  projection monde (x, z), deux échelles mélangées contre la répétition, multiplication normalisée de l'albédo d'origine
 *  (la couleur d'ensemble du circuit est conservée) + normale de détail ; fondu avec la distance (au-delà : rendu d'origine).
 *  Coût : 4 lectures de texture sur ces seuls matériaux. */
import * as THREE from 'three'
import { groundRole, GROUND_KEEP } from './groundRoles.ts'
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
export type DetailKind = 'gravel' | 'grass'
const KIND: [RegExp, DetailKind][] = [
  [/^(sand|sand_new|construction_dirt)(\.\d+)?$/, 'gravel'],
  [/^(GRASS|grass-side1|grass-side1B|grass-side2|grass-side4|grass-ext-shad|sbancamento_D)(\.\d+)?$/, 'grass'],
]
/** taille d'un motif (m), force albédo, force normale, couleur moyenne du motif (linéaire, mesurée), distance de fondu */
const P: Record<DetailKind, { size: number; alb: number; nrm: number; fade: number }> = {
  gravel: { size: 1.4, alb: 0.85, nrm: 1.25, fade: 55 },
  grass: { size: 1.8, alb: 0.6, nrm: 0.6, fade: 35 },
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
  const n = name; for (const [re, k] of KIND) if (re.test(n)) return k
  // phase 10 · rôle lu dans la physique (herbe / gravier aux noms génériques)
  if (cid && !GROUND_KEEP.has(cid)) { const r = groundRole(cid, n); if (r === 'grass' || r === 'gravel') return r }
  return null
}
/** branche le détail sur un matériau (chaîné avec les autres modifications de shader, ex. AO cuite) */
export function applyDetail(mt: THREE.MeshStandardMaterial, set: DetailSet, cid?: string, enh = false) {
  const k = detailKind(mt.name, cid); if (!k || mt.userData.detail) return false
  mt.userData.detail = k
  const d = set.tex[k], p = P[k], prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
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
      float dW; vec2 dUV1; vec2 dUV2;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        float dist = length(vDW - cameraPosition);
        dW = 1.0 - smoothstep(dP.w * 0.35, dP.w, dist);
        dUV1 = vDW.xz * dP.x; dUV2 = mat2(0.8, -0.6, 0.6, 0.8) * vDW.xz * dP.x * 0.37 + 0.17;
        if (dW > 0.0) {
          vec3 c = 0.6 * texture2D(dCol, dUV1).rgb + 0.4 * texture2D(dCol, dUV2).rgb;
          vec3 m = c / max(dMean, vec3(0.005));
          diffuseColor.rgb *= mix(vec3(1.0), clamp(m, 0.0, 2.5), dW * dP.y);
        }
      }` + (k === 'gravel' && enh ? `
      {
        // phase 10 · gravier : relief (cavités entre cailloux assombries d'après la luminance du motif, de près) et poussière
        // (voile clair et désaturé en taches de grande échelle, plus marqué en bord de bac où les voitures soulèvent la terre)
        float gl = dot(texture2D(dCol, dUV1).rgb, vec3(0.299, 0.587, 0.114)) / max(dot(dMean, vec3(0.299, 0.587, 0.114)), 0.01);
        diffuseColor.rgb *= mix(1.0, clamp(0.55 + 0.45 * gl, 0.55, 1.15), dW * 0.8);
        float dn = sin(vDW.x * 0.19 + 0.7) * sin(vDW.z * 0.23 - 1.3) + 0.6 * sin((vDW.x - vDW.z) * 0.071 + 2.0);
        float dust = clamp(0.12 + 0.16 * dn, 0.0, 0.32);
        float lu = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lu) * vec3(1.18, 1.1, 0.96), dust);
        float big = sin(vDW.x * 0.017 + 0.3) * sin(vDW.z * 0.013 + 1.1);
        diffuseColor.rgb *= 1.0 + 0.06 * big;
      }` : '') + (k === 'grass' ? `
      {
        // phase 9 · herbe tondue en bandes (6 m, brins couchés dans un sens puis dans l'autre = clair / foncé), visible de loin,
        // + variation de teinte à grande échelle (zones plus sèches / plus vertes) : casse l'aplat uniforme
        float sc = dot(vDW.xz, vec2(0.6, 0.8)) / 12.0, fw = max(fwidth(sc), 1e-4);
        float band = clamp((abs(fract(sc) - 0.5) - 0.25) / fw + 0.5, 0.0, 1.0);
        float big = sin(vDW.x * 0.013 + 1.7) * sin(vDW.z * 0.011 - 0.6) + 0.5 * sin((vDW.x + vDW.z) * 0.031);
        diffuseColor.rgb *= mix(0.9, 1.07, band) * (1.0 + 0.07 * big);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.04, 0.82), clamp(-big * 0.5, 0.0, 0.35));
      }` : ''))
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (dW > 0.0) {
        vec2 slope1 = texture2D(dNrm, dUV1).rg * 2.0 - 1.0;
        vec2 slope2 = texture2D(dNrm, dUV2).rg * 2.0 - 1.0;
        vec2 slope = 0.6 * slope1 + 0.4 * (mat2(0.8, 0.6, -0.6, 0.8) * slope2);
        // repère tangent du sol projeté : u = +x monde, v = +z monde (normale OpenGL : vert = +v)
        vec3 pert = (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz;
        normal = normalize(normal + pert * dW * dP.z);
      }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|det' + k + (enh ? 'e' : '')
  mt.needsUpdate = true
  return true
}
