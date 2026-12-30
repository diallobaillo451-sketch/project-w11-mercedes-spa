/** Usure visible des pneus (joueur et IA) : un seul programme de shader greffé sur le matériau « Tyre » du modèle.
 *  Coordonnées cylindriques en espace objet (axe X, rayon 1 : le maillage est quantifié normalisé) → atlas procédural
 *  cuit dans Blender (source/blender/scripts/x1_tyre_wear_atlas.py → public/fx/tyre_wear.webp, RGBA = grainage, cloques,
 *  gomme ramassée, abrasion). La bande de roulement passe du satiné neuf (agent de démoulage) au gris mat râpé, les
 *  épaules s'usent selon les 3 zones de température, grainage en vagues transversales, cloques en cratères, billes de gomme
 *  (« pick-up ») en relief, plat de blocage poli à l'angle exact du blocage, poussière de frein / terre sur le flanc.
 *  Le flanc s'écrase sous la charge (empreinte aplatie + bombé latéral) : ≈ 3 cm à pleine charge aérodynamique.
 *  Atlas secondaire partagé pour les normales de grainage, les cratères et les dépôts de gomme. */
import * as THREE from 'three'
import { angularSamples, wheelExposure } from './wheelExposure.ts'
import { beadWet } from './livery.ts'
import { linearMaps, roadSampler } from './optics.ts'

export function treadPattern(compound:string) {
  return compound==='W' ? 2 : compound==='I' ? 1 : 0
}

export interface TyreWearUniforms {
  uTemperature: { value:number }; uPhase: { value:number }
  uRelief87: { value:THREE.Texture | null }
  uWear: { value: number }; uGrain: { value: number }; uBlister: { value: number }; uPickup: { value: number }
  uFlat: { value: number }; uFlatDir: { value: THREE.Vector2 }; uDirt: { value: number }
  /** usure relative intérieur / milieu / extérieur (−1 côté intérieur … +1 côté extérieur) */
  uZone: { value: number }; uSide: { value: number }
  uSquash: { value: number }; uDown: { value: THREE.Vector3 }; uHalfW: { value: number }
  /** rayon extérieur du pneu dans l'espace objet du maillage (1 pour le W11 quantifié, ≈ 0,30 pour les autres modèles) */
  uRad: { value: number }; uSeatDepth: { value: number }; uPattern: { value: number }
  uWearTex: { value: THREE.Texture | null }; uDetail: { value: number }
  /** pneus v2 : vitesse périphérique (m/s, flou de rotation du lettrage) et couleur linéaire du composé (peinture du flanc) */
  uSpin: { value: number }; uPaintC: { value: THREE.Color }
}
let atlas: THREE.Texture | null = null, relief: THREE.Texture | null = null
let tyreAF=16

