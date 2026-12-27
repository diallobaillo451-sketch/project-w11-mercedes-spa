import * as THREE from 'three'

/** Same dimensions for the player and grid. The plane's +V is the nose (-Z). */
export const CONTACT_WIDTH = 2.3, CONTACT_LENGTH = 5.6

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
export function gridShadow(sun:THREE.Vector3, light:THREE.DirectionalLight, night:boolean,map=blobTex()) {
  const m=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,toneMapped:false})
  const power={value:0}
  m.onBeforeRender=()=>{
    power.value=night?0:THREE.MathUtils.smoothstep(light.intensity,.26,2.7)*.53
  }
  m.onBeforeCompile=sh=>{
    sh.uniforms.uSun61={value:sun}
    sh.uniforms.uPower61=power
    sh.vertexShader=sh.vertexShader.replace('#include <common>',`#include <common>
      uniform vec3 uSun61;
      uniform float uPower61;
      varying vec3 vCaster61;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
      vec3 local61=uSun61*mat3(modelMatrix);
      vec2 ray61=-local61.xz/max(.36,local61.y);
      ray61*=min(1.,1.95/max(length(ray61),.001));
      float cast61=uPower61*smoothstep(.04,.31,local61.y);
      // Expand only the down-sun edge. Update UV in metres to keep each
      // contact exactly under its tyre as the car changes direction.
      transformed.xz+=step(vec2(0.),position.xz*ray61)*ray61*smoothstep(0.,.07,cast61);
      vec2 scale61=vec2(1./${CONTACT_WIDTH},-1./${CONTACT_LENGTH});
      vMapUv=transformed.xz*scale61+.5;
      vCaster61=vec3(ray61*scale61,cast61);`)
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vCaster61;')
      .replace('#include <map_fragment>',`
      float ao61=texture2D(map,vMapUv).a;
      ao61+=.36*ao61*(1.-ao61);
      vec2 d61=vCaster61.xy;
      float shade61=texture2D(map,vMapUv-d61*.16).r;
      shade61=max(shade61,texture2D(map,vMapUv-d61*.46).g);
      shade61=max(shade61,texture2D(map,vMapUv-d61*.87).b);
      diffuseColor=vec4(.003,.005,.009,1.-(1.-ao61)*(1.-shade61*vCaster61.z));`)
  }
  m.customProgramCacheKey=()=>'gridShadow61'
  return m
}
