// Static lighting transfer. See bake.mjs for the glTF input and atlas packing.
#include <embree4/rtcore.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <vector>
#include <stdexcept>
using namespace std;
using byte_t=uint8_t;
constexpr float pi=3.14159265f;
struct V {
  float x=0,y=0,z=0;
  V operator+(V b) const {return {x+b.x,y+b.y,z+b.z};}
  V operator-(V b) const {return {x-b.x,y-b.y,z-b.z};}
  V operator*(float s) const {return {x*s,y*s,z*s};}
  V operator*(V s) const {return {x*s.x,y*s.y,z*s.z};}
};
float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
V unit(V a){return a*(1/sqrtf(max(1e-12f,dot(a,a))));}
struct Vertex {V p;float u,v;};
struct Material {V col,emit;unsigned map,cutout;};
struct Hit {float t;V n,col,emit;};
struct Pixel {
  V rgb;float coverage=0;
  Pixel operator+(Pixel p) const{return {rgb+p.rgb,coverage+p.coverage};}
  Pixel operator*(float w) const{return {rgb*w,coverage*w};}
};
using Image=array<byte_t,64*64*4>;
vector<Image> maps(1);
vector<Material> materials;
vector<Vertex> vertices;
vector<unsigned> indices,mt;
RTCScene scene;
float srgb[256];
byte_t pack(float x){return byte_t(clamp(x*255.f+.5f,0.f,255.f));}
template<class T> void get(ifstream &f,T *v,size_t n=1){
  if(!f.read((char*)v,sizeof(T)*n)) throw runtime_error("Scene truncated");
}
bool trace(V o,V d,float farT,Hit &out){
  RTCRayHit q{};
  q.ray.org_x=o.x;q.ray.org_y=o.y;q.ray.org_z=o.z;
  q.ray.dir_x=d.x;q.ray.dir_y=d.y;q.ray.dir_z=d.z;
  q.ray.tnear=.035f;q.ray.mask=~0u;
  // Imola has stacks of six near-coincident transparent tyre cards over the road.
  for(int tries=0;tries<32;++tries){
    q.ray.tfar=farT;q.hit.geomID=RTC_INVALID_GEOMETRY_ID;
    rtcIntersect1(scene,&q);
    if(q.hit.geomID==RTC_INVALID_GEOMETRY_ID) return false;
    const unsigned i=q.hit.primID;
    const auto &m=materials[mt[i]];
    V rgb=m.col;
    if(m.map){
      const auto &a=vertices[indices[i*3]],&b=vertices[indices[i*3+1]],&c=vertices[indices[i*3+2]];
      float u=q.hit.u,v=q.hit.v,w=1-u-v;
      int x=int(floorf(64*(a.u*w+b.u*u+c.u*v)))&63;
      int y=int(floorf(64*(a.v*w+b.v*u+c.v*v)))&63;
      auto p=&maps[m.map][(y*64+x)*4];
      if(m.cutout && p[3]<100){q.ray.tnear=nextafterf(q.ray.tfar,farT);continue;}
      rgb=rgb*V{srgb[p[0]],srgb[p[1]],srgb[p[2]]};
    }
    V n=unit({q.hit.Ng_x,q.hit.Ng_y,q.hit.Ng_z});
    out={q.ray.tfar,dot(n,d)>0?n*(-1):n,rgb,m.emit};
    return true;
  }
  return false;
}
#include "volume.h"
#include "reflect.h"
int main(int argc,char **argv){
  if(argc!=2 && argc!=3) return 1;
  string file=argv[1];
  ifstream f(file,ios::binary);
  unsigned header[4];get(f,header,4);
  const int N=header[0],probes=header[1];
  bool night=header[3];
  float elev;get(f,&elev);elev*=pi/180;
  const float az=215*pi/180;
  V sun={sinf(az)*cosf(elev),sinf(elev),cosf(az)*cosf(elev)};
  vector<V> lamps(header[2]);get(f,lamps.data(),lamps.size());
  vector<float> x(N),y(N),z(N);
  get(f,x.data(),N);get(f,y.data(),N);get(f,z.data(),N);
  auto centre=[&](float t){
    t=(t-floorf(t))*N;int i=int(t)%N,j=(i+1)%N;float u=t-floorf(t);
    return V{x[i],y[i],z[i]}*(1-u)+V{x[j],y[j],z[j]}*u;
  };
  for(int i=0;i<256;++i) srgb[i]=powf(i/255.f,2.2f);
  for(;;){
    unsigned n;get(f,&n);if(!n)break;
    unsigned count,slot,add,cutout;
    get(f,&count);get(f,&slot);get(f,&add);get(f,&cutout);
    if(add){maps.emplace_back();get(f,&maps.back());}
    if(slot>=maps.size() || count%3) throw runtime_error("Invalid mesh");
    Material m;m.map=slot;m.cutout=cutout;get(f,&m.col);get(f,&m.emit);
    mt.insert(mt.end(),count/3,materials.size());materials.push_back(m);
    unsigned base=vertices.size(),start=indices.size();
    vertices.resize(base+n);get(f,vertices.data()+base,n);
    indices.resize(start+count);get(f,indices.data()+start,count);
    for(size_t k=start;k<indices.size();++k)indices[k]+=base;
  }
  RTCDevice device=rtcNewDevice("threads=2");
  scene=rtcNewScene(device);
  auto g=rtcNewGeometry(device,RTC_GEOMETRY_TYPE_TRIANGLE);
  rtcSetSharedGeometryBuffer(g,RTC_BUFFER_TYPE_VERTEX,0,RTC_FORMAT_FLOAT3,vertices.data(),0,sizeof(Vertex),vertices.size());
  rtcSetSharedGeometryBuffer(g,RTC_BUFFER_TYPE_INDEX,0,RTC_FORMAT_UINT3,indices.data(),0,12,indices.size()/3);
  rtcCommitGeometry(g);rtcAttachGeometry(scene,g);rtcReleaseGeometry(g);rtcCommitScene(scene);
  if(rtcGetDeviceError(device)!=RTC_ERROR_NONE)throw runtime_error("BVH failed");
  cerr<<indices.size()/3<<" triangles"<<endl;
  if(argc==3 && string(argv[2])=="--sides"){
    bakeSides(file,centre,N,lamps,night);
    rtcReleaseScene(scene);rtcReleaseDevice(device);
    return 0;
  }
  if(argc==3 && string(argv[2])=="--volume"){
    bakeVolume(file,x,y,z,lamps,sun,night);
    rtcReleaseScene(scene);rtcReleaseDevice(device);
    return 0;
  }
  constexpr int W=96,H=48,cols=16,width=cols*98;
  vector<byte_t> atlas(width*76*((probes+cols-1)/cols)*4);
  #pragma omp parallel for schedule(dynamic)
  for(int k=0;k<probes;++k){
    V o=centre(float(k)/probes)+V{0,.97f,0};
    vector<V> local;
    for(V p:lamps) if(dot(p-o,p-o)<100*100)local.push_back(p);
    vector<Pixel> pano(W*H);
    for(int j=0;j<H;++j)for(int i=0;i<W;++i){
      Pixel sum;
      for(int sy=0;sy<2;++sy)for(int sx=0;sx<2;++sx){
        float a=((i+.25f+.5f*sx)/W-.5f)*2*pi,b=((j+.25f+.5f*sy)/H-.5f)*pi;
        V d={cosf(b)*cosf(a),sinf(b),cosf(b)*sinf(a)};
        Hit h,shadow;
        if(!trace(o,d,320,h))continue;
        V p=o+d*h.t+h.n*.08f;
        V light=V{.52f,.59f,.69f}*(.65f+.35f*h.n.y);
        if(night) {
          light=V{.13f,.16f,.22f};
          for(V lamp:local) {
            V l=lamp-p;
            float e=max(0.f,dot(h.n,unit(l)))*165/max(36.f,dot(l,l));
            light=light+V{1.f,.92f,.77f}*min(1.6f,e);
          }
        } else if(dot(h.n,sun)>0 && !trace(p,sun,150,shadow))
          light=light+V{1.f,.93f,.81f}*dot(h.n,sun);
        V color=h.col*light+h.emit;
        float coverage=min(1.f,(320-h.t)/80);
        sum=sum+Pixel{color*coverage,coverage}*.25f;
      }
      pano[j*W+i]=sum;
    }
    // Prefilter in linear space before encoding. The two coarse levels have
    // independent gutters so adjacent sectors cannot leak into the sample.
    for(int level=0;level<3;++level){
      const int s=1<<level,w=W/s,h=H/s;
      const int x0=k%cols*98+(level==2?50:0),y0=k/cols*76+(level?50:0);
      for(int v=-1;v<=h;++v)for(int u=-1;u<=w;++u){
        int i=((u+w)%w)*s,j=clamp(v,0,h-1)*s;
        Pixel sum;float total=0;
        int pad=level==0?0:level==1?2:6;
        for(int dy=-pad;dy<s+pad;++dy)for(int dx=-pad;dx<s+pad;++dx){
          float weight=float(min(dx+pad+1,s+pad-dx)*min(dy+pad+1,s+pad-dy));
          sum=sum+pano[clamp(j+dy,0,H-1)*W+(i+dx+W)%W]*weight;
          total+=weight;
        }
        V rgb=sum.rgb*(1/max(.0001f,sum.coverage));
        byte_t *dst=&atlas[((y0+v+1)*width+x0+u+1)*4];
        dst[0]=pack(sqrtf(rgb.x*.5f));dst[1]=pack(sqrtf(rgb.y*.5f));dst[2]=pack(sqrtf(rgb.z*.5f));dst[3]=pack(sum.coverage/total);
      }
    }
  }
  ofstream(file+".rgba",ios::binary).write((char*)atlas.data(),atlas.size());
  // Surface transfer: diffuse sky visibility, direct sun and short-range contact.
  vector<byte_t> vis(4096*64*3);
  #pragma omp parallel for schedule(dynamic,32)
  for(int j=0;j<4096;++j) {
    float t=(j+.5f)/4096;
    V c=centre(t),dir=unit(centre(t+1.f/N)-centre(t-1.f/N)),right=unit({-dir.z,0,dir.x});
    for(int i=0;i<64;++i) {
      V o=c+right*((i-31.5f)*.375f);
      Hit h;
      if(trace(o+V{0,2.5f,0},{0,-1,0},5,h) && h.n.y>.65f) o.y+=2.5f-h.t;
      o.y+=.13f;
      float sunVis=1,sky=1,contact=1;
      for(int r=0;r<16;++r) {
        float rad=sqrtf((r+.5f)/16),a=2.399963f*r;
        V d={cosf(a)*rad,sqrtf(1-rad*rad),sinf(a)*rad};
        if(trace(o,d,75,h)){
          sky-=min(1.f,(75-h.t)/25)/16;
          contact-=max(0.f,1-h.t/4)/16;
        }
        if(!night && r<4 && trace(o+right*((r%2-.5f)*.19f)+dir*((r/2-.5f)*.53f),sun,250,h))sunVis-=.25f;
      }
      auto dst=&vis[(j*64+i)*3];
      dst[0]=pack(sky);dst[1]=pack(sunVis);dst[2]=pack(contact);
    }
  }
  ofstream(file+".vis",ios::binary).write((char*)vis.data(),vis.size());
  rtcReleaseScene(scene);rtcReleaseDevice(device);
}
