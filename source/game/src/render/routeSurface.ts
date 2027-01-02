/** Road-aligned layers in metres. Both periods divide the lap exactly,
 * including the negative, unwrapped distances of the start tile. */
export function pavement57(mobile:boolean,scanned=false) {
  return /* glsl */ `
  float relief58 = 0.;
  float diffuseSpread58 = 1.;
  vec3 facets98=vec3(0.);
  {
    vec3 loc = ${mobile ? 'vRoad52' : 'vASD'};
    float wear = clamp(${mobile ? 'wear52' : 'aRub+.45*aPolish'},0.,1.);
    float water = ${mobile ? 'wetM' : 'aWetM'};
    float contact = ${mobile ? 'valid52' : 'clamp(vASD.z,0.,1.)*smoothstep(.70,.95,vAUp)*uATP.w'};
    float loose = clamp(${mobile ? 'fragments52+surface52.a*valid52' : 'aMb+aDirt'},0.,1.);
    float metres = length(vViewPosition);
    float amount = contact*uRoute57.w*(1.-smoothstep(8.,10.,abs(loc.y)))*
      (1.-smoothstep(50.,155.,metres));
    // Preserve coloured runoff and regulatory paint in mixed atlases.
    float hi = max(max(diffuseColor.r,diffuseColor.g),diffuseColor.b);
    float lo = min(min(diffuseColor.r,diffuseColor.g),diffuseColor.b);
    amount *= (1.-smoothstep(.055,.15,hi-lo))*(1.-smoothstep(.23,.41,hi));
    vec2 uv = vec2(loc.y*.125,loc.x*uRoute57.x);
    vec3 grit = texture2D(uFinish57,uv*vec2(1.,uFinishScale57.x)+vec2(.198,.73)).rgb;
    vec2 bed = vec2(.5);
    if (uQuality57<1.5) bed = texture2D(uFinish57,uv*vec2(-.61,uFinishScale57.y)+vec2(.48,.35)).rg;
    float binder = (grit.g-.5)*.81+(bed.g-.5)*.44;
    float rock = (grit.r-.5)*.76+(bed.r-.5)*.48;
    float seal = grit.b*smoothstep(.22,.63,bed.r)*(1.-smoothstep(12.,38.,metres));
    // The line comes from the current rubber grid. The shoulders of the
    // racing line hold fine residue well beyond a single tyre footprint.
    vec3 lane58 = ${mobile ? 'stop52.rgb' : 'braking.rgb'};
    float offset58 = loc.y-(lane58.g-.5)*20.;
    float swath58 = abs(offset58+.19*(bed.r-.5));
    float dust58 = smoothstep(2.1,4.6,swath58+.45*rock)*(1.-water)*amount;
    float polished = clamp(wear*(1.17-.84*binder),0.,1.);
    float dry = amount*(1.-water)*(1.-loose);
    // Exposed faces on the aggregate are much smoother than the binder
    // between them. Recover their area even where the normal mip is flat.
    float chips98=clamp(.48+1.55*rock-.63*binder${scanned?'+.36*bed90.z-.45*bed90.y':''},0.,1.);
    float compaction98=smoothstep(.04,.77,polished);
    facets98=vec3(dry*(1.-.77*seal),chips98,compaction98);
    // Longitudinal joints between asphalt passes. Retain the track's
    // own patches, bend both edges with the existing coarse noise and fade
    // sub-pixel cracks before they can crawl across the road.
    float paver61=loc.y*.282+.014*(bed.r-.5)+.004*rock;
    float pixel61=fwidth(paver61);
    float seam61=abs(fract(paver61+.5)-.5);
    float joint61=(1.-smoothstep(.001,.008+pixel61,seam61))
      *(.006/(.006+pixel61))*smoothstep(.14,.66,grit.g);
    float stripe61=fract(paver61);
    float pass61=smoothstep(.04,.44,stripe61)*(1.-smoothstep(.51,.96,stripe61));
    // Keep only aggregate and polish here. The tyre layers are in roadPass81.
    float ridge61=rock;
    if (uQuality57<1.5) {
      vec2 flake61=texture2D(uFinish57,uv*vec2(4.7,uFinishScale57.x*2.)).rg-.5;
      ridge61+=dot(flake61,vec2(.96,-.41))*(1.-smoothstep(8.,34.,metres));
    }
    float grit61=(1.-smoothstep(9.,42.,metres))*(1.-polished*.67);
    // Scanned pores already modulate diffuse colour. Retain the height,
    // wear and GGX response of the road-aligned layer without double contrast.
    float value = 1.+(rock*.85+binder*(.53+.47*polished))${scanned?'*.46':''}-seal*.60;
    value *= max(.38,1.+(.5-pass61)*.073-.41*joint61
      +grit61*(ridge61*${scanned?'.35-.019':'.74-.043'}));
    // Keep fine aggregate neutral. Warm dust collects off-line, too sparse
    // to change the underlying colour of regulatory markings or runoff.
    diffuseColor.rgb *= mix(vec3(1.),vec3(1.115,1.043,.95),dust58);
    relief58 = amount*(1.-water*.91)*(rock*.0037-seal*.0027-binder*.0012-joint61*.004+ridge61*.0015)
       *(1.-.52*polished)*(1.-smoothstep(8.,34.,metres));
    ${scanned?`relief58+=bed90.x*amount*.00165*(1.-.56*polished);`:''}
    diffuseSpread58 = (1.-.84*water)*(.94-.57*polished);
    value*=1.+dry*(.16*(chips98-.5)-.24*compaction98+.095*dust58);
    diffuseColor.rgb *= mix(1.,value,amount*(1.-.78*water));
    float dryR = mix(roughnessFactor,uFinishScale57.z,.44)+.21*rock+.15*binder;
    float laneGloss = smoothstep(.10,.74,polished);
    dryR = mix(dryR,clamp(.377+.25*binder+.13*rock,.30,.45),laneGloss);
    dryR += (1.-.8*laneGloss)*(.107*ridge61*grit61-.145*joint61);
    dryR = mix(dryR-seal*.21,.92,dust58*(1.-laneGloss));
    roughnessFactor = mix(roughnessFactor,clamp(dryR,.30,.95),dry);
    // Partially filled pores keep a broken sheen. A continuous pool
    // submerges the aggregate and uses the existing water normal alone.
    float pool57 = ${mobile ? 'pool' : 'aPud'};
    float film57 = amount*water*(1.-pool57);
    float exposed90=smoothstep(.42,1.18,${mobile?'waterMm':'aWmm'});
    roughnessFactor = clamp(roughnessFactor+film57*(rock*.18+binder*.12+
      exposed90*(.19+.23*rock)*(1.-.58*polished)),.04,1.);
    metalnessFactor *= 1.-amount;
  }
  `
}

