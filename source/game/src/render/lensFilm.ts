// In-camera refraction belongs after temporal accumulation. The HUD is a
// separate DOM layer. The mobile resolve uses a single drop population.
export const lensFilm=/* glsl */ `
uniform vec4 uLens76; // seconds, supply, airflow, magnification
vec3 seed76(vec2 cell){
  vec3 p=fract(cell.xyx*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yxz+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}
vec3 glass76(vec3 c,vec2 uv,vec2 px,float density){
  vec2 aspect=vec2(px.y/px.x,1.);
  vec2 coord=(uv-.5)*aspect*density;
  vec2 cell=floor(coord);
  vec3 random=seed76(cell);
  // Smaller beads remain pinned, larger ones run outwards at high speed.
  float cycle=uLens76.x*(.27+random.y*.48)+random.z;
  float age=fract(cycle);
  vec3 phase=seed76(cell+vec2(23.19,7.36)+floor(cycle)*vec2(13.,47.));
  float air=uLens76.z;
  float run=smoothstep(.22,.96,age)*air*phase.y;
  vec2 centre=.21+.57*phase.xy+vec2(.13*(uv.x-.5),.17)*run;
  centre.y-=age*.078*(1.-air);
  float radius=mix(.035,.18,random.x*random.x)*uLens76.w;
  vec2 q=(fract(coord)-centre)/radius;
  q.y/=1.+.54*run;
  q.x+=q.y*(random.y-.5)*.24;
  q.x*=1.+.14*clamp(q.y,-1.,1.)*run;
  float r2=dot(q,q);
  float mask=smoothstep(.0,.11,age)*(1.-smoothstep(.66,1.,age));
  float shelter=.48+.52*smoothstep(.05,.42,length((uv-.5)*aspect));
  mask*=smoothstep(phase.z,phase.z+.12,uLens76.y*shelter);
  float aa=clamp(px.y*density/radius,.06,.64);
  mask*=1.-smoothstep(1.-aa,1.+aa,r2);
  if(mask<.004)return c;
  vec2 offset=q*(.038-.012*r2)/aspect*uLens76.w;
  vec3 bent=read58(clamp(uv-offset,px,1.-px),c);
  float rim=smoothstep(.48,1.,r2);
  vec2 spec=q-vec2(-.24,.50);
  float glint=exp2(-dot(spec,spec)*19.);
  // Keep the drop transparent in shadow and tint the rim with the scene.
  vec3 drop=mix(c,bent,.79)*(1.-.39*rim)+vec3(.48,.53,.58)*glint;
  return mix(c,drop,.79*mask);
}
`
