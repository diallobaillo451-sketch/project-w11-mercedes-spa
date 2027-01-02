import * as T from 'three'

// Position and length follow the same world velocity. Only the camera-relative
// shutter vector changes with speed. No buffer uploads as the car moves.
export class RainStreaks {
  private u={
    phase76:{value:0}, wind76:{value:new T.Vector3()}, speed76:{value:new T.Vector3()},
    strength76:{value:new T.Vector2()}, viewport76:{value:new T.Vector2(1,1)},
  }
  mesh:T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>
  private budget:number
  private night:boolean
  constructor(budget=3300,night=false){
    this.budget=budget;this.night=night
    const geo=new T.InstancedBufferGeometry()
    geo.setIndex([0,1,2,2,1,3])
    geo.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,1,0,0,-1,1,0,1,1,0],3))
    const seeds=new Float32Array(4*budget)
    let seed=762
    for(let i=0;i<seeds.length;i++)seeds[i]=((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
    geo.setAttribute('drop76',new T.InstancedBufferAttribute(seeds,4))
    const mat=new T.ShaderMaterial({
      uniforms:this.u,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      vertexShader:`
        attribute vec4 drop76;
        uniform vec2 strength76,viewport76;
        uniform vec3 wind76,speed76;
        uniform float phase76;
        varying vec3 water76;
        void main(){
          float size=drop76.w;
          // Two independently wrapped layers, fine droplets close to the lens
          // and larger wind-driven rain farther out. Fade before wrapping.
          float outer=step(.49,drop76.x);
          vec3 span=mix(vec3(16.,10.,16.),vec3(43.,23.,43.),outer);
          vec3 vel=wind76*(.55+.33*size)-vec3(0.,6.1+3.9*size,0.);
          vec3 p=fract(drop76.xyz+vec3(drop76.y*5.,0.,0.)+(vel*phase76-cameraPosition)/span)-.5;
          float border=max(max(abs(p.x),abs(p.z)),abs(p.y));
          vec3 eye=mat3(viewMatrix)*(p*span);
          vec3 motion=mat3(viewMatrix)*(vel-speed76);
          vec3 trail=motion*mix(.009,.021,size);
          float alpha=(1.-smoothstep(.41,.5,border))*smoothstep(.9,2.4,-eye.z);
          if(alpha<=.001){gl_Position=vec4(2.,2.,2.,1.);water76=vec3(0.);return;}
          vec4 a=projectionMatrix*vec4(eye,1.);
          vec4 b=projectionMatrix*vec4(eye-trail,1.);
          vec2 dir=(b.xy/max(.1,b.w)-a.xy/a.w)*viewport76;
          float len=length(dir);
          dir/=max(.001,len);
          vec2 perp=vec2(-dir.y,dir.x);
          float width=clamp(.65+(2.+size*4.)/(-eye.z),.74,2.2);
          // NDC width is two units. Never let a nearby drop span the image.
          a.xy+=(dir*min(len,viewport76.y*.109)*position.y+perp*position.x*width)*a.w/viewport76;
          gl_Position=a;
          water76=vec3(position.xy,alpha*strength76.x*(.27+.73*size)*(.84+.16*outer));
        }`,
      fragmentShader:`
        uniform vec2 strength76;
        varying vec3 water76;
        void main(){
          float edge=1.-water76.x*water76.x;
          float taper=smoothstep(.0,.13,water76.y)*(1.-smoothstep(.32,1.,water76.y));
          gl_FragColor=vec4(vec3(.69,.78,.85)*strength76.y,water76.z*edge*taper);
          #include <colorspace_fragment>
        }`
    })
    this.mesh=new T.Mesh(geo,mat)
    this.mesh.name='rain_volume'
    this.mesh.renderOrder=7
    this.mesh.frustumCulled=false
    this.mesh.visible=false
  }
  update(_cam:T.Vector3,t:number,rate:number,wind:ArrayLike<number>,velocity:ArrayLike<number>,width=960,height=480,fx=0){
    this.mesh.visible=rate>.2
    if(!this.mesh.visible)return
    const amount=Math.min(1,rate/25),lod=fx>=2 ? .58 : fx===1 ? .83 : 1
    this.mesh.geometry.instanceCount=Math.ceil(this.budget*lod*Math.pow(amount,.76))
    this.u.phase76.value=t
    this.u.wind76.value.fromArray(wind)
    this.u.speed76.value.fromArray(velocity)
    this.u.viewport76.value.set(width,height)
    this.u.strength76.value.set((.21+.34*amount)/Math.sqrt(lod),this.night ? .56 : .95)
  }
  dispose(){this.mesh.geometry.dispose();this.mesh.material.dispose()}
}
