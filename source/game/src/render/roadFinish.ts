import type { CircuitId } from '../core/circuit.ts'

/** Tile frequency in world metres and dry binder roughness. The original albedo
 * and its repair patches supply each track's actual colour. */
const pavement: Record<CircuitId, [number, number]> = {
  spa: [.90, .83], monza: [1.12, .76], barcelona: [1.03, .79], sepang: [.95, .82],
  silverstone: [1.06, .78], marina: [.99, .80], redbull: [1.10, .77], bahrain: [.88, .86],
  hungaroring: [.96, .84], interlagos: [.94, .81], imola: [1.04, .80], albertpark: [1.09, .78],
  nurburgring: [1.13, .82], shanghai: [1.06, .79], yas: [1.08, .80],
  magnycours: [1.02, .78], montreal: [.93, .82],
}
export function roadFinish(id?: string): [number, number] {
  return pavement[id as CircuitId] ?? [1, .82]
}

// The B channel of the scanned aggregate is centred on .5. The same
// transfer function drives the compact and full shading paths. Keep large
// changes tied to the rubber grid, not a repeating stripe in world XZ.
export const waterRoughness = /* glsl */ `
uniform float uCloudFilm;
// Recover the broad reflection of the overcast sky when a local probe or
// the planar camera sees mostly dark walls. Only fill the missing energy.
// The resolved buildings, lamps and rear lights retain their contrast.
vec3 cloudFilm(vec3 rgb,float wet,float pool,float rough,float NoV,float grain){
  float facing=1.-clamp(NoV,0.,1.);
  float fresnel=.02+.98*facing*facing*facing*facing*facing;
  float luma=dot(rgb,vec3(.2126,.7152,.0722));
  float missing=1.-smoothstep(.018,.19,luma);
  float exposure=uCloudFilm*wet*missing*(.57+.43*pool)*(1.-.52*rough);
  float response=(.025+.115*fresnel)*(1.+grain*(.69-.46*pool));
  return rgb+vec3(.89,.945,1.)*response*exposure;
}
float roadWaterRoughness(float mm, float pool, float distanceM) {
  float filmRoughness = mix(.53, .125, smoothstep(.16, 1.15, mm));
  float poolRoughness = mix(.058, .12, smoothstep(10., 90., distanceM));
  return mix(filmRoughness, poolRoughness, pool);
}
float roadPool(float mm, float relief) {
  // Partial filling in ordinary rain (1.5 mm), continuous in a deluge.
  float basin = clamp(relief,0.,1.);
  return smoothstep(.65, 1.6, mm + .67*(basin-.5));
}
// One worn swath, not mirrored rails. The same field drives both material
// paths. Strong braking leaves intermittent offset deposits on the loaded side.
// Density of the rubber film and the more persistent polishing underneath
// it are related but distinct. Z carries the longer-scale aggregate relief
// from this same sample, filtered in the longitudinal road coordinates.
vec3 roadPass81(sampler2D source,vec2 sd,float line,vec4 lane,float valid,float water){
  float repeat81=floor(.043/max(uATP.z,.000001)+.5);
  vec2 uv=vec2(sd.x*(uATP.z*repeat81),sd.y*.36);
  vec4 pass77=texture2D(source,uv+vec2(.17,.61));
  float bend=lane.a-.5;
  float path=line-.68*bend;
  float patch77=clamp(.5+(pass77.a-.5)*2.1+(pass77.b-.5)*.8,0.,1.);
  float lateral=abs(path+.44*(pass77.a-.5));
  float aa=min(fwidth(path),2.);
  // Wide polished arcs through turns, narrower swaths on the straight.
  // Smooth the curvature input with the same trilinear footprint as the bed.
  float groove=1.-smoothstep(.32,2.05+.77*patch77+.29*lane.r,lateral);
  float shoulder=smoothstep(2.2,5.75,lateral);
  float side=smoothstep(-.14,.14,bend);
  float left=abs(path+.84-.28*bend);
  float right=abs(path-.79-.21*bend);
  vec2 print80=1.-smoothstep(vec2(.025),vec2(.32+aa),vec2(left,right));
  float streak=dot(print80,vec2(.92-.84*side,.08+.84*side));
  float braking=smoothstep(.15,.83,lane.r)*streak*(1.-smoothstep(.09,.42,aa));
  float shade=groove*(.48+.38*patch77)+braking*(.11+.53*patch77);
  float laid=lane.b*shade-shoulder*(.23+.46*patch77);
  // Let individual aggregate peaks catch the sky along a broad, staggered
  // pair of wheel paths. No painted black stripes or additive highlight.
  vec2 ramp=1.-smoothstep(vec2(.10),vec2(.73+aa),vec2(left,right));
  float wheel=max(ramp.x,ramp.y)*(1.-smoothstep(.21,.78,aa));
  float traffic=smoothstep(.03,.48,lane.b);
  float pores88=clamp((pass77.a-.5)*1.3-(pass77.b-.5)*.54,-.48,.48);
  float polish=traffic*(.34*groove+.36*wheel+.19*braking)*(.82+.32*patch77);
  return valid*vec3(laid,polish*(1.-water),pores88);
}
// Exposed grain in wheel tracks breaks up the reflected sky. The simulated
// water depth still controls flooding: heavy water fills both tracks.
float brokenFilm(float pool,float mm,float line,float rubber,float grain){
  float px=fwidth(line);
  float footprint=abs(abs(line+.14*grain)-.82);
  float tread=(1.-smoothstep(.06,.36+px,footprint))*(1.-smoothstep(.16,.68,px));
  float clear=clamp(rubber,0.,1.)*(1.-smoothstep(1.25,2.8,mm));
  return pool*(1.-clear*(.13+.56*tread));
}
// Resolve sub-cell high spots in a partially flooded lane. Heights are
// relative to the simulated water level, never an independent wetness map.
// The same sheet covers everything once the local water exceeds 2.2 mm.
float filledBed90(float pool,float mm,float bed,float pores){
  float crown=clamp(bed*1.65+pores*1.18,-.5,.5);
  float cover=smoothstep(.57,1.72,mm-.91*crown);
  return mix(pool,cover,.88*smoothstep(.52,1.06,mm));
}
// Slope of a thin film draped over the bed. The surface smooths out
// with depth. Reuse the existing coarse sample instead of new ripple maps.
vec2 shallowSlope90(vec2 grit,float wet,float pool,float mm){
  return grit*(wet*(.32-.26*pool)*(1.-smoothstep(1.48,2.52,mm)));
}
vec3 rubber77(vec3 asphalt,float deposit,float aggregate,float distanceM,float wetness,float pores,float polish){
  float rubber=max(0.,deposit),dust=max(0.,-deposit);
  float stone=aggregate*(1.-smoothstep(6.,48.,distanceM));
  // The compacted binder darkens on a dry line. Exposed stone interrupts
  // the rubber film. Suppress this contrast as water fills the pores.
  float texture88=.38*stone+.085*dust+.46*pores*(1.-smoothstep(12.,74.,distanceM));
  float lift=1.+(texture88-.16*polish)*(1.-wetness)-mix(.46,.14,wetness)*rubber;
  return asphalt*max(.35,lift)*mix(vec3(1.),vec3(1.09,1.035,.96),dust);
}
// Bring out the warm aggregate through cool skylight. Keep the wet film,
// paint, lamps and HDR peaks independent of this dry diffuse correction.
vec3 dryRoad77(vec3 rgb,float wetness,float facing){
  float l=dot(rgb,vec3(.2126,.7152,.0722));
  float mask=(1.-wetness)*facing*(1.-smoothstep(.24,.56,l));
  // Keep the original dark pavement and resolve warm stone in the midtones.
  vec3 aggregate=mix(rgb,vec3(l),.33)*vec3(1.025,1.,.959);
  aggregate*=1.-.145*smoothstep(.017,.108,l);
  return mix(rgb,aggregate,mask);
}
float roadDry(float substrate, float stone, float polish, float debris) {
  float dust = clamp(debris,0.,1.);
  float grain = smoothstep(.25,.75,stone);
  float polished = mix(.30,.45,grain);
  float openBed = mix(clamp(substrate,.65,.86),.92,grain*grain);
  float worn = max(smoothstep(.08,.82,polish),.81*(1.-smoothstep(.19,.42,stone)));
  // Broad specular lobes when the aggregate footprint is unresolved.
  float variance=clamp(fwidth(stone)*.24+fwidth(polish)*.18,0.,.16);
  return min(.96,mix(mix(openBed,polished,worn),.94,dust)+variance);
}`
