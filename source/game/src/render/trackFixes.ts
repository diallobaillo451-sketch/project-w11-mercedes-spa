/** Corrections visuelles des circuits publiés, appliquées au chargement des tuiles (aucun fichier de scène modifié, aucune texture en plus).
 *  - Albédo des bâtiments / structures « presque blancs » (Silverstone, Imola, Nürburgring…) : ramené à une valeur de béton/peinture
 *    extérieure réelle (≈ 0,38 linéaire au plus) puis salissure procédurale (weathering.ts) ; table mesurée sur les textures publiées
 *    (moyenne sRGB × facteur glTF), Spa (référence) et circuits de nuit exclus. Régénérer : tools/audit_scene_materials.py.
 *  - Métal accidentel : matériaux exportés sans metallicFactor (glTF ⇒ métal = 1) avec une rugosité faible = miroirs chromés qui
 *    renvoient le ciel blanc (bâtiments de Silverstone « presque blancs », route de Shanghai, arbres d'Albert Park / Bahreïn…).
 *    Sans carte de métal : béton / peinture / bardage peint → métal 0 ; métal nu (nom steel/alu/truss…) → métal 0,5 et rugosité ≥ 0,35 ; verre et eau intacts.
 *  - Marquages au sol (vibreurs, lignes, gomme) : décalage de profondeur → ils ne disparaissent plus au loin sous l'asphalte (z-fighting).
 *  - Grillages dont la texture a perdu sa transparence (fond noir opaque : « murs noirs » d'Interlagos) : découpe d'après la luminance.
 *  - Interlagos : le « mur » opaque de 4,5 m posé sur les murets (matériau M82 du modèle d'origine, ligne droite des stands, Junção,
 *    dernier secteur) devient un grillage de sécurité procédural (mailles losange, poteaux, lisse) ; le muret béton reste.
 *  - Interlagos : le matériau « béton de muret » M68 habille aussi un écran de 20 à 32 m de haut le long de la ligne droite des stands
 *    (« mur sombre », « lattes noires » vues du dernier secteur, captures du propriétaire). On garde le muret (≤ 2 m au-dessus du sol de
 *    la piste, hauteur calculée par sommet au chargement avec la surface physique) et on supprime le reste.
 *  - Ombres portées des bâtiments, murs et tribunes de bord de piste (préréglages Haute et Ultra), maillages compacts seulement. */
import * as THREE from 'three'
import type { Surface } from '../track/surface.ts'

/** facteur d'albédo par matériau (nom glTF exact) et par circuit */
export const BRIGHT_ALBEDO: Record<string, Record<string, number>> = {
  albertpark: { 'PAT_rolex.004_62': 0.93 },
  bahrain: { 'Material_41.001_53': 0.84, 'Material_41.001_89': 0.76 },
  hungaroring: { 'drs_floor_a_01.001_31': 0.55, 'drs_floor_a_01.001_57': 0.93 },
  imola: { 'WorldGridMaterial.001': 0.5, 'houses_add.001': 0.75, 'metals.003': 0.59, 'whiteconc.001': 0.5 },
  interlagos: { 'buildings.001': 0.79, 'buildings.004': 0.79, 'buildings.006': 0.57, 'buildings.011': 0.94, 'buildings.012': 0.86, 'buildings.016': 0.65, 'props.001': 0.77, 'props.003': 0.84 },
  monza: { 'houses103': 0.8 },
  nurburgring: { 'garage.001': 0.89, 'medical.001': 0.65, 'metal_white.001': 0.5 },
  redbull: { 'Acuredbullring1051Mtl.003_15': 0.89, 'Acuredbullring1051Mtl.003_47': 0.55 },
  silverstone: { 'HotelConcrete.001': 0.63, 'NewBridge.structure.001': 0.5, 'box1_multimap.001': 0.89, 'concrete-barrie-raw.001': 0.76, 'concrete-barrie-raw.003': 0.76, 'metals1.001': 0.6, 'metals1.003': 0.6, 'serraglio.001': 0.72, 'tile1.001': 0.5, 'tile1B.001': 0.5, 'walls2.001': 0.56 },
  barcelona: { 'houses101': 0.76 },
}
export function brightAlbedo(circuitId: string, name: string): number { return BRIGHT_ALBEDO[circuitId]?.[name] ?? 0 }

