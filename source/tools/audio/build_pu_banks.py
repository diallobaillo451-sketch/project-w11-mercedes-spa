# Banques moteur Ferrari / Honda / Renault v2 (Doki) — construites uniquement depuis source/assets-raw/audio/<pu>_pu.mp3.
# Différences avec make_loops.py (v1) :
#  * suivi du régime par contraste harmonique (ordres k·f0, f0 = rpm/120) sur toute la bande 40 Hz–6 kHz ;
#    les trames peu harmoniques (radio, voix, commentaires, freinages, sous-virages au rupteur) sont exclues ;
#  * une boucle = UN segment continu du moteur (pas de collage de grains → plus de « vibrato » ni de saut de hauteur),
#    aplati à régime constant par varispeed à rapport variable (rapport limité à 0,86–1,16) ;
#  * nettoyage par masque en peigne verrouillé sur les harmoniques (trame par trame) : ce qui n'est pas moteur est
#    atténué de 12 dB — c'est ce qui supprime l'artefact « voix » de la banque Honda (la v1 contenait des trames de radio) ;
#  * longueur de boucle multiple exacte du cycle moteur (2 tours) → bouclage en phase, fondu 90 ms.
# Usage : python build_pu_banks.py <repo> [pu…]   (numpy, scipy, soundfile, ffmpeg)
import numpy as np, soundfile as sf, subprocess, json, sys, os
from scipy import signal as ss
from scipy.ndimage import median_filter, uniform_filter1d
REPO = sys.argv[1]; PUS = sys.argv[2:] or ['ferrari', 'honda', 'renault']
SR = 44100
# passages non-moteur repérés au spectrogramme (radio / voix / montage) : exclus même s'ils semblent harmoniques
EXCLUDE = {'honda': [(107.8, 114.6)]}
PLAN = [('on', R) for R in (7000, 8000, 9000, 9500, 10000, 10500, 11000, 11500, 12000, 12500)] + [('off', R) for R in (7500, 9500, 10500)]

def decode(p):
    w = '/tmp/_pu.wav'; subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', p, '-ac', '1', '-ar', str(SR), w], check=True)
    x, _ = sf.read(w); return x.astype(np.float64)

def contrast(logmag, df, f0s, fmax=6000.0):
    """score harmonique par trame pour chaque f0 candidat : moyenne(log|X| aux k·f0) − moyenne(log|X| aux (k+½)·f0)"""
    sc = np.zeros((logmag.shape[0], len(f0s)))
    nb = logmag.shape[1]
    for j, f0 in enumerate(f0s):
        k = np.arange(1, int(fmax / f0)); on = np.round(k * f0 / df).astype(int); off = np.round((k + 0.5) * f0 / df).astype(int)
        on = on[on < nb]; off = off[off < nb]
        sc[:, j] = logmag[:, on].mean(1) - logmag[:, off].mean(1)
    return sc

def track(x):
    nper, hop, nfft = 8192, 1024, 32768
    f, t, Z = ss.stft(x, SR, window='hann', nperseg=nper, noverlap=nper - hop, nfft=nfft, boundary=None, padded=False)
    L = np.log(np.abs(Z).T + 1e-7); df = f[1]
    # max local sur ±1 bin pour tolérer la résolution
    L = np.maximum(L, np.maximum(np.roll(L, 1, 1), np.roll(L, -1, 1)))
    f0s = np.arange(45.0, 140.0, 0.1); sc = contrast(L, df, f0s)
    j = sc.argmax(1); f0 = f0s[j]; conf = sc.max(1)
    rpm = median_filter(f0 * 120, 5)
    rms = np.sqrt(uniform_filter1d(x ** 2, hop)[np.clip((t * SR).astype(int), 0, len(x) - 1)])
    db = 20 * np.log10(rms + 1e-9)
    return t, rpm, conf, db

def comb_clean(y, R, floor_db=-12.0):
    """masque en peigne verrouillé sur k·f0 (f0 affiné trame par trame à ±3 %), traitement circulaire (boucle)"""
    n = len(y); yy = np.concatenate([y, y, y]); nper, hop = 4096, 512
    f, t, Z = ss.stft(yy, SR, window='hann', nperseg=nper, noverlap=nper - hop)
    A = np.abs(Z); L = np.log(A.T + 1e-7); df = f[1]
    f0c = R / 120; f0s = np.linspace(f0c * 0.97, f0c * 1.03, 31)
    sc = contrast(L, df, f0s, 5000); f0 = f0s[sc.argmax(1)]
    f0 = uniform_filter1d(f0, 9, mode='wrap')
    floor = 10 ** (floor_db / 20); M = np.full(A.shape, floor)
    for i in range(A.shape[1]):
        fr = f / f0[i]; d = np.abs(fr - np.round(fr)) * f0[i]          # distance (Hz) à l'harmonique la plus proche
        sig = max(0.06 * f0[i], 6.0); m = np.exp(-0.5 * (d / sig) ** 2)
        m[f < 35] = 0; m[f > 9000] = np.maximum(m[f > 9000], 0.6)       # air/haut du spectre : peu de voix, on garde la texture
        M[:, i] = np.maximum(floor, m)
    _, out = ss.istft(Z * M, SR, window='hann', nperseg=nper, noverlap=nper - hop)
    return out[n:2 * n]

