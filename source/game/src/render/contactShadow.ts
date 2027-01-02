import * as THREE from 'three'
import type { RouteLighting } from './routeLighting.ts'

/** Same dimensions for the player and grid. The plane's +V is the nose (-Z). */
export const CONTACT_WIDTH = 2.3, CONTACT_LENGTH = 5.6

// Same local origin as CarRig. Keep the four corners independent on a
// diagonal kerb. Changing the opacity of a rigid quad lifts all four tyres.
export function playerShadow(map: THREE.Texture) {
  const travel = new THREE.Vector4(0,0,0,0)
  const pressure = new THREE.Vector4(1,1,1,1)
  const material = new THREE.MeshBasicMaterial({ map, transparent:true, depthWrite:false,
    opacity:.96, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-1 })
  material.onBeforeCompile=shader=>{
    shader.uniforms.contactTravel={value:travel}
    shader.uniforms.contactLoad={value:pressure}
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        uniform vec4 contactTravel,contactLoad;
        varying float vLoad86;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float rear86=clamp(.5+position.z/3.642,0.,1.);
        float right86=clamp(.5+position.x/mix(1.574,1.552,rear86),0.,1.);
        vec4 weights86=vec4((1.-right86)*(1.-rear86),right86*(1.-rear86),
          (1.-right86)*rear86,right86*rear86);
        transformed.y+=dot(weights86,contactTravel);
        vLoad86=dot(weights86,contactLoad);`)
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying float vLoad86;')
      .replace('#include <map_fragment>',`
        // Keep the baked contact silhouette. Tighten its core only at the
        // contact patches, letting the floor retain its wider penumbra.
        float ao86=texture2D(map,vMapUv).a;
        vec2 p86=(vMapUv-.5)*vec2(${CONTACT_WIDTH},-${CONTACT_LENGTH});
        // Mip filtering can bring dark texels back onto the cut edge.
        // Feather outside the tyre cores in vehicle metres, like gridShadow.
        vec2 rim98=vec2(${CONTACT_WIDTH},${CONTACT_LENGTH})*.5-abs(p86);
        ao86*=smoothstep(0.,.135,min(rim98.x,rim98.y));
        float front86=step(p86.y,0.);
        vec2 d86=(abs(p86)-vec2(mix(.776,.787,front86),1.821))
          /vec2(mix(.254,.211,front86),.32);
        float tyre86=1.-smoothstep(.06,1.,dot(d86,d86));
        ao86+=ao86*(1.-ao86)*(.38+.6*tyre86);
        diffuseColor=vec4(.003,.005,.009,opacity*ao86*mix(1.,vLoad86,tyre86));`)
  }
  material.customProgramCacheKey=()=>'ground-contact86'
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CONTACT_WIDTH,CONTACT_LENGTH,8,16).rotateX(-Math.PI/2),material)
  mesh.name='contact_shadow'
  mesh.renderOrder=1
  mesh.position.y=.025
  return Object.assign(mesh,{
    resetGround(){
      travel.set(0,0,0,0)
      pressure.set(1,1,1,1)
      mesh.position.y=.025
      material.opacity=.85
    },
    followGround(wheels:readonly {c:number}[], loads:readonly {contact:boolean,fz:number}[],
      rideF:number, rideR:number, lift:number, dt:number){
      mesh.position.y=.024-lift
      let grounded=0
      const gain=1-Math.exp(-Math.max(0,dt)*36)
      for(let i=0;i<4;i++){
        travel.setComponent(i,wheels[i].c-(i<2?rideF:rideR)*.001)
        const w=loads[i]
        const target=w.contact ? .82+.18*THREE.MathUtils.smoothstep(w.fz,0,4600) : 0
        pressure.setComponent(i,THREE.MathUtils.lerp(pressure.getComponent(i),target,gain))
        if(w.contact)grounded++
      }
      material.opacity=THREE.MathUtils.lerp(material.opacity,grounded ? .96 : 0,gain)
    },
  })
}

/** Occlusion in model metres. Wheel centres measured on W_FL / W_RL of
 * w11_lh2020_high.glb. Soft penumbra around a denser tyre contact patch.
 * Deterministic on WebKit too, independent of Canvas2D blur support. */
export function blobTex() {
  const width = 64, height = 128
  const pixels = new Uint8Array(width * height * 4)
  const smooth = THREE.MathUtils.smoothstep
  for (let row = 0; row < height; row++) {
    const z = (0.5 - (row + 0.5) / height) * CONTACT_LENGTH
    const front = z < 0
    const axle = Math.abs(z) - 1.821
    const halfTrack = front ? 0.787 : 0.776
    const floorWidth = 0.7 - 0.46 * (1 - smooth(z, -1.6, -0.5))
    for (let col = 0; col < width; col++) {
      const x = Math.abs(((col + 0.5) / width - 0.5) * CONTACT_WIDTH)
      const dx = (x - halfTrack) / (front ? 0.16 : 0.205)
      const tread = dx * dx + axle * axle / 0.038
      const tyre = 0.65 * Math.exp(-tread) + 0.29 * Math.exp(-tread * 0.28)
      const floor = 0.74 * (1 - smooth(x, floorWidth * 0.5, floorWidth + 0.29))
        * (1 - smooth(Math.abs(z), 1.54, 2.42))
      const wing = 0.3 * (1 - smooth(x, 0.66, 1.09)) * Math.exp(-((z + 2.46) ** 2) / 0.063)
      const edge = (1 - smooth(x, 1, CONTACT_WIDTH / 2)) * (1 - smooth(Math.abs(z), 2.58, CONTACT_LENGTH / 2))
      // Store three slices of the vehicle in the unused RGB channels.
      // Wings and tyres extend beyond the floor, the airbox is much narrower.
      const offset=4*(row*width+col)
      const band=(d:number,half:number,blur:number)=>1-smooth(Math.abs(d),half-blur,half+blur)
      const tyreBand=band(x-halfTrack,front?.158:.202,.052)*band(axle,.327,.055)
      const nose=band(x,.16,.05)*band(z+1.6,.89,.06)
      const fw=band(x,.99,.064)*band(z+2.49,.24,.055)
      const keel=band(x,.782,.068)*band(z-.16,1.63,.085)
      const pods=band(x,.72-.40*smooth(z,.32,1.55),.086)*band(z-.25,1.28,.116)
      const spine=band(x,.235,.09)*band(z-.78,.97,.105)
      const rw=band(x,.54,.085)*band(z-2.34,.27,.11)
      pixels[offset]=Math.round(255*edge*Math.max(fw,keel,nose,tyreBand*.65))
      pixels[offset+1]=Math.round(255*edge*Math.max(pods,tyreBand,nose*.85))
      pixels[offset+2]=Math.round(255*edge*Math.max(rw,spine))
      pixels[(row * width + col) * 4 + 3] = Math.round(255 * edge * (1 - (1 - floor) * (1 - tyre) * (1 - wing)))
    }
  }
  const t = new THREE.DataTexture(pixels, width, height)
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

/** Project three heights along the sun onto the vehicle's tangent plane.
 * No extra geometry, shadow maps or per-car uniform updates. Alpha remains
 * local contact occlusion, including at night or under cloud cover. */
export function gridShadow(sun:THREE.Vector3, light:THREE.DirectionalLight, night:boolean,map=blobTex(),route?:RouteLighting|null) {
  const m=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,toneMapped:false})
  const power={value:0}
  const shelter=!night && route?.uniforms
  m.onBeforeRender=()=>{
    power.value=night?0:THREE.MathUtils.smoothstep(light.intensity,.26,2.7)*.53
  }
  m.onBeforeCompile=sh=>{
    sh.uniforms.uSun61={value:sun}
    sh.uniforms.uPower61=power
    if(shelter){
      const {uAnchor57,uCarSD57,uRoute57,uVisibility57}=shelter
      Object.assign(sh.uniforms,{uAnchor57,uCarSD57,uRoute57,uVisibility57})
    }
    sh.vertexShader=sh.vertexShader.replace('#include <common>',`#include <common>
      uniform vec3 uSun61;
      uniform float uPower61;
      ${shelter?`uniform vec4 uAnchor57,uRoute57;
      uniform vec2 uCarSD57;
      uniform sampler2D uVisibility57;`:''}
      varying vec3 vCaster61;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
      vec3 local61=uSun61*mat3(modelMatrix);
      vec2 ray61=-local61.xz/max(.36,local61.y);
      ray61*=min(1.,1.95/max(length(ray61),.001));
      float cast61=uPower61*smoothstep(.04,.31,local61.y);
      ${shelter?`
      // Sample the sun mask at the four footprint corners. The tangent
      // approximation is only local, so fade it out past the next cars.
      vec2 rel91=(modelMatrix*vec4(position,1.)).xz-uAnchor57.xy;
      float s91=dot(rel91,uAnchor57.zw);
      float d91=uCarSD57.y+dot(rel91,vec2(-uAnchor57.w,uAnchor57.z));
      float valid91=(1.-smoothstep(10.,24.,abs(s91)))*(1.-smoothstep(9.,11.8,abs(d91)))*uRoute57.w;
      if(valid91>.001 && cast61>.001){
        float visibility=textureLod(uVisibility57,vec2(.5+d91/24.,(uCarSD57.x+s91)*uRoute57.x),.5).g;
        cast61*=mix(1.,visibility,valid91);
      }`:''}
      // Expand only the down-sun edge. Update UV in metres to keep each
      // contact exactly under its tyre as the car changes direction.
      transformed.xz+=step(vec2(0.),position.xz*ray61)*ray61*smoothstep(0.,.07,cast61);
      vec2 scale61=vec2(1./${CONTACT_WIDTH},-1./${CONTACT_LENGTH});
      vMapUv=transformed.xz*scale61+.5;
      vCaster61=vec3(ray61*scale61,cast61);`)
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 vCaster61;
      // The shifted projections leave [0,1]. Mip levels can have nonzero
      // border texels even with a black border on the full-resolution bake.
      float footprint88(vec2 uv) {
        vec2 rim=(.5-abs(uv-.5))*vec2(${CONTACT_WIDTH},${CONTACT_LENGTH});
        return smoothstep(.0,.095,min(rim.x,rim.y));
      }`)
      .replace('#include <map_fragment>',`
      vec2 dx91=dFdx(vMapUv),dy91=dFdy(vMapUv);
      float ao61=texture2D(map,vMapUv).a*footprint88(vMapUv);
      ao61+=.46*ao61*(1.-ao61);
      float shade61=0.;
      if(vCaster61.z>.001){
      vec2 d61=vCaster61.xy;
      vec2 floor88=vMapUv-d61*.16, mid88=vMapUv-d61*.46, top88=vMapUv-d61*.87;
      shade61=textureGrad(map,floor88,dx91,dy91).r*footprint88(floor88);
      shade61=max(shade61,textureGrad(map,mid88,dx91,dy91).g*footprint88(mid88));
      shade61=max(shade61,textureGrad(map,top88,dx91,dy91).b*footprint88(top88));
      }
      diffuseColor=vec4(.003,.005,.009,1.-(1.-ao61)*(1.-shade61*vCaster61.z));`)
  }
  m.customProgramCacheKey=()=>shelter?'gridShadow91-local':'gridShadow91'
  return m
}