const KEEP_REFLECTIVE = /glass|window|water|mirror|chrome|lamp/i
const REAL_METAL = /steel|alu|chrome|iron|truss|scaffold/i
export function fixAccidentalMetal(mt: THREE.MeshStandardMaterial): boolean {
  if (mt.userData.metalFix || mt.metalnessMap || mt.metalness < 0.99) return false
  const cls = (mt.userData as { w11_class?: string }).w11_class ?? ''
  if (KEEP_REFLECTIVE.test(mt.name) || KEEP_REFLECTIVE.test(cls)) return false
  mt.userData.metalFix = true
  // « metals1 » (kit de décor partagé avec Spa) = bardage peint : diélectrique, comme à Spa
  if (REAL_METAL.test(mt.name)) { mt.metalness = 0.5; mt.roughness = Math.max(mt.roughness, 0.35) }
  else { mt.metalness = 0; mt.roughness = Math.max(mt.roughness, /metal/i.test(mt.name) ? 0.4 : 0.55) }
  return true
}

const DECAL_CLASS = new Set(['kerb', 'paint', 'line', 'groove'])
const DECAL_NAME = /^(kerb|curb|curbs|line|lines|groove\d*|groove_custom|doted_line|redline|white_line|imola_paint|lines_yellow)([._-]|$)/i
/** vibreurs, lignes, gomme : posés quelques cm au-dessus de l'asphalte → priorité de profondeur (pas de scintillement au loin) */
export function applyDecalOffset(mt: THREE.Material): boolean {
  const ud = mt.userData as { w11_class?: string; decal?: boolean }
  if (ud.decal || mt.polygonOffset) return false
  const groove = ud.w11_class === 'groove' || /^groove/i.test(mt.name)
  if (!(ud.w11_class && DECAL_CLASS.has(ud.w11_class)) && !DECAL_NAME.test(mt.name)) return false
  ud.decal = true
  mt.polygonOffset = true; mt.polygonOffsetFactor = -1; mt.polygonOffsetUnits = groove ? -2 : -4
  return true
}

/** grillages au fond noir (alpha perdu à la conversion) : couverture = smoothstep de la luminance (le fond sombre pondère la moyenne des mipmaps
 *  comme une vraie couverture), couleur dé-prémultipliée ; alpha-to-coverage avec MSAA, sinon test alpha. Clé : extras.w11_src. */
const LUMA_CUTOUT: Record<string, Set<string>> = { interlagos: new Set(['rmbla.004 M19']) }
export function applyLumaCutout(mt: THREE.MeshStandardMaterial, circuitId: string, msaa: boolean): boolean {
  const src = (mt.userData as { w11_src?: string }).w11_src
  if (!src || !LUMA_CUTOUT[circuitId]?.has(src) || mt.userData.luma || !mt.map) return false
  mt.userData.luma = true
  mt.transparent = false
  mt.alphaToCoverage = msaa; mt.alphaTest = msaa ? 0 : 0.4   // A2C : alpha brut = couverture (alphaTest > 0 la rendrait binaire)
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float cov = smoothstep(0.03, 0.15, dot(sampledDiffuseColor.rgb, vec3(0.3, 0.59, 0.11)));   // linéaire : fond ≈ 0,02, fils ≈ 0,2
        diffuseColor.rgb /= max(cov, 0.25); diffuseColor.a *= cov; }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|luma' + (msaa ? 'A' : 'T')
  mt.needsUpdate = true
  return true
}

/** Keep the authored UVs, uprights and rails. A binary cutoff makes the
 * fence jump between solid and absent as wire crossings shrink into a mip.
 * The coverage ramp is centred on the glTF cutoff. Discard empty samples
 * explicitly because the mirror and probe targets have no multisampling. */