function dataAtlas(path:string) {
  const t = new THREE.TextureLoader().load(path)
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.colorSpace = THREE.NoColorSpace
  t.flipY=false
  roadSampler(t,tyreAF)
  return t
}
export function setTyreFiltering(limit:number){
  tyreAF=Math.max(1,Math.min(16,limit))
  for(const t of [atlas,relief])if(t)roadSampler(t,tyreAF)
}
export function wearAtlas() {
  return atlas ??= dataAtlas('./fx/tyre_wear.webp')
}
export function tyreSamplers(material:THREE.MeshStandardMaterial) {
  linearMaps(material)
  for(const t of [material.map,material.normalMap,material.roughnessMap,material.aoMap]){
    if(!t)continue
    // Keep the established WebKit workaround for legacy colour WebP,
    // never limit compressed KTX2 or the linear rubber maps to livery AF.
    const webkit = typeof navigator!=='undefined' && /AppleWebKit/.test(navigator.userAgent) &&
      !/Chrome|Chromium|Firefox|Edg\//.test(navigator.userAgent)
    if(t===material.map && webkit && !(t as THREE.CompressedTexture).isCompressedTexture)continue
    roadSampler(t,tyreAF)
  }
}
export function newWearUniforms(halfW: number, detail = 1, wheel=0): TyreWearUniforms {
  return { uTemperature:{value:.5}, uPhase:{value:(wheel*.381966)%1},
    uRelief87:{value:typeof document==='undefined' || !detail ? null : relief ??= dataAtlas('./fx/tyre-relief87.png')},
    uWear: { value: 0 }, uGrain: { value: 0 }, uBlister: { value: 0 }, uPickup: { value: 0 }, uFlat: { value: 0 }, uFlatDir: { value: new THREE.Vector2(0, -1) },
    uDirt: { value: 0 }, uZone: { value: 0 }, uSide: { value: 1 }, uSquash: { value: 0 }, uDown: { value: new THREE.Vector3(0, -1, 0) }, uHalfW: { value: halfW }, uRad: { value: 1 }, uSeatDepth: { value: -1 }, uPattern: { value: 0 },
    uWearTex: { value: typeof document === 'undefined' ? null : wearAtlas() }, uDetail: { value: detail },
    uSpin: { value: 0 }, uPaintC: { value: new THREE.Color(0.6, 0.02, 0.01) } }
}
const VERT_PARS = /* glsl */`
uniform float uSquash, uHalfW, uRad, uSeatDepth; uniform vec3 uDown;
varying float vGround59; varying vec3 vTyP; varying vec3 vTyN; varying vec3 vTyR; varying vec3 vAxle71;`
const VERT = /* glsl */`
{ vTyP = transformed / uRad; vTyN = objectNormal;
  // pneus v2 : direction radiale en espace vue (profil du flanc) ; « vers le sol » calculé ici depuis la matrice du maillage
  // (rotation × échelle uniforme → la transposée suffit) : marche aussi pour les voitures IA, sans calcul CPU par roue
  vTyR = normalMatrix * vec3(0.0, vTyP.yz);
  vAxle71 = normalize(normalMatrix[0]);
  vec3 dO = transpose(mat3(modelMatrix)) * vec3(0.0, -1.0, 0.0);
  vec2 dn = normalize(dO.yz + vec2(1e-5)); float dd = dot(vTyP.yz, dn), lim = 1.0 - uSquash;
  float nearC = smoothstep(lim - 0.45, lim, dd) * step(0.5, length(vTyP.yz));
  // The player suspension already lowers its axle. The AI pivots have fixed height.
  float seat = uSeatDepth>=0. && uSquash>0. ? (uSeatDepth+uSquash)*nearC : 0.;
  transformed.yz += dn * (seat - max(0.,dd-lim)) * uRad;
  vGround59 = smoothstep(.62,lim,dd) * smoothstep(0.,.012,uSquash);
  transformed.x *= 1.0 + 0.55 * uSquash * nearC; }`
const FRAG_PARS = /* glsl */`
uniform float uTyreWater, uPattern; uniform float uWear, uGrain, uBlister, uPickup, uFlat, uDirt, uZone, uSide, uHalfW, uRad, uDetail, uSpin; uniform vec2 uFlatDir; uniform sampler2D uWearTex; uniform vec3 uPaintC;
uniform float uExposure74;
uniform float uTemperature,uPhase;
uniform sampler2D uRelief87;
vec2 tear87;
float wear87,grit87,coat87;
varying float vGround59; varying vec3 vTyP; varying vec3 vTyN; varying vec3 vTyR;
varying vec3 vAxle71;
float crown71; float polish71;
float water76; float bead76;
float tyRubber60; float tyGroove; float tyTread; vec4 tyS; float tyH; float tyPaint;
vec3 tyBump(vec3 sp, vec3 sn, float h, float fd) {
  vec3 sx = dFdx(sp), sy = dFdy(sp), r1 = cross(sy, sn), r2 = cross(sn, sx);
  float det = dot(sx, r1) * fd; vec2 dh = vec2(dFdx(h), dFdy(h));
  return normalize(max(abs(det),1e-12) * sn - sign(det) * (dh.x * r1 + dh.y * r2)); }`
