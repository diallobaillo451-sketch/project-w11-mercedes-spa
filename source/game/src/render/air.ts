/** Three r187 blends fog after encoding the screen. Move its Exp2 term
 * before exposure for tone-mapped surfaces. The built-in fog colour is
 * provided in the active output space, including for reflection cameras. */
export function airTransfer(tone:string, fog:string) {
  // Thin, approximately uniform aerosol in addition to the much denser
  // quadratic rain curtain. Suppress the linear tail in a downpour.
  const optical=/* glsl */ `
    float path64=max(0.,vFogDepth)*fogDensity;
    float air64=.255*smoothstep(12.,92.,vFogDepth)*(1.-smoothstep(.0012,.0038,fogDensity));
    float opacity64=1.-exp(-path64*(path64+air64));
  `
  return {
    tone:/* glsl */ `
      #if defined(USE_FOG) && defined(FOG_EXP2) && defined(TONE_MAPPING)
        #define W11_LINEAR_FOG64
        {
          ${optical}
          vec3 sky64=sRGBTransferEOTF(vec4(fogColor,1.)).rgb;
          gl_FragColor.rgb=mix(gl_FragColor.rgb,sky64,opacity64);
        }
      #endif
      ${tone}`,
    fog:/* glsl */ `
      #ifndef W11_LINEAR_FOG64
        #if defined(USE_FOG) && defined(FOG_EXP2)
          {
            ${optical}
            gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,opacity64);
          }
        #else
          ${fog}
        #endif
      #endif
    `,
  }
}
