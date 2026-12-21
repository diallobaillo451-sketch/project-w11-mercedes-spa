"""Generate visibility masks after check-seats.mjs. Run from source/game."""
import json,base64,os,glob,re,sys
import numpy as np
from scipy.spatial import cKDTree
out={}
for f in sorted(glob.glob(sys.argv[1]+'/*.json')):
 d=json.load(open(f))
 if 'hit' not in d:continue
 key=os.path.basename(f)[:-5]
 if key=='spa':
  # The Spa main stand's exported points are on the seat, about 40 cm
  # above the tread. Move the feet to the measured support in centimetres.
  dy=np.array(d['dy'])
  main=np.array([h.endswith('|main-gstand.001') for h in d['hit']])
  supported=np.array([bool(re.search('seat1|raidillon-grandstand|main-gstand',h)) for h in d['hit']])
  keep=supported&((np.abs(dy)<.14)|(main&(dy<0)&(dy>-.5)))
  offsets=np.where(keep,np.rint(dy*100),0).astype(np.int8)
  out[key]=[len(keep),base64.b64encode(np.packbits(keep,bitorder='little')).decode(),base64.b64encode(offsets).decode()]
  print(key,len(dy),keep.sum())
  continue
 a=np.fromfile(d['tr']+'crowd.bin','<f',offset=4).reshape(-1,4)
 # Test for a coherent inclined bank of seats, independent of exported facing yaw.
 mat=np.array([h.split('|')[-1] for h in d['hit']])
 order=cKDTree(a[:,:3]).query(a[:,:3],k=44)[1]
 x,y,z,t=(a[order]-a[:,None,:]).transpose(2,0,1)
 dot=lambda a,b:(a*b).sum(1)
 xx,zz,xz,xy,yz=dot(x,x),dot(z,z),dot(x,z),dot(x,y),dot(y,z)
 det=np.maximum(xx*zz-xz*xz,1e-5)
 u=(xy*zz-yz*xz)/det
 v=(yz*xx-xy*xz)/det
 slope=np.hypot(u,v)
 rise=u[:,None]*x+v[:,None]*z
 err=np.sqrt(((rise-y)**2).mean(1))
 drum=(abs(y)<.055)&(abs(rise)<.12)
 same=drum.sum(1)
 bank=(slope>.18)&(slope<1.12)&(err<.16)&(same>=3)&(np.ptp(y,axis=1)>.55)&(xx+zz<1600)
 # Explicit seat meshes and manually authored terrace surfaces.
 known=np.array([bool(re.match('gstand|gr_seats|seats|openstand',m,re.I)) for m in mat])
 invalid=np.array([bool(re.search('grass|sand|asph|trees|barrie|house|paddock|gazebo|tent_|roof|wall[s_]|^none$',m,re.I)) for m in mat])
 if key=='redbull':invalid |= np.char.endswith(mat,'_39')
 if key=='marina':invalid |= mat=='11001Mtl_95'
 keep=(known|bank)&~invalid&(np.abs(d['dy'])<.14)
 print(key,len(a),keep.sum(), ' '.join(k+':'+str(np.sum(keep&(mat==k))) for k in sorted(set(mat)) if np.sum(keep&(mat==k))>300),flush=True)
 out[key]=[len(a),base64.b64encode(np.packbits(keep,bitorder='little')).decode()]
assert len(out)==17
json.dump(out,open('src/render/seatMasks.json','w'),indent=1)