const FRAG_COLOR = /* glsl */`
{ float r = length(vTyP.yz); vec2 rn = vTyP.yz / max(r, 1e-4);
  // bande de roulement : normale radiale et rayon extérieur ; flanc : normale le long de l'axe
  tyTread = smoothstep(0.55, 0.85, abs(dot(normalize(vTyN), vec3(0.0, rn)))) * smoothstep(0.86, 0.95, r);
  float ang = atan(vTyP.z, vTyP.y), u = ang * 1.27324 /* 8 répétitions / tour */, xw = clamp(vTyP.x * uRad / uHalfW, -1.0, 1.0);
  // Differentiate the circle, not atan: the branch cut must not select a blurry mip.
  vec2 tangent59=vec2(-rn.y,rn.x)/max(.1,r);
  vec2 du59=1.27324*vec2(dot(tangent59,dFdx(vTyP.yz)),dot(tangent59,dFdy(vTyP.yz)));
  vec2 dx87=vec2(du59.x*.125,.5*dFdx(xw)),dy87=vec2(du59.y*.125,.5*dFdy(xw));
  vec2 uv87=vec2(u*.125+uPhase,xw*.5+.5);
  tyS = textureGrad(uWearTex,uv87*vec2(3.,1.),dx87*vec2(3.,1.),dy87*vec2(3.,1.));
  // A single, continuous revolution for local damage. Suppress sub-pixel
  // detail during the shutter interval without rotating the contact patch.
  float close87=uDetail*(1.-smoothstep(4.,15.,length(vViewPosition)))*
    (1.-.86*smoothstep(.04,.66,uSpin*uExposure74/.33));
  vec4 relief87=vec4(128./255.,128./255.,0.,64./255.);
  if(close87*tyTread>.001 && uGrain+uBlister+uPickup>.0001)
    relief87=textureGrad(uRelief87,uv87,dx87,dy87);
  tyGroove=0.;
  if (uPattern>.5) {
    // Moulded rain channels are a property of the compound, not the weather.
    float full=step(1.5,uPattern), across=abs(xw);
    float pitch=mix(5.,4.,full);
    float cycle=u*pitch+across*(1.9+.9*across);
    float footprint=length(du59)*pitch+fwidth(xw)*(1.9+1.8*across);
    float rib=abs(fract(cycle+.5)-.5);
    float grooves=1.-smoothstep(.04,.085+.025*full,rib);
    float longitudinal=min(abs(across-.27),abs(across-.6)+.08*(1.-full));
    float drains=1.-smoothstep(.016,.036+.014*full,longitudinal);
    tyGroove=tyTread*max(drains*(1.-smoothstep(.02,.09,fwidth(xw))),
      grooves*(1.-smoothstep(.18,.55,footprint)))*(.85-.25*min(1.,uWear));
  }
  // usure par épaule : l'épaule chaude (zones de température) s'use davantage
  float shoulder = clamp(1.0 + uZone * xw * uSide * 0.9, 0.2, 1.8);
  wear87=clamp(uWear*shoulder,0.,1.);
  float abr=smoothstep(.015,.96,wear87);
  // The R channel of the old atlas contains a periodic wave. Never use
  // that wave as an albedo or bump on the tread: it aliases in motion.
  float grain=uGrain*(.55+.45*smoothstep(.51,.81,tyS.a));
  tear87=(relief87.rg-128./255.)*2.35*close87*tyTread*grain;
  float cavity87=relief87.b;
  float pel87=max(0.,(255.*relief87.a-64.)/191.);
  float blis=close87*cavity87*smoothstep(.03,1.,uBlister*1.65+cavity87*.42)*min(1.,uBlister*6.);
  float pick=close87*pel87*smoothstep(.08,.88,uPickup+pel87*.42)*min(1.,uPickup*5.);
  grit87=clamp(grain*.46+blis+pick,0.,1.);
  // plat : zone polie centrée sur l'angle du blocage (≈ 12 cm d'arc pour un plat franc)
  float fa = dot(rn, uFlatDir), flatK = uFlat * smoothstep(1.0 - 0.012 - 0.06 * uFlat, 1.0, fa);
  vec3 c = diffuseColor.rgb;
  // Keep the rubber dark across atlases. Scuffing exposes a lighter mottled track.
  float rubber = .03 + .10*(clamp(dot(c,vec3(.2126,.7152,.0722)),.009,.045)-.027);
  float shear = smoothstep(.01,.38,tyS.g);
  float edge = smoothstep(.48, .96, abs(xw));
  // The loaded centre polishes first. Shoulder scuffing and the mould seam
  // vary across the width, independent of wheel spin. Filter at distance.
  float close71 = 1.-smoothstep(.035,.19,fwidth(xw));
  float seam71 = 1.-smoothstep(.004,.023+fwidth(xw),abs(xw+.12*uSide));
  float stria71 = (tyS.a-.69)*.68;
  crown71 = xw*(.065+.30*edge)*tyTread;
  polish71 = clamp(.76-.64*edge+close71*(stria71-.23*seam71),0.,1.)*(1.-abr);
  vec3 worn=vec3(.061,.061,.060)*(.91+shear*.18+(tyS.a-.69)*.87);
  vec3 tread=mix(vec3(rubber)*vec3(.96,.985,1.),worn,abr);
  tread*=1.+close71*(.24*stria71-.13*seam71)*(1.-abr);
  tread*=1.-.075*smoothstep(.42,.88,uTemperature);
  tread+=vec3(.018,.017,.016)*grain*tyS.a+.052*length(tear87);
  tread=mix(tread,vec3(.009,.008,.008),blis);
  tread=mix(tread,vec3(.018,.017,.016),pick);
  tread = mix(tread, vec3(0.16, 0.155, 0.15), flatK * 0.85);        // plat poli
  tread = mix(tread, vec3(0.2, 0.15, 0.09), uDirt * 0.6 * (0.5 + 0.5 * tyS.a));
  // toile apparente au-delà de 95 % (fils clairs sur l'épaule usée)
  tread = mix(tread, vec3(0.23, 0.21, 0.19), smoothstep(.96,1.,wear87)*edge*smoothstep(.79,.88,tyS.a));
  // flanc : poussière de gomme / frein croissante vers la bande, un peu de terre après une sortie
  float side = 1.0 - tyTread, lip = smoothstep(0.7, 0.98, r);
  vec3 sideC = mix(c, c * 0.7 + vec3(0.035, 0.033, 0.03), clamp(uWear * 1.2, 0.0, 0.7) * lip);
  sideC = mix(sideC, vec3(0.19, 0.15, 0.1), uDirt * 0.35 * lip);
  diffuseColor.rgb = mix(sideC, tread, tyTread);
  float rim87=4.*blis*(1.-blis);
  tyH = (.18*rim87 - blis*1.08 + pick*1.24 +
         abr*(tyS.a*.27+shear*.12)) * tyTread * close87; }`