def harmonicity(y, R):
    """part d'énergie 40 Hz–5 kHz à ±4 % d'une harmonique, f0 affiné trame par trame (mesure équitable entre banques)"""
    nper, hop = 8192, 2048; f, t, Z = ss.stft(np.tile(y, 2), SR, nperseg=nper, noverlap=nper - hop)
    P = np.abs(Z) ** 2; L = np.log(P.T + 1e-12); f0s = np.linspace(R / 120 * 0.94, R / 120 * 1.06, 61)
    f0 = f0s[contrast(L, f[1], f0s, 5000).argmax(1)]; band = (f > 40) & (f < 5000); tot = keep = 0
    for i in range(P.shape[1]):
        fr = f / f0[i]; near = np.abs(fr - np.round(fr)) < 0.04
        tot += P[band, i].sum(); keep += P[band & near, i].sum()
    return keep / tot

def runs(mask):
    out = []; i = 0; n = len(mask)
    while i < n:
        if mask[i]:
            j = i
            while j < n and mask[j]: j += 1
            out.append((i, j)); i = j
        else: i += 1
    return out

def build(pu):
    src = f'{REPO}/source/assets-raw/audio/{pu}_pu.mp3'; x = decode(src)
    cache = f'/tmp/trk_{pu}.npz'
    if os.path.exists(cache): d = np.load(cache); t, rpm, conf, db = d['t'], d['rpm'], d['conf'], d['db']
    else: t, rpm, conf, db = track(x); np.savez(cache, t=t, rpm=rpm, conf=conf, db=db)
    dt = t[1] - t[0]
    jump = np.abs(np.log(np.roll(rpm, -1) / rpm)) > 0.02; jump = jump | np.roll(jump, 1) | np.roll(jump, -1)
    slope = np.gradient(uniform_filter1d(rpm, 7)) / dt                 # rpm/s
    good = (conf > np.percentile(conf, 30)) & ~jump & (np.abs(slope) < 3000)
    good = median_filter(good.astype(np.uint8), 7).astype(bool) & good   # pas de trames isolées
    # enregistrements très compressés (niveau quasi constant) : la charge se lit sur la pente du régime
    # (pied dedans : régime qui monte ou tient ; lever de pied : régime qui chute en continu)
    offm = (conf > np.percentile(conf, 20)) & ~jump & (slope < -500) & (slope > -4000)
    offm = median_filter(offm.astype(np.uint8), 5).astype(bool) & offm
    stats = dict(frames=int(len(t)), harmonic_frames=int(good.sum()), excluded_s=round(float((~good).sum() * 1024 / SR), 1))
    print(pu, stats)
    outs = []; dirs = [f'{REPO}/source/game/public/audio/engine/{pu}/', f'{REPO}/public/audio/engine/{pu}/']
    old = {s['id'] for s in json.load(open(dirs[0] + 'engine-map.json'))['samples']}
    for a0, a1 in EXCLUDE.get(pu, []): good &= ~((t > a0) & (t < a1)); offm &= ~((t > a0) & (t < a1))
    onl = {}
    for load, R in PLAN:
        ratio = R / rpm; lo = 0.8 if R <= 9000 else 0.86
        ok = (good & (slope > -300) if load == 'on' else offm) & (ratio > lo) & (ratio < 1.16) & (db > -60)
        best = None
        for a, b in runs(ok):
            seg = slice(a, b); outdur = (b - a) * 1024 / SR / np.mean(ratio[seg])
            if outdur < (1.15 if load == 'on' else 0.46): continue
            score = np.mean(conf[seg]) - 6 * np.mean(np.abs(np.log(ratio[seg]))) + 0.15 * min(outdur, 2.2)
            if best is None or score > best[0]: best = (score, a, b, outdur)
        if best is None and load == 'off' and onl:
            # pas de lever de pied exploitable dans l'enregistrement : décharge dérivée de la boucle « charge » la plus proche
            # (aigus −10 dB au-dessus de 1,4 kHz, allumage atténué, légère irrégularité de cycle = « burble » en frein moteur)
            Rn = min(onl, key=lambda q: abs(np.log(q / R))); zo = onl[Rn]
            Ls = int(round(int(len(zo) * Rn / R / (SR * 120 / R)) * SR * 120 / R)) or len(zo)
            z = np.interp(np.linspace(0, len(zo), Ls, endpoint=False), np.arange(len(zo) + 1), np.append(zo, zo[0]))
            sh = ss.butter(2, 1400, 'lowpass', fs=SR, output='sos'); z = 0.32 * z + 0.68 * ss.sosfiltfilt(sh, np.tile(z, 3))[Ls:2 * Ls]
            cyc = SR * 120 / R; ph = (np.arange(Ls) % cyc) / cyc; rng = np.random.default_rng(R)
            miss = rng.random(int(np.ceil(Ls / cyc)) + 1) < 0.18; env = 1 - 0.35 * miss[(np.arange(Ls) / cyc).astype(int)] * np.sin(np.pi * ph)
            z = z * env; z = z * (0.12 / np.sqrt(np.mean(z ** 2))); z = np.clip(z, -0.98, 0.98)
            name = f'{load}_{R:05d}'; wav = f'/tmp/{pu}_{name}.wav'; sf.write(wav, z.astype(np.float32), SR, subtype='PCM_16')
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', '64k', dirs[0] + name + '.m4a'], check=True)
            outs.append(dict(id=name, load=load, derived_from=f'on_{Rn:05d}', rpm_target=R, rpm_measured=R, file=name + '.m4a',
                             duration_s=round(Ls / SR, 3), harmonicity=round(harmonicity(z, R), 3), codec='aac-64k'))
            print('  ', name, 'dérivée de', Rn); continue
        if best is None: print('  skip', load, R); continue
        _, a, b, outdur = best
        # varispeed à rapport variable : la tête de lecture avance de R/rpm(t) échantillons source par échantillon de sortie
        s0 = int(t[a] * SR); s1 = int(t[b - 1] * SR)
        tr = np.arange(s0, s1); rr = np.interp(tr / SR, t, uniform_filter1d(rpm, 3))
        step = R / rr; pos = s0 + np.concatenate([[0], np.cumsum(step)])
        pos = pos[pos < s1]; y = np.interp(pos, np.arange(len(x)), x)
        cyc = SR * 120 / R                                    # un cycle moteur (2 tours) en échantillons
        XF = int(0.09 * SR); Lmax = len(y) - XF - 16
        L = int(round(int(min(1.6 * SR, Lmax) / cyc) * cyc))
        if L < (SR if load == 'on' else 0.33 * SR): print('  short', load, R); continue
        z = y[:L].copy(); fi = np.sin(np.linspace(0, np.pi / 2, XF)) ** 2
        z[:XF] = y[:XF] * fi + y[L:L + XF] * (1 - fi)
        z = ss.sosfiltfilt(ss.butter(2, 30, 'highpass', fs=SR, output='sos'), np.tile(z, 3))[L:2 * L]
        h0 = harmonicity(z, R); z = comb_clean(z, R); h1 = harmonicity(z, R)
        z = z * (0.12 / np.sqrt(np.mean(z ** 2))); z = np.clip(z, -0.98, 0.98)
        if load == 'on': onl[R] = z.copy()
        name = f'{load}_{R:05d}'; wav = f'/tmp/{pu}_{name}.wav'; sf.write(wav, z.astype(np.float32), SR, subtype='PCM_16')
        m4a = dirs[0] + name + '.m4a'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', '64k', m4a], check=True)
        outs.append(dict(id=name, load=load, source=f'{pu}_pu.mp3', src_t=[round(float(t[a]), 2), round(float(t[b - 1]), 2)],
                         rpm_target=R, rpm_measured=R, rpm_source_range=[int(rpm[a:b].min()), int(rpm[a:b].max())], file=name + '.m4a',
                         duration_s=round(L / SR, 3), harmonicity_raw=round(h0, 3), harmonicity=round(h1, 3), codec='aac-64k'))
        print('  ', name, outs[-1]['src_t'], outs[-1]['rpm_source_range'], f'{L / SR:.2f}s', f'harm {h0:.2f}→{h1:.2f}')
    for s in old - {o['id'] for o in outs}:
        os.remove(dirs[0] + s + '.m4a'); print('  removed stale', s)
    meta = dict(version=2, pu=pu, method='build_pu_banks.py : suivi par contraste harmonique, segment continu unique aplati par varispeed variable, '
                'masque en peigne harmonique (résidu −12 dB), boucle = multiple du cycle moteur, fondu 90 ms, RMS 0,12',
                rpm_model='rpm = 120 × f0 (cycle 4 temps) — même hypothèse que la banque Mercedes',
                rights='enregistrement fourni par l\'auteur du projet, droits à confirmer', stats=stats, samples=outs)
    json.dump(meta, open(dirs[0] + 'engine-map.json', 'w'), indent=1, ensure_ascii=False)
for pu in PUS: build(pu)
