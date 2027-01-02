// Cosine-weighted ambient visibility and first directional moment on the
// static body shell. Do not imprint the driver, rolling wheels or DRS.
#include <embree4/rtcore.h>
#include <vector>
#include <array>
#include <algorithm>
#include <cmath>
#include <iostream>
using namespace std;
struct Vec {
  float x,y,z;
  Vec operator+(Vec b)const{return {x+b.x,y+b.y,z+b.z};}
  Vec operator*(float t)const{return {x*t,y*t,z*t};}
};
Vec cross(Vec a,Vec b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
Vec unit(Vec a){return a*(1/sqrtf(max(1.e-12f,a.x*a.x+a.y*a.y+a.z*a.z)));}
struct Vtx {Vec p,n;};
int main(){
  unsigned sizes[2];
  cin.read((char*)sizes,sizeof(sizes));
  vector<Vtx> v(sizes[0]);
  vector<unsigned> ix(sizes[1]);
  cin.read((char*)v.data(),v.size()*sizeof(Vtx));
  cin.read((char*)ix.data(),ix.size()*4);
  if(!cin || ix.size()%3)return 1;
  RTCDevice device=rtcNewDevice("threads=2");
  RTCScene scene=rtcNewScene(device);
  RTCGeometry g=rtcNewGeometry(device,RTC_GEOMETRY_TYPE_TRIANGLE);
  rtcSetSharedGeometryBuffer(g,RTC_BUFFER_TYPE_VERTEX,0,RTC_FORMAT_FLOAT3,v.data(),0,sizeof(Vtx),v.size());
  rtcSetSharedGeometryBuffer(g,RTC_BUFFER_TYPE_INDEX,0,RTC_FORMAT_UINT3,ix.data(),0,12,ix.size()/3);
  rtcCommitGeometry(g);rtcAttachGeometry(scene,g);rtcReleaseGeometry(g);rtcCommitScene(scene);
  if(rtcGetDeviceError(device)!=RTC_ERROR_NONE)return 2;
  vector<array<float,4>> result(v.size());
  #pragma omp parallel for schedule(dynamic,64)
  for(int i=0;i<int(v.size());i++){
    Vec n=v[i].n,t=unit(cross(n,fabs(n.y)<.9f?Vec{0,1,0}:Vec{1,0,0})),b=cross(n,t);
    Vec o=v[i].p+n*.0025f;
    Vec bent={0,0,0};
    float visibility=0;
    for(int j=0;j<96;j++){
      float r=sqrtf((j+.5f)/96),a=j*2.39996323f;
      Vec d=t*(r*cosf(a))+b*(r*sinf(a))+n*sqrtf(1-r*r);
      RTCRayHit q{};
      q.hit.geomID=RTC_INVALID_GEOMETRY_ID;
      q.ray.org_x=o.x;q.ray.org_y=o.y;q.ray.org_z=o.z;
      q.ray.dir_x=d.x;q.ray.dir_y=d.y;q.ray.dir_z=d.z;
      q.ray.tnear=.003f;q.ray.tfar=.82f;q.ray.mask=~0u;
      rtcIntersect1(scene,&q);
      float open=min(1.f,q.ray.tfar/.82f);
      open=2*open-open*open;
      visibility+=open;
      bent=bent+d*open;
    }
    bent=unit(bent+n*1.25f);
    result[i]={bent.x,bent.y,bent.z,visibility/96};
  }
  cout.write((char*)result.data(),result.size()*16);
  rtcReleaseScene(scene);rtcReleaseDevice(device);
}