// pneus v2 (après la recoloration du composé) : peinture du flanc mate et éraflée (plus de rouge « néon »), creux de jante assombri,
// gomme moulée légèrement nuancée, stries circonférentielles de frottement sur la bande, lettrage brouillé par la rotation
const FRAG_SIDE = /* glsl */`
{ float r = length(vTyP.yz), side = (1.0 - tyTread) * step(0.5, r), ang = atan(vTyP.z, vTyP.y);
  float fade = 1.0 - smoothstep(6.0, 30.0, length(vViewPosition));
  vec3 c = diffuseColor.rgb; float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  tyPaint = clamp(max((mx - mn - 0.04) / 0.18, (mx - 0.13) / 0.2), 0.0, 1.0) * side;
  // At a long shutter the lettering converges to a soft annulus. A
  // coarse atlas mip bleeds adjacent graphics into the compound stripe.
  float bk=smoothstep(11.1111,17.,uSpin)*smoothstep(.42,1.14,uSpin*uExposure74/.33)
          *side*smoothstep(.57,.70,r);
#ifdef USE_MAP
  float band87=abs(r-.794);
  float pen87=min(.08,fwidth(r));
  float stripe87=.62*(1.-smoothstep(.027,.062+pen87,band87))+
                 .20*(1.-smoothstep(.06,.099+pen87,band87));
  c=mix(c,mix(vec3(.021),uPaintC*.59,stripe87),bk);
  tyPaint=mix(tyPaint,stripe87*side,bk);
#endif
  // peinture : moins saturée, mate, éraflée par la gomme et le frottement (atlas d'usure lu en coordonnées polaires du flanc)
  vec2 grad59=vec2(-vTyP.z,vTyP.y)*(.954930/max(.01,r*r));
  vec4 sS=textureGrad(uWearTex,vec2(ang*.954930,clamp((r-.52)*2.1,0.,1.)),
    vec2(dot(grad59,dFdx(vTyP.yz)),2.1*dFdx(r)),vec2(dot(grad59,dFdy(vTyP.yz)),2.1*dFdy(r)));
  float scuff = smoothstep(.55,.88,sS.a)*(.02+.46*uWear)+uDirt*.38;
  coat87=clamp((uDirt*.74+uPickup*.13+uWear*.09)*smoothstep(.59,.94,r)*(.56+.93*sS.r),0.,.78);
  vec3 paint = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.94) * 0.62;
  paint = mix(paint, vec3(0.045, 0.043, 0.04), clamp(scuff, 0.0, 0.75));
  // Neutral sidewall even on pale opponent atlases. Keep printed lettering.
  vec3 wall = min(c, vec3(.036)) * .82 + vec3(.003);
  c = mix(c, wall, side * (1.0 - tyPaint));
  c = mix(c, paint, tyPaint);
  c = mix(c,vec3(.126,.096,.065),side*coat87);
  // gomme moulée : nuance basse fréquence + creux près de la jante (occlusion du talon)
  c *= mix(1.0, 0.92 + 0.16 * sS.g, side * (1.0 - tyPaint) * fade);
  c *= 1.0 - 0.14 * side * (1.0 - tyPaint);   // gomme du flanc un peu plus noire que la bande (pas de poussière de roulage)
  c *= mix(1.0, mix(0.55, 1.0, smoothstep(0.6, 0.75, r)), side);
  // bande : stries circonférentielles de frottement (plus marquées avec l'usure)
  float xw = clamp(vTyP.x * uRad / uHalfW, -1.0, 1.0), ln = fract(sin(floor(xw * 64.0) * 91.7) * 43758.5);
  float resolved = 1.0 - smoothstep(.35, 1.0, fwidth(xw) * 64.0);
  c *= mix(1.0, 0.88 + 0.24 * ln, tyTread * wear87 * fade * resolved);
  // Raised paint, mould lips, a recessed bead and subtle fresh rubber scuffs.
  float dr=fwidth(r);
  float rings=min(abs(r-.616),min(abs(r-.655),abs(r-.895)));
  float lip=(1.-smoothstep(.001,.008+dr*.42,rings))*side*fade*(1.-smoothstep(.009,.028,dr));
  float mould=(sS.g-.5)*side*(1.-tyPaint);
  tyH+=fade*(lip*.24+tyPaint*.16*(1.-scuff)+mould*.09+tyTread*(tyS.a-.69)*.08) - tyGroove*.7;
  // Rubber tear and mould texture use the existing filtered wear samples.
  float crisp60=(1.-smoothstep(.004,.016,dr))*fade*(1.-tyPaint);
  tyRubber60=crisp60*mix((sS.g-.5)*.8,(tyS.a-.69)-.23*tyS.g,tyTread);
  tyH+=mix(.035,.22,wear87)*tyRubber60;
  c*=1.+.21*lip+fade*mould*.19+mix(.04,.22,wear87)*tyRubber60;
  c*=1.-tyGroove*.76;
  // Shear the film along the direction of rotation. The raised centre
  // sheds water first, the shoulders and drainage grooves stay wet.
  float shoulder76=smoothstep(.46,.93,abs(vTyP.x*uRad/uHalfW));
  float local76=clamp(.12+.66*tyS.b+.23*tyS.r+.33*shoulder76,0.,1.);
  float spin76=smoothstep(8.,52.,uSpin);
  water76=uTyreWater*mix(.52+.33*local76,.73+.22*shoulder76,spin76);
  bead76=smoothstep(.64,.83,tyS.r+.13*tyS.b)*fade*(1.-spin76)*uTyreWater;
  tyH+=bead76*.115-tyGroove*.16;
  c*=1.-water76*(.115+.225*tyTread)*(1.-tyPaint);
  c+=vec3(.011,.013,.014)*bead76;
  diffuseColor.rgb = c; }`