export function wireCoverage(m:THREE.MeshStandardMaterial,msaa:boolean){
  if(!msaa || !m.map || m.transparent || m.alphaTest<=0 || m.alphaToCoverage ||
    m.userData.w11_class!=='fence' || m.userData.luma || m.userData.catchFence)return
  const prior=m.onBeforeCompile,key=m.customProgramCacheKey()
  m.alphaToCoverage=true
  m.onBeforeCompile=(sh,r)=>{
    prior.call(m,sh,r)
    sh.fragmentShader=sh.fragmentShader.replace('#include <alphatest_fragment>',`
      #ifdef USE_ALPHATEST
        float width89=clamp(.65*fwidth(diffuseColor.a),.14,.32);
        float coverage89=smoothstep(alphaTest-width89,alphaTest+width89,diffuseColor.a);
        if(coverage89<.12)discard;
        diffuseColor.a=coverage89;
      #endif`)
  }
  m.customProgramCacheKey=()=>key+'|wire89'
  m.needsUpdate=true
}

/** M82 : partie haute (v < -1 dans les UV du modèle) = panneau opaque de 4,5 m → grillage ; partie basse (v ∈ [-1,06 ; -1]) = muret */
const CATCH_FENCE: Record<string, Set<string>> = { interlagos: new Set(['rmbla.004 M82']) }
export function applyCatchFence(mt: THREE.MeshStandardMaterial, circuitId: string, msaa: boolean): boolean {
  const src = (mt.userData as { w11_src?: string }).w11_src
  if (!src || !CATCH_FENCE[circuitId]?.has(src) || mt.userData.catchFence || !mt.map) return false
  mt.userData.catchFence = true
  mt.transparent = false
  mt.alphaToCoverage = msaa; mt.alphaTest = msaa ? 0 : 0.5
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCfW; varying vec3 vCfN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      vCfW = (modelMatrix * vec4(transformed, 1.0)).xyz; vCfN = mat3(modelMatrix) * objectNormal;`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCfW; varying vec3 vCfN;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      if (vMapUv.y < -1.004) {
        vec2 nn = normalize(vCfN.xz + 1e-5); float hc = dot(vCfW.xz, vec2(-nn.y, nn.x));
        vec2 q = vec2(hc, vCfW.y) / 0.065;                                     // maille losange de 6,5 cm
        float a = fract((q.x + q.y) * 0.5), b = fract((q.x - q.y) * 0.5);
        float wa = min(a, 1.0 - a), wb = min(b, 1.0 - b), fw = fwidth(q.x + q.y) * 0.5 + 1e-4;
        float mesh = max(1.0 - smoothstep(0.03, 0.03 + fw, wa), 1.0 - smoothstep(0.03, 0.03 + fw, wb));
        mesh = mix(mesh, 0.16, smoothstep(0.25, 0.9, fw));                     // au loin : densité moyenne (pas de moiré)
        float pf = fwidth(hc) + 1e-4, post = 1.0 - smoothstep(0.035, 0.035 + pf, abs(fract(hc / 3.0) - 0.5) * 3.0);
        float rail = 1.0 - smoothstep(0.03, 0.03 + fwidth(vMapUv.y) * 4.5, abs(vMapUv.y + 1.995) * 4.5);
        float cov = max(mesh, max(post, rail));
        diffuseColor.rgb = mix(vec3(0.30, 0.31, 0.31), vec3(0.20), post);
        #ifndef W11_A2C
          cov = step(fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), cov);   // tramage sans MSAA
        #endif
        diffuseColor.a = cov;
      }`)
    if (msaa) sh.fragmentShader = '#define W11_A2C\n' + sh.fragmentShader
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|cf' + (msaa ? 'A' : 'T')
  mt.needsUpdate = true
  return true
}

