// Sparse world-space volume. One block covers 16 x 16 m, sampled on an
// absolute lattice so shared faces (also on slopes) get identical samples.
// The first 64 rows store the block lookup. No 3D textures on the client.
void bakeVolume(const string &file, const vector<float>& x,const vector<float>& y,
                const vector<float>& z,const vector<V>& lamps,V sun,bool night){
  struct Brick { int x,z,base=0;float best=1e9f; };
  constexpr int W=1024,columns=W/7;
  vector<Brick> grid(65536),active;
  for(size_t i=0;i<x.size();i++){
    int bx=floorf(x[i]/16),bz=floorf(z[i]/16);
    for(int u=bx-3;u<=bx+3;u++)for(int v=bz-3;v<=bz+3;v++){
      float dx=u*16+8-x[i], dz=v*16+8-z[i], dist=dx*dx+dz*dz;
      if(dist>48*48) continue;
      auto &b=grid[(u&255)+256*(v&255)];
      if(b.best<1e9f && (b.x!=u || b.z!=v))throw runtime_error("Volume index wrap");
      if(dist<b.best)b={u,v,int(floorf((y[i]-1.5f)/3)),dist};
    }
  }
  for(const Brick& b:grid) if(b.best<1e9f)active.push_back(b);
  int H=64+49*((active.size()+columns-1)/columns);
  if(H>2048)throw runtime_error("Light volume too large");
  vector<byte_t> atlas(W*H*4);
  #pragma omp parallel for schedule(dynamic)
  for(int id=0;id<int(active.size());id++){
    auto b=active[id];
    int col=id%columns,row=id/columns;
    auto header=&atlas[4*((b.x&255)+256*(b.z&255))];
    header[0]=col;header[1]=row;header[2]=b.base+128;header[3]=255;
    vector<V> nearby;
    for(V p:lamps){
      float dx=b.x*16+8-p.x,dz=b.z*16+8-p.z;
      if(dx*dx+dz*dz<64*64) nearby.push_back(p);
    }
    for(int k=0;k<7;k++)for(int j=0;j<7;j++)for(int i=0;i<7;i++){
      V o={(b.x*6+i)*(16.f/6),(b.base+k)*3.f+.75f,(b.z*6+j)*(16.f/6)};
      // Relocate a buried probe just over the hard surface. Don't pick up a roof.
      Hit h,shadow;
      if(trace(o+V{0,3.8f,0},{0,-1,0},4.18f,h) && h.n.y>.75f)
        o.y+=4.2f-h.t;
      V sum;float direct=0;
      constexpr int samples=20;
      for(int r=0;r<samples;r++){
        float y=1-2*(r+.5f)/samples,a=2.39996323f*r,rad=sqrtf(1-y*y);
        V d={cosf(a)*rad,y,sinf(a)*rad};
        // Isotropic incoming radiance. Sky and one diffuse bounce, sampled
        // in linear space. Near occluders contribute less sky to the return.
        if(!trace(o,d,55,h)){
          if(y>0) sum=sum+(night?V{.065f,.08f,.115f}:V{.84f,.94f,1.08f});
        }else{
          V p=o+d*h.t+h.n*.07f;
          float ny=.5f+.5f*h.n.y;
          V incident=night ? V{.21f,.245f,.31f} : V{.42f,.48f,.59f}*(.2f+.8f*ny);
          float cosine=dot(sun,h.n);
          if(!night && cosine>0 && !trace(p,sun,140,shadow))
            incident=incident+V{1.f,.91f,.8f}*cosine;
          sum=sum+h.col*incident+h.emit*.6f;
        }
        if(!night && r<4){
          V offset={(r%2-.5f)*1.1f,0,(r/2-.5f)*1.1f};
          if(!trace(o+offset,sun,180,h))direct+=.25f;
        }
      }
      sum=sum*(2.f/samples);
      if(night){
        V flood;
        for(V lamp:nearby){
          V d=lamp-o;
          float l2=dot(d,d);
          if(d.y<=0 || l2>=48*48)continue;
          float l=sqrtf(l2);
          if(l>1.3f && trace(o,unit(d),l-1.25f,h)) continue;
          float w=1-l2/(48*48);
          flood=flood+V{1.f,.96f,.9f}*(w*w*132/max(36.f,l2));
        }
        sum=sum+flood*(1.55f/(1.55f+flood.x));
        direct=1;
      }
      auto dst=&atlas[((64+row*49+k*7+j)*W+col*7+i)*4];
      auto encode=[](float x){return byte_t(clamp(roundf(sqrtf(max(0.f,x)*.5f)*63),0.f,63.f)*4);};
      dst[0]=encode(sum.x);dst[1]=encode(sum.y);dst[2]=encode(sum.z);
      dst[3]=max<byte_t>(1,pack(direct)); // transparent WebP may discard RGB
    }
  }
  ofstream(file+".volume",ios::binary).write((char*)atlas.data(),atlas.size());
  cerr<<active.size()<<" blocks / "<<active.size()*343<<" samples"<<endl;
}
