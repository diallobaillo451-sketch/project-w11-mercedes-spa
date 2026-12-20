import { HalfFloatType, Matrix4, Quaternion, Vector2, Vector3, WebGLRenderTarget } from 'three'
import { CarMotion } from './carMotion.ts'
import type { Object3D, PerspectiveCamera } from 'three'
import type { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

/** One raw linear frame, before CAS, bloom, exposure and display grade. No
 * recursive feedback. The depth already rendered by CircuitAO is sufficient
 * for conservative rejection. Never draw the scene or cars a second time. */
export function attachHistory(pass: ShaderPass, camera: PerspectiveCamera, ao: GTAOPass, player?:Object3D) {
  const cars=player && ao.normalMaterial ? new CarMotion(player) : null
  if(cars) {
    // GTAOPass owns and disposes its override. Keep the stock geometry shader.
    ao.normalMaterial.dispose()
    Object.assign(ao,{normalMaterial:cars.normals})
    pass.material.defines.CAR_MOTION60=cars.transforms.length
    Object.assign(pass.uniforms,{uNormals60:{value:ao.normalTexture},uChassis60:{value:cars.transforms}})
  }
  const inverseVP=new Matrix4()
  const history=new WebGLRenderTarget(1,1,{type:HalfFloatType,depthBuffer:false})
  history.texture.name='Previous linear radiance and eye depth'
  const previous=new Matrix4(), current=new Matrix4(), reprojection=new Matrix4()
  const position=new Vector3(), rotation=new Quaternion(), clip=new Vector2()
  const save=new ShaderPass({
    uniforms:{tDiffuse:{value:null},uDepth:{value:null},uClip:{value:null}},
    vertexShader:`varying vec2 vUv;
      void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 vUv;
      uniform sampler2D tDiffuse, uDepth;
      uniform vec2 uClip;
      void main(){
        float z=texture2D(uDepth,vUv).r;
        float eye=uClip.x*uClip.y/mix(uClip.y,uClip.x,z);
        vec3 radiance=texture2D(tDiffuse,vUv).rgb;
        if(any(isnan(radiance))||any(isinf(radiance)))eye=-1.;
        gl_FragColor=vec4(clamp(radiance,0.,48.),min(eye,65000.));
      }`,
  })
  const U=pass.uniforms
  pass.material.defines.HISTORY59=1
  Object.assign(U,{
    uHistory59:{value:history.texture},uDepth59:{value:null},uClip59:{value:clip},
    uReproject59:{value:reprojection},uReuse59:{value:false},
  })
  save.uniforms.uClip.value=clip
  const render=pass.render.bind(pass), dispose=pass.dispose.bind(pass)
  let valid=false, fov=0
  const clear=()=>{
    if(valid)history.dispose()
    cars?.reset()
    valid=false
    U.uReuse59.value=false
    U.uHistory59.value=null
  }
  pass.render=(renderer,write,read,dt,mask)=>{
    if(!ao.enabled || !ao.depthTexture || pass.renderToScreen || mask){
      clear()
      render(renderer,write,read,dt,mask)
      return
    }
    const same=read.width===history.width && read.height===history.height
    U.uReuse59.value=valid && same && dt<.12 && Math.abs(fov-camera.fov)<3 &&
      position.distanceToSquared(camera.position)<64 && Math.abs(rotation.dot(camera.quaternion))>.99
    history.setSize(read.width,read.height)
    U.uHistory59.value=valid && same ? history.texture : null
    U.uDepth59.value=save.uniforms.uDepth.value=ao.depthTexture
    clip.set(camera.near,camera.far)
    current.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    inverseVP.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse)
    reprojection.multiplyMatrices(previous,inverseVP)
    cars?.resolve(previous,inverseVP)
    render(renderer,write,read,dt,mask)
    // Keep an unfiltered two-frame window. The motion field is regenerated for each pair.
    save.render(renderer,history,read,dt,false)
    renderer.setRenderTarget(write)
    previous.copy(current)
    position.copy(camera.position)
    rotation.copy(camera.quaternion)
    fov=camera.fov
    valid=true
  }
  pass.dispose=()=>{clear();save.dispose();dispose()}
  return {get vehicles(){return cars?.vehicles??0},get bytes(){return valid ? history.width*history.height*8 : 0},clear}
}