const CLIP_TALL: Record<string, { src: Set<string>; maxH: number }> = { interlagos: { src: new Set(['rmbla.004 M68']), maxH: 2.0 } }
const _smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
export function clipTall(m: THREE.Mesh, circuitId: string, surf: Surface | null | undefined): boolean {
  const cfg = CLIP_TALL[circuitId], mt = m.material as THREE.MeshStandardMaterial
  if (!cfg || !surf || Array.isArray(m.material) || !cfg.src.has((mt.userData as { w11_src?: string }).w11_src ?? '')) return false
  const g = m.geometry, P = g.getAttribute('position'); if (!P || g.getAttribute('w11h')) return false
  const H = new Float32Array(P.count), v = new THREE.Vector3(); let hint = -1, tall = 0
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld)
    surf.sample(v.x, v.z, hint, _smp); hint = _smp.i
    H[i] = v.y - _smp.h; if (H[i] > cfg.maxH) tall++   // au-delà de la grille (|d| > 45 m) : hauteur du bord de grille, terrain quasi plat ici
  }
  g.setAttribute('w11h', new THREE.BufferAttribute(H, 1))
  m.castShadow = false
  if (!mt.userData.clipTall) {
    mt.userData.clipTall = true
    // M68 uses an alpha cut for chipped edges. It has no backing surface,
    // so the sky showed through the bottom of the solid pit wall.
    const concrete=!!mt.map && mt.alphaTest>0 && !mt.transparent
    if(concrete){
      mt.alphaTest=0
      mt.alphaToCoverage=false
      mt.metalness=0
      mt.roughness=.86
    }
    const prev = mt.onBeforeCompile, key = mt.customProgramCacheKey(), maxH = cfg.maxH.toFixed(2)
    mt.onBeforeCompile = (sh, r) => {
      prev.call(mt, sh, r)
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float w11h; varying float vW11h;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW11h = w11h;')
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vW11h;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n  if (vW11h > ${maxH}) discard;`)
      if(concrete)sh.fragmentShader=sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        float base98=smoothstep(.01,.47,vW11h);
        float crust98=smoothstep(.32,.92,diffuseColor.a);
        diffuseColor.rgb=mix(vec3(.108,.102,.087),diffuseColor.rgb,crust98);
        diffuseColor.rgb*=mix(vec3(.48,.44,.40),vec3(1.),base98);
        diffuseColor.a=1.;`)
    }
    mt.customProgramCacheKey = () => key + '|clipH' + maxH + (concrete?'|solid98':'')
    mt.needsUpdate = true
  }
  return tall > 0
}

const CASTER_CLASS = new Set(['building', 'houses', 'barrier', 'grandstand', 'stand', 'seats', 'props', 'concrete-fl', 'tyres', 'structure'])
const CASTER_NAME = /^(houses|buildings?|walls?\d*|box\d|box_|garage|pit|stand|gstand|grandstand|main-gstand|tribune|concrete-barrie|tyre|tyres|structures?|Hotel|NewBridge|bridge|metals?\d*|serraglio|marshal|tower)/i
/** les éléments verticaux de bord de piste projettent leur ombre ; les grands maillages fusionnés (> 120 m) restent exclus pour ne pas
 *  alourdir le rendu de la carte d'ombre (elle ne couvre que ~30 m autour de la voiture). */
export function wantsCastShadow(m: THREE.Mesh): boolean {
  const mt = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material
  const ud = mt.userData as { w11_class?: string; catchFence?: boolean; luma?: boolean }, cls = ud.w11_class
  if (ud.catchFence || ud.luma || (ud as { clipTall?: boolean }).clipTall) return false   // découpés dans le shader : l'ombre serait celle d'un mur plein
  if (!(cls ? CASTER_CLASS.has(cls) : CASTER_NAME.test(mt.name))) return false
  const g = m.geometry; if (!g.boundingSphere) g.computeBoundingSphere()
  return (g.boundingSphere?.radius ?? 1e9) < 120
}

/** Yas Marina : le plan d'eau de la baie (y −4,66, toute la scène) passe au-dessus du fond du tunnel de sortie des stands (−4,78) :
 *  « sol bleu » / trou dans le tunnel. On le découpe à moins de 10 m de la ligne centrale de la tranchée (que du sol autour). */
