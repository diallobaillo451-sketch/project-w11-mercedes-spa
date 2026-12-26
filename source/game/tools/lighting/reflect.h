// Orthogonal cross sections of the actual surroundings, anchored in track
// metres. RGB = sqrt(linear reflected radiance / 2), alpha = covered samples.
// Four gutter texels on each side hold a low-pass lateral parallax distance.
template<class Point>
void bakeSides(const string& file,Point centre,int N,const vector<V>& lamps,bool night){
  constexpr int length=4096,width=128;
  vector<byte_t> data(width*length*4);
  vector<float> radius(length*2);
  #pragma omp parallel for schedule(dynamic)
  for(int j=0;j<length;j++){
    float s=(j+.5f)/length;
    V o=centre(s)+V{0,.32f,0},f=unit(centre(s+1.f/N)-centre(s-1.f/N));
    vector<V> nearby;
    for(V p:lamps)if(dot(p-o,p-o)<100*100)nearby.push_back(p);
    for(int side=0;side<2;side++){
      V right=unit({-f.z,0,f.x})*(side?1:-1);
      Hit h;
      float sum=0;
      for(float y:{.65f,1.1f,2.1f,3.8f}){
        float dist=trace(o+V{0,y,0},right,42,h)?h.t:29.f;
        sum+=clamp(dist,7.f,33.f);
      }
      radius[j*2+side]=sum*.25f;
      for(int i=4;i<64;i++){
        V color;
        float coverage=0;
        for(int sub=0;sub<4;sub++){
          float a=(i-4+.25f+.5f*(sub%2))*.022f;
          V d=right*cosf(a)+V{0,sinf(a),0};
          if(!trace(o+f*((sub/2-.5f)*.55f),d,128,h))continue;
          V incident={.50f,.56f,.64f};
          if(night){
            V p=o+d*h.t;
            incident=V{.19f,.24f,.32f};
            for(V lamp:nearby){
              V l=lamp-p;
              float light=max(0.f,dot(h.n,unit(l)))*150/max(60.f,dot(l,l));
              incident=incident+V{.96f,.91f,.83f}*light;
            }
          }
          color=color+h.col*incident+h.emit;
          coverage+=1;
        }
        byte_t* dst=&data[((j*width)+64*side+i)*4];
        color=color*(.5f/max(1.f,coverage));
        dst[0]=pack(sqrtf(color.x));dst[1]=pack(sqrtf(color.y));dst[2]=pack(sqrtf(color.z));dst[3]=pack(coverage*.25f);
      }
    }
  }
  for(int j=0;j<length;j++)for(int side=0;side<2;side++){
    float sum=0;
    for(int k=-12;k<=12;k++)sum+=radius[((j+k+length)%length)*2+side]*(13-abs(k));
    for(int i=0;i<4;i++){
      byte_t *dst=&data[(j*width+64*side+i)*4];
      dst[0]=dst[1]=dst[2]=pack(sum/(169*36.f));dst[3]=255;
    }
  }
  ofstream(file+".sides",ios::binary).write((char*)data.data(),data.size());
}
