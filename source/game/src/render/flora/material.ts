import * as T from 'three'
import type { Habitat } from './venues.ts'
import light from './light.json' with {type:'json'}
import {venues} from './venues.ts'

// One shared program per kind of projection. World Y is up, and the atlas
// is top-down. Avoid derivatives of atlas offsets on tile boundaries.
export function groveMaterials(atlas:T.Texture,surface:T.Texture|undefined,site:Habitat,msaa:boolean,night:boolean,animate=true){
  const wind = new T.Vector4(0,0,0,0), sunlight = new T.Vector4()
  const tint=new T.Color(site.tint).lerp(new T.Color(1,1,1),.47)
  const lobes=night?light.shanghai_bund:site===venues.redbull?light.table_mountain_1:
    site===venues.bahrain?light.goegap:site.grove>70?light.forest_slope:
    site===venues.monza?light.autumn_park:site.season>.09?light.kloofendal_43d_clear:light.rural_asphalt_road
  const sky=new T.Vector3().fromArray(lobes[0]),ground=new T.Vector3().fromArray(lobes[1])
  const grey=new T.Vector3().fromArray(light.overcast_soil[0])
  const uniforms={uGust66:{value:wind},uSky66:{value:sunlight},uTone66:{value:tint},uSeason66:{value:site.season},uBump66:{value:surface}}
  const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,map:atlas,alphaTest:.39,side:T.DoubleSide})
  function patch(mat:T.MeshStandardMaterial|T.MeshDepthMaterial,billboard:boolean,shadow:boolean,distant=false){
    mat.userData.flora66=true
    mat.customProgramCacheKey=()=>['grove66',billboard,shadow,msaa,!!surface,night,distant,animate].join('-')
    mat.onBeforeCompile=sh=>{
      Object.assign(sh.uniforms,uniforms)
      sh.uniforms.uUpper66={value:sky};sh.uniforms.uLower66={value:ground};sh.uniforms.uGrey66={value:grey}
      sh.vertexShader=sh.vertexShader.replace('#include <common>',`#include <common>
        attribute vec4 aSite66, aTrait66;
        attribute vec2 canopy;
        uniform vec4 uGust66;
        uniform float uSeason66;
        varying vec4 vStem66;
        vec2 axis66(){
          ${billboard?`vec2 d = cameraPosition.xz-aSite66.xz;
          return normalize(vec2(d.y,-d.x)+vec2(.0001));`:
          `float a = floor(aTrait66.z)*(96.731/255.); return vec2(cos(a),sin(a));`}
        }
        vec3 orient66(vec3 v){
          vec2 dir=axis66();
          return vec3(v.x*dir.x-v.z*dir.y,v.y,v.x*dir.y+v.z*dir.x);
        }`)
      .replace('#include <uv_vertex>',`#include <uv_vertex>
         ${billboard?`float cell66=aTrait66.y;
          vMapUv=(vec2(mod(cell66,8.),2.+floor(cell66/8.))+.025+.95*uv)/vec2(8.,4.);`:''}`)
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        objectNormal=orient66(objectNormal);
        ${billboard?`// Billboard orientation follows the eye, illumination belongs
        // to the crown. Constrain the camera-facing lobe and favour skylight.
        float lean89=fract(floor(aTrait66.z)*.618034)-.5;
        objectNormal=normalize(vec3(objectNormal.x*.52+lean89*.34,
          objectNormal.y*.78+.43,objectNormal.z*.52-lean89*.26));`:''}`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float seed66=floor(aTrait66.z)/255.;
        float shelter89=2.*fract(aTrait66.z);
        transformed=orient66(transformed * vec3(aTrait66.x,aSite66.w,aTrait66.x));
        float anchor66=max(0.,position.y);
        ${animate?`float bend66 = 1.-smoothstep(42.,225.,distance(cameraPosition,aSite66.xyz));
        float phase66=dot(aSite66.xz,vec2(.043,.061))+seed66*3.1;
        float age66=uGust66.w;
        float mass66=canopy.y*anchor66*bend66;
        float pulse66=sin(phase66+age66*1.14)+.26*sin(4.35*age66+seed66*43.+position.x*5.);
        transformed.xz+=uGust66.xy*mass66*pulse66*min(aSite66.w,26.);`:''}
        transformed+=aSite66.xyz;
        // The same root drives pigment through every LOD. Pines, eucalyptus
        // and palms keep more chlorophyll than deciduous crowns in late summer.
        float species66=floor(aTrait66.y*.5);
        float summer66=species66==1.||species66==3.||species66==5.?1.:.26;
        float patch66=sin(dot(aSite66.xz,vec2(.073,.046))+.8*sin(aSite66.z*.088));
        // Avoid compounding the warm venue tint with a full summer shift.
        // Blue-green spruce needles and sunny pine crowns retain separate hues.
        float hue66=(seed66-.5)*.24+.078*patch66+summer66*uSeason66*.53;
        hue66+=species66==0.?-.065:species66==2.?.018:species66==6.?-.052:.033;
        float opening89=smoothstep(.22,.96,anchor66);
        float cover89=mix(.94,1.02,opening89)-shelter89*mix(.44,.07,opening89);
        vStem66=vec4(canopy.x*cover89,hue66-.047*shelter89,aTrait66.w,anchor66);`)
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
        varying vec4 vStem66; uniform vec4 uSky66,uGust66;
        uniform vec3 uTone66,uUpper66,uLower66,uGrey66;
        ${surface&&!shadow?'uniform sampler2D uBump66;':''}`)
      .replace('#include <alphatest_fragment>',`
        // Crossfade at sample resolution when MSAA is active. Overlap the
        // two ramps so opaque regions common to both crowns stay filled.
        // Depth and single-sample passes use complementary fixed masks.
        float coverage66 = vStem66.z;
        vec2 footprint66=fwidth(vMapUv)*vec2(textureSize(map,0));
        float cut66=${billboard?'.39':'.44'}-${billboard?'.16':'.11'}*smoothstep(2.,21.,max(footprint66.x,footprint66.y));
        ${msaa&&!shadow?`diffuseColor.a=clamp(.5+(diffuseColor.a-cut66)/max(.14,fwidth(diffuseColor.a)),0.,1.);
        diffuseColor.a*=smoothstep(0.,.61,abs(coverage66));
        if(diffuseColor.a<.02)discard;`:`
        if(diffuseColor.a<cut66)discard;
        if(abs(coverage66)<.9999){
          float mask66=fract(52.982*.99999*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
          if(coverage66>=0. ? mask66>=coverage66 : mask66<1.+coverage66)discard;
        }`}`)
      if(shadow)return
      sh.fragmentShader=sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        // The texture sampler has already decoded sRGB. Limit temperature
        // changes to green tissues, keeping bark and dead twigs neutral.
        float leaf66=smoothstep(.002,.026,diffuseColor.g-diffuseColor.r);
        float wet66=clamp(uGust66.z,0.,1.);
        float warmth66=vStem66.y*leaf66;
        float top66=smoothstep(.35,1.,vStem66.w);
        float shade66=leaf66*(1.-top66);
        vec3 pigment66=mix(vec3(1.),uTone66,leaf66*.78)*vec3(1.+warmth66,1.-.13*warmth66,1.-.6*warmth66);
        pigment66*=vec3(1.-.105*shade66,1.-.035*shade66,1.+.14*shade66);
        // Compress only the green peak in leaf texels. The bark and sky
        // holes share the same atlas. World height keeps both LODs in sync.
        vec3 raw77=diffuseColor.rgb;
        float lum77=dot(raw77,vec3(.2126,.7152,.0722));
        float peak77=smoothstep(.058,.29,lum77);
        vec3 tissue77=mix(raw77,vec3(lum77),.09+.13*peak77);
        tissue77*=vec3(.99,.995,.91)*(.93-.25*peak77+.065*top66);
        diffuseColor.rgb=mix(raw77,tissue77,leaf66);
        diffuseColor.rgb*=pigment66*(.96+.16*warmth66+.04*leaf66*top66)*(1.-.13*wet66);
        diffuseColor.rgb*=vStem66.x*mix(.68,1.,smoothstep(.0,.38,vStem66.w));
        ${night?'diffuseColor.rgb*=.87;':''}`)
      .replace('#include <normal_fragment_begin>',T.ShaderChunk.normal_fragment_begin.replace(/normal \*= faceDirection;/g,''))
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        ${surface&&!distant?`vec3 detail66=texture2D(uBump66,vMapUv).rgb;
          vec3 relief66=vec3(detail66.xy-.5,0.);
          normal=normalize(normal+relief66*${billboard?'1.05':'.7'});
          roughnessFactor=clamp(detail66.z+.055-wet66*.135,.68,.97);`:
        'roughnessFactor=.9-wet66*.11;'}`)
      .replace('#include <opaque_fragment>',`
        vec3 sun66=(viewMatrix*vec4(uSky66.xyz,0.)).xyz;
        float through66=pow(max(0.,dot(normalize(-vViewPosition),sun66)),4.);
        // A crown is a cluster of leaves. A single grazing card normal
        // would reflect the whole sky as a silver sheet, especially dry.
        ${distant||!surface?'':`outgoingLight-=(reflectedLight.indirectSpecular+.47*reflectedLight.directSpecular)
          *leaf66*mix(.78,.32,wet66);`}
        float sky66=clamp(inverseTransformDirection(normal,viewMatrix).y*.5+.5,0.,1.);
        vec3 ambient66=mix(uLower66,uUpper66,sky66);
        ambient66=mix(ambient66,uGrey66,max(wet66,1.-clamp(uSky66.w,0.,1.))*${night?'.1':'.84'});
        outgoingLight+=diffuseColor.rgb*(vec3(1.,.98,.70)*leaf66*through66*uSky66.w*.31
          +ambient66*mix(.10,.22,sky66)*${night?'.18':'1.'});
        #include <opaque_fragment>`)
      // Subpixel branches in the forest layer have no resolved highlights.
      // Keep direct lighting, cloud shadows, aerial perspective and the
      // diffuse sky without a second normal read or a PMREM specular lookup.
      if(distant||!surface)sh.fragmentShader=sh.fragmentShader.replace(
        /#include <lights_physical_fragment>[\s\S]*?#include <lights_fragment_end>/,
        `#if NUM_DIR_LIGHTS > 0
          float facing66=max(0.,dot(normal,directionalLights[0].direction));
          reflectedLight.directDiffuse=diffuseColor.rgb*directionalLights[0].color*facing66*RECIPROCAL_PI;
        #endif
        #if NUM_HEMI_LIGHTS > 0
          reflectedLight.indirectDiffuse=diffuseColor.rgb*getHemisphereLightIrradiance(hemisphereLights[0],normal)*RECIPROCAL_PI;
        #endif
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*${night?'vec3(.09,.105,.15)':'mix(vec3(.33,.39,.45),vec3(.72,.83,.97),clamp(uSky66.w,0.,1.))'};
        #undef RE_IndirectDiffuse
        #undef RE_IndirectSpecular
        #include <lights_fragment_end>`)
    }
  }
  const near=new T.MeshStandardMaterial({map:atlas,alphaTest:.38,alphaToCoverage:msaa,side:T.DoubleSide,roughness:.89,metalness:0})
  const far=near.clone(),mass=near.clone()
  patch(near,false,false);patch(far,true,false);patch(depth,false,true)
  patch(mass,true,false,true)
  return {near,far,mass,depth,wind,sunlight,animate}
}