const FRAG_ROUGH = /* glsl */`
float satin87=.538-.054*polish71-.028*(uTemperature-.5);
float tread87=mix(satin87,.854,smoothstep(0.,1.,wear87));
tread87=clamp(tread87+.125*grit87+.08*uDirt+(.018+.064*wear87)*tyRubber60+.066*(tyS.a-.69),.45,.9);
roughnessFactor=mix(.80-.079*tyPaint+.10*coat87,tread87,tyTread);
roughnessFactor = mix(roughnessFactor, 0.42, uFlat * tyTread * smoothstep(0.98, 1.0, dot(normalize(vTyP.yz), uFlatDir)));
roughnessFactor=clamp(roughnessFactor+.17*tyGroove
  -water76*mix(.16,.315,tyTread)*(1.-tyGroove)-.11*bead76,.24,.97);`
const FRAG_NORMAL = /* glsl */`
// Smooth split normals on the low-poly slicks. Preserve authored player normals.
#ifndef USE_NORMALMAP
  normal = normalize(mix(normal, normalize(vTyR), .91 * tyTread));
#endif
normal = normalize(normal + vAxle71*crown71);
// Cylinder tangent follows rotation. The second tangent follows the axle.
normal = normalize(normal+cross(vAxle71,normalize(vTyR))*tear87.x+vAxle71*tear87.y);
normal = tyBump(-vViewPosition, normal, tyH * mix(.0013,.0024,uDetail), faceDirection);
// profil du flanc : le maillage est presque plat ; on courbe la normale vers l'extérieur à l'épaule (arrondi vers la bande) et vers
// la jante au talon → le flanc prend le volume « ballon » d'un vrai pneu 18 pouces à la lumière
{ float r = length(vTyP.yz), sd = (1.0 - tyTread) * step(0.5, r);
  float prof = 0.8 * pow(smoothstep(0.8, 0.985, r), 1.5) + 0.25 * (r - 0.8) - 0.4 * (1.0 - smoothstep(0.6, 0.72, r));
  if (sd > 0.0) normal = normalize(normal + normalize(vTyR) * prof * sd * .87); }`

