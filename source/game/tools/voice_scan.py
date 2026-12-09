import numpy as np, subprocess, sys
from scipy.signal import stft
def load(f, sr=16000):
    raw = subprocess.run(['ffmpeg','-v','error','-i',f,'-ac','1','-ar',str(sr),'-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(raw, np.float32), sr
def scan(f, win=1.0):
    x, sr = load(f)
    fr, t, Z = stft(x, sr, nperseg=1024, noverlap=768)
    P = np.abs(Z)**2
    band = (fr > 300) & (fr < 3400)
    # spectral flux in speech band: speech = rapidly changing formants; engine = steady comb
    S = np.log(P[band] + 1e-10)
    flux = np.r_[0, np.mean(np.abs(np.diff(S, axis=1)), axis=0)]
    env = np.log(P[band].sum(0) + 1e-10)
    hop = t[1]-t[0]; n = int(win/hop)
    out = []
    for i in range(0, len(t)-n, n//2):
        e = env[i:i+n]; e = e - e.mean()
        sp = np.abs(np.fft.rfft(e * np.hanning(len(e))))**2; fm = np.fft.rfftfreq(len(e), hop)
        mod = sp[(fm>2)&(fm<8)].sum() / (sp[(fm>0.5)].sum()+1e-9)
        out.append((t[i], flux[i:i+n].mean(), mod))
    return out
for f in sys.argv[1:]:
    o = scan(f)
    fl = np.array([x[1] for x in o]); md = np.array([x[2] for x in o])
    print(f, 'flux moy %.3f max %.3f | mod moy %.3f max %.3f' % (fl.mean(), fl.max(), md.mean(), md.max()))
    if '-v' in sys.argv[0:1] or f.endswith('.mp3'):
        thr = np.percentile(fl, 50) * 1.25
        hot = [(round(a,1), round(b,3), round(c,2)) for a,b,c in o if b > thr and c > 0.45]
        print('  segments suspects', hot[:40])
