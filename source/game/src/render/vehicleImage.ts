/** Ray/vehicle intersection for nearby wet road and architectural glazing.
 * Use the same orthographic team atlas, transforms and world metres as
 * GridReflections. Reflected light is incident radiance, before the BRDF.
 * The road requires a film of water. Its normal follows the banking, with
 * only low amplitude micro slopes, to keep rear light images stable. */
export function vehicleImage(surface:'compact'|'road'|'window'){
  const glass=surface==='window'
  const coverage=glass?'1.-smoothstep(.085,.24,material.roughness)':
    surface==='compact'?'smoothstep(.22,1.14,waterMm)':'smoothstep(.22,1.14,aWmm)*(1.-uPlW*aPud)'
  return /* glsl */ `
#if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
{
  float film75=(${coverage})*(1.-smoothstep(17.,34.,length(vViewPosition)));
  ${glass?'':'float detail75=1.-smoothstep(.012,.065,length(fwidth(vViewPosition)));'}
  if(uReceivers75>0 && uAtlasReady63 && film75>.006){
    vec3 surface75=cameraPosition-vViewPosition*mat3(viewMatrix);
    vec3 n75=normalize(mix(nonPerturbedNormal,geometryNormal,${glass?'.65':'.17'}));
    vec3 ray75=inverseTransformDirection(reflect(-geometryViewDir,n75),viewMatrix);
    float closest75=26.,alpha75=0.;
    vec3 image75=vec3(0.);
    for(int i=0;i<GRID60;i++){
      if(i>=uReceivers75)break;
      vec4 right75=uRight63[i],back75=uBack63[i];
      if(right75.w<0.)continue;
      vec3 delta75=surface75-uPose60[i].xyz;
      // Cheap world-space rejection before constructing the vehicle basis.
      float ahead75=-dot(ray75,delta75);
      if(ahead75<-.2 || ahead75>closest75+3. ||
         dot(delta75,delta75)-ahead75*ahead75>10.)continue;
      mat3 frame75=mat3(right75.xyz,cross(back75.xyz,right75.xyz),back75.xyz);
      vec3 o75=delta75*frame75,d75=ray75*frame75;
      vec2 inv75=mix(vec2(-1.),vec2(1.),step(vec2(0.),d75.xz))/max(abs(d75.xz),vec2(.0001));
      vec2 center75=-o75.xz*inv75,extent75=vec2(.823,2.38)*abs(inv75);
      vec2 entry75=center75-extent75,exit75=center75+extent75;
      float t75=max(entry75.x,entry75.y);
      if(t75<-1.38 || t75>=closest75 || t75>=min(exit75.x,exit75.y))continue;
      bool flank75=entry75.x>=entry75.y;
      // The end plate is above the track. Start the projected tyres at the
      // axle instead of cutting them off below the rear wing.
      float tyre75=flank75?0.:smoothstep(.43,.64,abs(o75.x+t75*d75.x));
      float step75=.59*tyre75/max(.43,abs(d75.z));
      t75+=step75;
      if(t75<.005 || t75>=min(closest75,min(exit75.x,exit75.y)))continue;
      vec3 p75=o75+t75*d75;
      if(p75.y<-.09 || p75.y>1.22)continue;
      float x75=flank75 ? (d75.x<0.?96.-30.*p75.z:288.+30.*p75.z)
                         : (d75.z<0.?432.+30.*p75.x:528.-30.*p75.x);
      float sigma75=t75*material.roughness*material.roughness;
      ${glass?'':`
      float wave75=clamp(t75*.28,.08,1.);
      vec2 uvWave75=surface75.xz;
      float ripple75=(sin(dot(uvWave75,vec2(26.,57.)))+sin(dot(uvWave75,vec2(71.,-19.))))*detail75;
      x75+=wave75*ripple75*.85;
      p75.y+=wave75*ripple75*.036;`}
      float mip75=clamp(log2(1.+sigma75*21.${glass?'':'+.52+wave75*1.6'}),0.,2.6);
      vec2 uv75=vec2(x75,48.*right75.w+clamp(39.-30.*p75.y,4.,44.))/vec2(576.,480.);
      vec4 face75=textureLod(uGrid63,uv75,mip75);
      float stop75=0.;
      if(!flank75 && d75.z<0. && back75.w>0.){
        vec2 led75=(p75.xy-vec2(0.,.39))/vec2(.090+.22*sigma75,.14+.52*sigma75);
        stop75=back75.w*exp2(-dot(led75,led75));
      }
      float mask75=max(face75.a,stop75)*(1.-smoothstep(11.,25.,t75))*(1.-smoothstep(.25,1.1,sigma75));
      mask75*=smoothstep(-.06,.048,p75.y)*(1.-smoothstep(1.05,1.22,p75.y));
      mask75*=smoothstep(.0,.13,t75)*smoothstep(.0,.32,min(exit75.x,exit75.y)-t75);
      if(mask75<.01)continue;
      closest75=t75;
      alpha75=mask75*${glass?'1.':'(.91-.16*wave75)'};
      vec3 env75=clamp(.24*iblIrradiance+.25*radiance,vec3(.11),vec3(1.38));
      image75=(face75.rgb+.009)*env75+vec3(4.5,.07,.015)*stop75;
    }
    radiance=mix(radiance,image75,film75*alpha75*.94);
  }
}
#endif`
}