/** rayon et demi-largeur d'un maillage de pneu (axe X) dans son espace objet */
export function tyreDims(m: THREE.Mesh): { rad: number; halfW: number } {
  if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
  const b = m.geometry.boundingBox!
  return { rad: Math.max(1e-3, Math.max(b.max.y - b.min.y, b.max.z - b.min.z) / 2), halfW: Math.max(1e-3, (b.max.x - b.min.x) / 2) }
}
/** greffe le shader d'usure (chaîné avec un éventuel onBeforeCompile existant, p. ex. la bande de couleur du composé) */
export function installTyreWear(material: THREE.MeshStandardMaterial, U: TyreWearUniforms) {
  tyreSamplers(material)
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer)
    Object.assign(shader.uniforms, U, { uTyreWater: beadWet, uExposure74: wheelExposure })
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 vWheel74=vTyP.yz;
        float wheelMask74=smoothstep(.56,.75,length(vWheel74))*smoothstep(.2,.8,abs(vTyN.x))
          *(1.-smoothstep(9.,24.,length(vViewPosition)));
        ${angularSamples}
        /*tyreInk87*/` + FRAG_COLOR)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_SIDE)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAG_ROUGH)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse*=1.-.72*vGround59;
        reflectedLight.indirectSpecular*=1.-.82*vGround59;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NORMAL)
  }
  material.customProgramCacheKey = () => prevKey + '|tyre-wear-v87'
  material.needsUpdate = true
}
/** état d'un pneu → uniformes (lissés pour éviter tout « saut » visuel) */
export interface WearSource { wear: number; graining: number; blister: number; pickup: number; flatSpot: number; dirt: number; temp?:number; zones?: [number, number, number] }
const unit=(x:number)=>Math.min(1,Math.max(0,x))
/** Surface temperature from the physics integrator, 20…160 °C. */
export const surfaceHeat=(celsius:number)=>unit((celsius-20)/140)
export function applyWearState(U: TyreWearUniforms, t: WearSource, dt: number) {
  const fresh = t.wear < .001 && (U.uWear.value>t.wear || t.flatSpot<U.uFlat.value ||
    (t.dirt+t.pickup+t.graining+t.blister===0 && U.uDirt.value+U.uPickup.value+U.uGrain.value+U.uBlister.value>0))
  const k = fresh ? 1 : -Math.expm1(-Math.max(0, dt) * 4)
  U.uTemperature.value += (surfaceHeat(t.temp??90)-U.uTemperature.value)*k
  U.uWear.value += (unit(t.wear) - U.uWear.value) * k
  U.uGrain.value += (unit(t.graining) - U.uGrain.value) * k
  U.uBlister.value += (unit(t.blister) - U.uBlister.value) * k
  U.uPickup.value += (unit(t.pickup * 2.5) - U.uPickup.value) * k
  U.uFlat.value += (unit(t.flatSpot)-U.uFlat.value)*(t.flatSpot>U.uFlat.value ? 1 : k)
  U.uDirt.value += (unit(t.dirt) - U.uDirt.value) * k
  if (t.zones) { const z = t.zones, zb = Math.max(-1, Math.min(1, (z[2] - z[0]) / 25)); U.uZone.value += (zb - U.uZone.value) * (fresh ? 1 : k * .5) }
}
