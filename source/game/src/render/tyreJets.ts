import * as T from 'three'

// Short sheets shed by the contact patches. The straight-line approximation
// ends after the first few metres, where the advected mist takes over.
const cap=8
export class TyreJets {
  private roots:T.InstancedBufferAttribute
  private motion:T.InstancedBufferAttribute
  private wake={value:new T.Vector4()}
  private rank=new Float32Array(cap)
  private order=new Uint8Array(cap)
  private strands:number
  private limit:number
  mesh:T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>
  constructor(budget:number,foam:T.Texture){
    this.strands=budget<1800?36:budget<5000?60:96
    this.limit=budget<1800?5:budget<5000?6:cap
    const g=new T.InstancedBufferGeometry(),verts:number[]=[],tri:number[]=[]
    for(let i=0;i<=5;i++){
      verts.push(-1,i/5,0,1,i/5,0)
      const k=i*2
      if(i)tri.push(k-2,k-1,k,k,k-1,k+1)
    }
    g.setIndex(tri)
    g.setAttribute('position',new T.Float32BufferAttribute(verts,3))
    const lane=()=>new T.InstancedBufferAttribute(new Float32Array(4*cap),4,false,this.strands).setUsage(T.DynamicDrawUsage)
    this.roots=lane();this.motion=lane()
    g.setAttribute('root76',this.roots);g.setAttribute('flow76',this.motion)
    const m=new T.ShaderMaterial({
      uniforms:{wake76:this.wake,foam80:{value:foam}},side:T.DoubleSide,forceSinglePass:true,
      transparent:true,depthWrite:false,
      vertexShader:`
        uniform vec4 wake76;
        attribute vec4 root76,flow76;
        varying vec4 jet76;
        void main(){
          float t=position.y;
          float strand=mod(float(gl_InstanceID),${this.strands}.);
          float seed=strand+root76.w*1.737;
          vec3 rnd=fract(vec3(.75487767,.56984029,.43819)*seed+vec3(.07,.53,.42));
          float side=mod(strand,2.)*2.-1.;
          bool core=mod(strand,6.)>=4.;
          float v=flow76.z;
          float k=flow76.w;
          float pulse=sin(wake76.x*(14.+rnd.z*7.)+seed*3.1-t*6.);
          float drag=t*(1.6+3.8*rnd.x)*(.4+.6*v);
          // Separate the low sheets of displaced water from the fine
          // droplets entrained by the diffuser and the tyre shoulders.
          float flank=rnd.y-.32;
          float spread=(core?.31:.81)+(.23*rnd.z-.115)
            +drag*(flank*(core?.31:.48)+.043*pulse*v);
          float loft=core?.205:.107;
          float height=.068+(.071+.21*rnd.y)*sqrt(t)+drag*(loft+rnd.z*.39+.046*pulse)*v;
          height-=.026*drag*drag;
          vec2 xz=root76.xz-flow76.xy*(1.91+drag)
                   +vec2(-flow76.y,flow76.x)*(spread*side)+wake76.yz*t*t;
          vec3 world=vec3(xz.x,root76.y+height,xz.y);
          vec3 eye=(viewMatrix*vec4(world,1.)).xyz;
          // Face the streak cross section towards the camera, with no twist.
          vec2 horizontal=-flow76.xy+vec2(-flow76.y,flow76.x)*(side*flank*.41);
          vec3 tangent=mat3(viewMatrix)*vec3(horizontal.x,(loft+.39*rnd.z)*v-.052*drag,horizontal.y);
          vec2 axis=normalize(vec2(-tangent.y,tangent.x)+vec2(.0001));
          float width=(.033+.042*rnd.x+drag*(.046+.083*rnd.y))*(.46+.54*k);
          eye.xy+=axis*position.x*width;
          gl_Position=projectionMatrix*vec4(eye,1.);
          float opacity=k*(.7+.3*pulse)*smoothstep(.85,3.8,-eye.z);
          jet76=vec4(position.xy,opacity,seed);
        }`,
      fragmentShader:`
        uniform sampler2D foam80;
        varying vec4 jet76;
        uniform vec4 wake76;
        void main(){
          float x=jet76.x,t=jet76.y;
          vec2 flow=vec2(.123*x+.43*jet76.w,t*.81-wake76.x*1.67);
          float froth=texture2D(foam80,flow).r;
          float body=clamp(1.24-x*x*1.14+(froth-.56)*1.8,0.,1.);
          float alpha=body*(1.-x*x)*smoothstep(.0,.075,t)*(1.-smoothstep(.23,1.,t));
          alpha*=jet76.z*froth*${(17.1/this.strands).toFixed(4)};
          gl_FragColor=vec4(vec3(.75,.81,.87)*wake76.w,alpha);
          #include <colorspace_fragment>
        }`
    })
    this.mesh=new T.Mesh(g,m)
    this.mesh.visible=false
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=4
    this.mesh.name='tyre_jets'
  }
  update(e:Float32Array,n:number,cam:T.Vector3,dt:number,wind:ArrayLike<number>,storm:number,brightness:number,fx:number){
    let count=0
    const limit=fx>=3?0:fx>=2?2:this.limit
    this.wake.value.set(this.wake.value.x+dt,wind[0]*.032,wind[2]*.032,brightness)
    for(let i=0;i<n&&limit;i++){
      const o=i*8
      if(e[o+6]<12 || e[o+7]<.04)continue
      const d=(e[o+1]-cam.x)**2+(e[o+3]-cam.z)**2
      if(d>45*45 || (count===limit && d>=this.rank[limit-1]))continue
      let j=Math.min(count,limit-1)
      while(j>0 && d<this.rank[j-1]){
        this.order[j]=this.order[j-1];this.rank[j]=this.rank[j-1];j--
      }
      this.order[j]=i;this.rank[j]=d;count=Math.min(limit,count+1)
    }
    this.mesh.visible=count>0
    this.mesh.geometry.instanceCount=this.strands*count
    if(!count)return
    for(let i=0;i<count;i++){
      const o=8*this.order[i],v=T.MathUtils.smoothstep(e[o+6],12,72)
      const film=Math.min(1,Math.sqrt(e[o+7]*.59))
      const weight=(1-T.MathUtils.smoothstep(this.rank[i],625,2025))*film*(.65+.5*storm)*Math.sqrt(v)
      this.roots.setXYZW(i,e[o+1],e[o+2],e[o+3],e[o])
      this.motion.setXYZW(i,e[o+4],e[o+5],v,weight)
    }
    this.roots.needsUpdate=this.motion.needsUpdate=true
  }
  clear(){this.mesh.visible=false;this.mesh.geometry.instanceCount=0;this.wake.value.x=0}
  dispose(){this.mesh.geometry.dispose();this.mesh.material.dispose()}
}
