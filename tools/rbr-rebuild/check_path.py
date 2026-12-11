import json, numpy as np, sys
from scipy.spatial import cKDTree
sys.path.insert(0,'/workspace/f1-game/wt_rbr/tools/rbr-rebuild'); from surf import load
def analyse(c, verbose=False):
    d,T,H=load(c); N,ND=d['N'],d['ND']; D0,DS=d['D0'],d['DSTEP']
    cx,cz=np.array(d['cx']),np.array(d['cz']); kd=cKDTree(np.c_[cx,cz])
    tx=np.roll(cx,-2)-np.roll(cx,2); tz=np.roll(cz,-2)-np.roll(cz,2); n=np.hypot(tx,tz); tx/=n; tz/=n
    P=json.load(open(f'/workspace/f1-game/rbr9/site/{c}/pitlane.json')); x,z=np.array(P['x']),np.array(P['z'])
    out=[]
    for lane,off in (('fast',0),('work',2.7)):
        px,pz=x.copy(),z.copy()
        if off:
            # côté garages : opposé à la ligne centrale
            _,ii=kd.query(np.c_[x,z]); ux,uz=x-cx[ii],z-cz[ii]; ul=np.hypot(ux,uz)+1e-9; px=x+ux/ul*off; pz=z+uz/ul*off
        _,ii=kd.query(np.c_[px,pz])
        dd=(px-cx[ii])*(-tz[ii])+(pz-cz[ii])*tx[ii]
        j=np.round((dd-D0)/DS).astype(int); inside=(j>=0)&(j<ND)
        t=np.where(inside,T[ii,np.clip(j,0,ND-1)],255)
        bad=[(k,int(t[k]),round(float(dd[k]),1),int(ii[k])) for k in range(len(t)) if t[k] in (0,7)]
        out.append((lane,len(t),len(bad),bad[:8]))
    return out
if __name__=='__main__':
    for c in sys.argv[1:]:
        for lane,n,nb,b in analyse(c): print(c,lane,n,'bad',nb,b)
