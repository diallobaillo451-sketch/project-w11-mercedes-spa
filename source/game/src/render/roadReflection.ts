/** Cross sections in the Frenet frame. The first four texels on each side
 * contain the smoothed lateral distance to the first bank of geometry.
 * Keep the sky dynamic and hand steep, distant or head-on rays back to IBL. */
export function reflectedRoad(mobile:boolean,night:boolean) {
  return /* glsl */ `
  float depth58 = ${mobile?'waterMm':'aWmm'};
  float sheet58 = smoothstep(.34,1.52,depth58)*valid57;
  if(sheet58>.001) {
    vec3 n58 = normalize(mix(nonPerturbedNormal,geometryNormal,.43));
    vec3 ray58 = inverseTransformDirection(reflect(-geometryViewDir,n58),viewMatrix);
    vec3 up58 = inverseTransformDirection(nonPerturbedNormal,viewMatrix);
    float across58 = dot(ray58.xz,vec2(-uAnchor57.w,uAnchor57.z));
    float side58 = step(0.,across58)*.5;
    float dx58 = abs(across58);
    float height58 = max(0.,dot(ray58,up58));
    float fine58 = 1.-smoothstep(.15,.55,material.roughness);
    float near58 = 1.-smoothstep(28.,78.,length(vViewPosition));
    float local58 = near58*smoothstep(.095,.33,dx58)*uSideBlend58;
    vec3 sky58 = ${night?'vec3(.105,.12,.17)':'vec3(.72,.79,.87)*(.62+.38*vis57.r)'};
    // Open horizon reflects the cloud deck. In the shadow of a bridge the
    // regular angular capture takes over, including for nearly forward rays.
    float horizon58 = ${night?'0.':'smoothstep(.56,.94,vis57.r)*(1.-smoothstep(.10,.43,dx58))'};
    vec3 film58 = mix(radiance,sky58,.76*horizon58);
    if(local58>.001 && uQuality57<2.5) {
      float dist58 = textureLod(uSides58,vec2(side58+.015625,uv57.y),0.).r*36.;
      float run58 = max(0.,dist58-sign(across58)*loc57.y)/max(dx58,.09);
      float y58 = atan(max(0.,height58*run58-.32),max(1.,dist58));
      float s58 = loc57.x+run58*dot(ray58.xz,uAnchor57.zw);
      float x58 = side58+clamp(4.+y58/.022,6.,62.)/128.;
      vec4 view58 = textureLod(uSides58,vec2(x58,s58*uRoute57.x),.25+1.6*(1.-fine58));
      vec3 incident58 = mix(sky58,2.*view58.rgb*view58.rgb,view58.a);
      local58 *= (1.-smoothstep(48.,95.,run58))*smoothstep(.24,.75,vis57.r);
      film58 = mix(film58,incident58,local58*(.60+.37*fine58));
    }
    radiance = mix(radiance,film58,sheet58);
  }`
}