// A second, narrow, dielectric reflection from the worn stone tips. Use
// the same filtered incoming light as the broad GGX lobe. Transfer only
// its area fraction, leaving the full water BRDF in wet and flooded cells.
export const stoneLight = /* glsl */ `
{
  vec3 n98=normalize(mix(nonPerturbedNormal,geometryNormal,.34));
  float view98=clamp(dot(n98,geometryViewDir),0.,1.);
  float k98=1.-view98;
  float fresnel98=.04+.96*(k98*k98)*(k98*k98)*k98;
  float wear98=facets98.z;
  float area98=facets98.x*(.045+.185*facets98.y+.135*wear98);
  float masking98=1./(1.+(1.-view98)*(.57-.31*wear98));
  // Broad rough-surface IBL samples above the horizon. Keep structure
  // colour where the road is sheltered and the bright sky where it opens.
  float sky98=vis57.r*(.45+.55*vis57.g);
  vec3 incident98=mix(radiance,iblIrradiance*.31831,.27*sky98);
  vec3 mineral98=vec3(1.055,1.008,.94);
  reflectedLight.directDiffuse*=1.-area98*.36;
  iblIrradiance*=1.-area98*.42;
  radiance*=1.-area98;
  reflectedLight.indirectSpecular+=min(incident98,vec3(2.4))*mineral98*area98*fresnel98*masking98;
}
`

// Differentiate a millimetre-scale height in metres. Clamp the slope in
// screen-degenerate triangles, and let the existing GGX variance filter
// absorb detail that the projected footprint no longer resolves.
export const aggregateNormal = /* glsl */ `
{
  vec3 dx58=dFdx(-vViewPosition),dy58=dFdy(-vViewPosition);
  vec3 sx58=cross(dy58,normal),sy58=cross(normal,dx58);
  float det58=dot(dx58,sx58);
  vec3 slope58=(sx58*dFdx(relief58)+sy58*dFdy(relief58))*sign(det58)/max(abs(det58),1e-7);
  normal=normalize(normal-slope58*min(1.,.12*inversesqrt(max(1.e-6,dot(slope58,slope58)))));
}
`

// Marker joints, water streaks and a broken band of tyre rub. Only the vertical
// faces of identified bare precast walls participate. No UVs on sponsor panels.
export const castWall57 = /* glsl */ `
{
  vec3 nWall = inverseTransformDirection(nonPerturbedNormal,viewMatrix);
  float span = abs(nWall.x) > abs(nWall.z) ? vGW.z : vGW.x;
  vec2 panelUV = vec2(span,vGW.y);
  vec2 footprint = fwidth(panelUV);
  float amt = (1.-smoothstep(.13,.5,abs(nWall.y)))*(1.-smoothstep(30.,96.,length(vViewPosition)));
  float panel = abs(fract(span/3.65+.5)-.5)*3.65;
  float width57 = max(footprint.x,.003);
  float joint = (1.-smoothstep(.006,.026+width57*.55,panel))*min(1.,.04/width57);
  vec2 runoff = texture2D(uFinish57,panelUV*vec2(.21,.084)).rg-.5;
  float dark = smoothstep(.10,.4,runoff.y+.51*runoff.x);
  float scuffs = texture2D(uFinish57,panelUV.yx*vec2(.64,.32)).g;
  float rubber = dark*smoothstep(.57,.84,scuffs);
  float rel = (.34*runoff.y+.24*runoff.x-.38*joint-.46*rubber)*amt;
  diffuseColor.rgb *= 1.+rel;
  roughnessFactor = clamp(roughnessFactor+amt*(.05*joint-.12*rubber),.36,.98);
  vec3 dx57 = dFdx(-vViewPosition), dy57 = dFdy(-vViewPosition);
  vec3 s57 = cross(dy57,normal), t57 = cross(normal,dx57);
  float det57 = dot(dx57,s57);
  vec3 slope = (s57*dFdx(rel)+t57*dFdy(rel))*sign(det57)/max(abs(det57),1e-6);
  normal = normalize(normal-.006*slope);
}
`
