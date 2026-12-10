# Reconstruit des boucles Honda sans la voix (108–114,5 s de honda_pu.mp3) : suivi du régime (fréquence d'allumage V6),
# choix d'un passage propre au bon régime et à la bonne charge, varispeed à hauteur constante, fondu de boucle 120 ms, RMS 0,12.
import numpy as np, subprocess, sys, json
from scipy.signal import stft
SR = 48000
def load(f):
    raw = subprocess.run(['ffmpeg','-v','error','-i',f,'-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)
x = load('/workspace/w11/source/assets-raw/audio/honda_pu.mp3')
HOP = 480
fr, t, Z = stft(x, SR, nperseg=8192, noverlap=8192-HOP); P = np.abs(Z)
# régime : rpm = 20 × fréquence d'allumage (V6 4 temps : 3 allumages par tour) ; produit harmonique (×1, ×2, ×3) sur 230–830 Hz
cand = np.arange(175, 325, 0.5)   # ordre 1,5 (rpm/40) : moins d'une octave entre 7 000 et 13 000 tr/min, pas d'erreur d'octave
def hps(col):
    s = np.zeros_like(cand)
    for h in range(1, 9): s += np.log(np.interp(cand * h, fr, col) + 1e-9)
    return s
rpm = np.array([cand[np.argmax(hps(P[:, i]))] * 40 for i in range(P.shape[1])])
# lissage médian
from scipy.ndimage import median_filter
rpm = median_filter(rpm, 15)
from scipy.signal import savgol_filter
rpm = savgol_filter(rpm, 61, 2)   # ≈ 0,6 s : la boucle garde le grain, pas les erreurs du suivi
rms = np.sqrt(np.convolve(x**2, np.ones(HOP*5)/(HOP*5), 'same'))[::HOP][:len(rpm)]
db = 20*np.log10(rms + 1e-9)
n_ = min(len(db), len(rpm), len(t)); db = db[:n_]; rpm = rpm[:n_]; t = t[:n_]
BAD = [(107.0, 115.5), (116.3, 1e9)]   # voix + silence final
def clean(a, b): return all(b < s or a > e for s, e in BAD)
# niveau « pleine charge » par tranche de régime (80e centile) : un lever de pied est nettement plus bas
bins = np.arange(6000, 14000, 500); ref = {}
for b0 in bins:
    m = (rpm >= b0) & (rpm < b0 + 500) & np.array([clean(tt, tt) for tt in t])
    ref[b0] = np.percentile(db[m], 80) if m.sum() > 20 else -10
def onlvl(r): return ref.get(int(r // 500 * 500), -10)
def best(target, load, dur=1.6):
    out = []
    span = int(dur * 1.12 / (HOP/SR))
    for i in range(0, len(rpm) - span, 4):
        seg = rpm[i:i+span]; ta, tb = t[i], t[i+span]
        if not clean(ta, tb): continue
        m = np.median(seg)
        if abs(m/target - 1) > 0.1: continue
        stab = np.std(np.diff(seg)) + np.std(seg)/m*2000
        slope = (seg[-1] - seg[0]) / (tb - ta)
        lvl = np.median(db[i:i+span])
        if load == 'off' and (slope > -400 or lvl > onlvl(m) - 4): continue        # lever de pied : régime qui chute, niveau ≥ 4 dB sous la pleine charge
        if load == 'on' and (slope < 0 or lvl < onlvl(m) - 2): continue
        out.append((stab - (lvl if load == 'on' else -lvl) * 0.5, ta, tb, m, slope, lvl))
    out.sort()
    return out[:5]
def render(ta, target, dur=1.6, xf=0.12):
    # varispeed : taux de lecture = cible / régime instantané (hauteur constante)
    n_out = int((dur + xf) * SR); y = np.zeros(n_out); tau = ta * SR
    for n in range(n_out):
        k = min(len(rpm)-1, int(tau / HOP)); r = target / max(3000, rpm[k])
        i0 = int(tau); f = tau - i0; y[n] = x[i0]*(1-f) + x[i0+1]*f; tau += r
    L = int(dur*SR); X = int(xf*SR); loop = y[:L].copy()
    w = np.sin(np.linspace(0, np.pi/2, X))
    loop[:X] = loop[:X]*w + y[L:L+X]*np.cos(np.linspace(0, np.pi/2, X))   # la fin enchaîne sur le début
    loop *= 0.12 / (np.sqrt(np.mean(loop**2)) + 1e-9)
    return loop, tau / SR
res = {}
for sid, target, load in [('off_09500', 9500, 'off'), ('on_09000', 9000, 'on')]:
    b = best(target, load)
    print(sid, [(round(s,1), round(a,2), round(m), round(sl), round(l,1)) for s,a,_,m,sl,l in b])
    if not b: continue
    _, ta, tb, m, sl, l = b[0]
    loop, tend = render(ta, target)
    import wave
    wv = f'/workspace/w11-work/honda_{sid}_new.wav'
    with wave.open(wv, 'wb') as W: W.setnchannels(1); W.setsampwidth(2); W.setframerate(SR); W.writeframes((np.clip(loop, -1, 1)*32767).astype('<i2').tobytes())
    res[sid] = {'src_t': round(ta, 2), 'src_end': round(tend, 2), 'rpm_src': round(m), 'wav': wv}
print(json.dumps(res))
json.dump(res, open('/workspace/w11-work/honda_rebuild.json','w'))
