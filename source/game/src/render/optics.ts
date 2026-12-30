import * as T from 'three'

/** Only colour textures are sRGB. KTX2 carries its own transfer function; no
 * re-encoding or CPU mip generation on compressed GPU data. */
export function linearMaps(material: T.MeshStandardMaterial) {
  const p = material as T.MeshPhysicalMaterial
  for (const map of [p.normalMap,p.roughnessMap,p.metalnessMap,p.aoMap,p.bumpMap,p.displacementMap,p.clearcoatMap,p.clearcoatNormalMap,p.clearcoatRoughnessMap,p.anisotropyMap,p.specularIntensityMap]) {
    if (!map || map.userData.cpuFreed || map.colorSpace === T.NoColorSpace || map === p.map || map === p.emissiveMap) continue
    map.colorSpace = T.NoColorSpace
    map.needsUpdate = true
  }
}

// Sampling is independent of the physics vote. A streamed kerb can have
// a generic name and an unlit material, long before groundRole resolves.
export function roadTextureRole(m:T.Material) {
  return /^(road|kerb|curb|asphalt|runoff|pitlane)$/i.test(m.userData.w11_class ?? '')
    || /(?:^|[_. -])(?:kerbs?|curbs?|rumble(?:strip)?|asphalt|tarmac)(?:[_. 0-9-]|$)/i.test(m.name)
}

export function roadSampler(map:T.Texture, samples:number) {
  // A streamed tile can reuse an already resident atlas. Marking it dirty
  // would upload zero-length mip buffers after Renderer.freeUploaded.
  if(map.userData.cpuFreed)return
  samples=Math.max(1,Math.min(16,samples))
  const compressed = (map as T.CompressedTexture).isCompressedTexture
  const filter = compressed && (map.mipmaps?.length ?? 0)<2 ? T.LinearFilter : T.LinearMipmapLinearFilter
  if (map.anisotropy === samples && map.minFilter === filter && (compressed || map.generateMipmaps)) return
  map.anisotropy = samples
  map.minFilter = filter
  if(!compressed) map.generateMipmaps=true
  map.needsUpdate = true
}

/** Three r187 substitutes scene.environmentIntensity for envMapIntensity
 * when using the scene PMREM. Scale only its specular term before any local
 * probes or planar reflection. Preserve diffuse skylight and weather fades. */
export function roadLight(m:T.MeshStandardMaterial, sky:number, night:boolean) {
  if (m.userData.roadLight || m.envMap || night || sky <= 0) return
  const gain = (1.21 / Math.max(.5, sky)).toFixed(3)
  const prev=m.onBeforeCompile, key=m.customProgramCacheKey()
  m.onBeforeCompile=(sh,r)=>{
    prev.call(m,sh,r)
    sh.fragmentShader=sh.fragmentShader.replace('#include <lights_fragment_maps>',`#include <lights_fragment_maps>
      #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
        radiance *= ${gain};
      #endif`)
  }
  m.customProgramCacheKey=()=>key+'|road-spec:'+gain
  m.userData.roadLight=true
}
