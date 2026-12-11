import json, numpy as np, sys
def load(c):
    d=json.load(open(f'/workspace/f1-game/rbr9/site/{c}/surface.json'))
    g=np.fromfile(f'/workspace/f1-game/rbr9/site/{c}/surface.bin',dtype='<u2')
    N,ND=d['N'],d['ND']; g=g[:N*ND].reshape(N,ND)
    return d, (g&7), ((g>>3).astype(np.int32)-4096)*0.01
if __name__=='__main__':
    c=sys.argv[1]; d,T,H=load(c); N,ND=d['N'],d['ND']
    print(c,N,ND,d['types'] if 'types' in d else '')
    ch='.#kpgGw|'  # 0 vide 1 asph 2 kerb 3 tapis 4 herbe 5 gravier 6 eau 7 mur
    a,b,st=[int(x) for x in sys.argv[2:5]]
    for i in range(a,b,st):
        i%=N
        print('%5d %5.1f %5.1f '%(i,d['wallL'][i],d['wallR'][i])+''.join(ch[t] for t in T[i,::2]))