export function clipWaterInTunnel(mt: THREE.MeshStandardMaterial, tunnel: import('../track/tunnel.ts').Tunnel | null | undefined): boolean {
  const ud = mt.userData as { w11_class?: string; tunnelClip?: boolean }
  if (!tunnel || ud.tunnelClip || ud.w11_class !== 'water' || !mt.isMeshStandardMaterial) return false
  ud.tunnelClip = true
  const [a, b] = tunnel.water, pts: THREE.Vector2[] = []
  for (let k = a; k <= b; k++) pts.push(new THREE.Vector2(tunnel.x[k], tunnel.z[k]))
  const n = pts.length, f = (v: number) => v.toFixed(1)
  const bx0 = Math.min(...pts.map(q => q.x)) - 10, bx1 = Math.max(...pts.map(q => q.x)) + 10, bz0 = Math.min(...pts.map(q => q.y)) - 10, bz1 = Math.max(...pts.map(q => q.y)) + 10
  const prev = mt.onBeforeCompile, prevKey = mt.customProgramCacheKey
  mt.onBeforeCompile = (sh, r) => {
    prev.call(mt, sh, r)
    sh.uniforms.uW11Tun = { value: pts }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW11Tun;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW11Tun = (modelMatrix * vec4(transformed, 1.0)).xz;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vW11Tun;\nuniform vec2 uW11Tun[${n}];`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  if (vW11Tun.x > ${f(bx0)} && vW11Tun.x < ${f(bx1)} && vW11Tun.y > ${f(bz0)} && vW11Tun.y < ${f(bz1)}) { float dm = 1e9;   // boîte d'abord : le reste de la baie ne paie rien
    for (int k = 0; k < ${n - 1}; k++) { vec2 e = uW11Tun[k + 1] - uW11Tun[k], q = vW11Tun - uW11Tun[k]; float t = clamp(dot(q, e) / max(dot(e, e), 1e-4), 0.0, 1.0); dm = min(dm, length(q - e * t)); }
    if (dm < 10.0) discard; }`)
  }
  mt.customProgramCacheKey = () => (prevKey ? prevKey.call(mt) : '') + '|tunW'
  mt.needsUpdate = true
  return true
}

/** One 50 cm authoring cube is welded to the painted lines of t03.
 * Keep the rest of the line mesh and all its original texture coordinates. */
export function removeSurveyCube(mesh: THREE.Mesh) {
  const geo=mesh.geometry, pos=geo.getAttribute('position'), ix=geo.index
  const keep:number[]=[], count=ix?.count??pos.count
  const inside=(k:number)=>Math.abs(pos.getX(k)-470.714)<.253 &&
    Math.abs(pos.getY(k)+30.031)<.253 && Math.abs(pos.getZ(k)+472.061)<.253
  for(let i=0;i<count;i+=3){
    const a=ix?ix.getX(i):i,b=ix?ix.getX(i+1):i+1,c=ix?ix.getX(i+2):i+2
    if(!inside(a)||!inside(b)||!inside(c))keep.push(a,b,c)
  }
  if(keep.length<count)geo.setIndex(keep)
  return (count-keep.length)/3
}

/** Preserve native UV paint, replacing the Austrian kerb atlas's black
 * gutters with a concrete bed. Grass keeps its original high frequencies,
 * with compressed contrast to remove the overexposed chalky patches. */
export function restoreRoadside(m:THREE.MeshStandardMaterial,id:string) {
  if(m.userData.restored65)return
  const grass=(id==='monza'||id==='barcelona') && m.userData.w11_class==='grass'
  const kerb=id==='redbull' && m.userData.w11_class==='kerb'
  if(!grass&&!kerb)return
  m.userData.restored65=true
  m.userData.skipGroundBake=grass||kerb
  const previous=m.onBeforeCompile,key=m.customProgramCacheKey()
  if(kerb){m.polygonOffset=true;m.polygonOffsetFactor=-2;m.polygonOffsetUnits=-4}
  m.onBeforeCompile=(sh,r)=>{
    previous.call(m,sh,r)
    sh.fragmentShader=sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      {
        vec3 base65=diffuseColor.rgb;
        float lum65=dot(base65,vec3(.2126,.7152,.0722));
        ${grass?`
        float blade65=clamp(.65+lum65*3.4,.65,1.58);
        vec3 turf65=${id==='monza'?'vec3(.063,.104,.032)':'vec3(.092,.116,.039)'};
        diffuseColor.rgb=mix(base65,turf65*blade65,.68);
        `:`
        float gap65=1.-smoothstep(.005,.042,max(base65.r,max(base65.g,base65.b)));
        diffuseColor.rgb=mix(base65,vec3(.176,.167,.155),gap65);
        `}
      }`)
  }
  m.customProgramCacheKey=()=>key+'|restore65'+id+Number(kerb)
}
