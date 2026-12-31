/** Three r187 blends fog after encoding the screen. Move its Exp2 term
 * before exposure for tone-mapped surfaces. The built-in fog colour is
 * provided in the active output space, including for reflection cameras. */
export function airTransfer(tone:string, fog:string, daylight=true) {
  // Thin, approximately uniform aerosol in addition to the much denser
  // quadratic rain curtain. Suppress the linear tail in a downpour.
  const optical=/* glsl */ `
    float range90=max(0.,vFogDepth);
    vec3 scatter90=vec3(1.);
    ${daylight?`
    #if defined(STANDARD)
      // Distance along the viewing ray, retaining any authored optical
      // multiplier (notably the already hazy Red Bull Ring panorama).
      // View-space Y alone would rotate the density gradient with the car.
      float clear90=1.-smoothstep(.00068,.00145,fogDensity);
      float elevation90=-dot(vViewPosition,viewMatrix[1].xyz);
      float radial90=length(vViewPosition)/max(.001,vViewPosition.z);
      // Approximate the mean density along the ray through a 210 m
      // aerosol layer. Bound the slope for mountain backdrops and tunnels.
      float density90=1./(1.+clamp(elevation90/420.,-.21,.82));
      float layer90=clear90*smoothstep(24.,150.,range90);
      range90*=mix(1.,radial90*density90,layer90);
      float blue90=layer90*smoothstep(55.,460.,range90);
      scatter90+=vec3(-.14,-.034,.095)*blue90;
    #endif`:''}
    float path64=range90*fogDensity;
    float air64=.255*smoothstep(12.,92.,range90)*(1.-smoothstep(.0012,.0038,fogDensity));
    float opacity64=1.-exp(-path64*(path64+air64));
  `
  return {
    tone:/* glsl */ `
      #if defined(USE_FOG) && defined(FOG_EXP2) && defined(TONE_MAPPING)
        #define W11_LINEAR_FOG64
        {
          ${optical}
          vec3 sky64=sRGBTransferEOTF(vec4(fogColor,1.)).rgb;
          gl_FragColor.rgb=mix(gl_FragColor.rgb,sky64*scatter90,opacity64);
        }
      #endif
      ${tone}`,
    fog:/* glsl */ `
      #ifndef W11_LINEAR_FOG64
        #if defined(USE_FOG) && defined(FOG_EXP2)
          {
            ${optical}
            gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor*scatter90,opacity64);
          }
        #else
          ${fog}
        #endif
      #endif
    `,
  }
}
