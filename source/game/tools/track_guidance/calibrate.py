"""Offline only. Run after export.ts with Python 3, NumPy and SciPy.

python3 tools/track_guidance/calibrate.py /tmp/w11-lines --fetch
Without --fetch the entire recalculation runs from local inputs. The result
is written to the scratch directory for comparison before use in src/race.
No optimiser or raw location samples are shipped in the game.
"""
import argparse
import gzip
import json
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

import numpy as np
from scipy.ndimage import gaussian_filter1d as smooth, minimum_filter1d
from scipy.optimize import minimize
from scipy.sparse import coo_matrix, diags
from scipy.spatial import cKDTree


# Session, qualifying driver and lap number. Do not silently switch to a
# newer layout when additional seasons become available.
SESSIONS = {
    'albertpark': (2019, 'Australian', 'HAM', 17),
    'bahrain': (2020, 'Bahrain', 'HAM', 15),
    'barcelona': (2020, 'Spanish', 'HAM', 11),
    'hungaroring': (2020, 'Hungarian', 'HAM', 21),
    'imola': (2020, 'Emilia Romagna', 'BOT', 21),
    'interlagos': (2019, 'Brazilian', 'VER', 5),
    'marina': (2019, 'Singapore', 'LEC', 16),
    'montreal': (2019, 'Canadian', 'VET', 21),
    'monza': (2020, 'Italian', 'HAM', 17),
    'nurburgring': (2020, 'Eifel', 'BOT', 18),
    'redbull': (2020, 'Austrian', 'BOT', 18),
    'shanghai': (2019, 'Chinese', 'BOT', 14),
    'silverstone': (2020, 'British', 'HAM', 21),
    'spa': (2020, 'Belgian', 'HAM', 14),
    'yas': (2021, 'Abu Dhabi', 'VER', 15),
}
# The TUM Nürburgring is the DTM layout, not the Eifel GP layout.
TUM = dict(spa='Spa', monza='Monza', barcelona='Catalunya', sepang='Sepang',
           silverstone='Silverstone', redbull='Spielberg', bahrain='Sakhir',
           hungaroring='Budapest', interlagos='SaoPaulo', albertpark='Melbourne',
           shanghai='Shanghai', yas='YasMarina', montreal='Montreal')
OUTLINES = {'magnycours': 'fr-1960', 'sepang': 'my-1999'}
# Ergast results.csv, raceId 25 and 983. Validation only, never infer
# individual corner speeds or brake application from race lap times.
HISTORY = {'magnycours': [2008, 'French', 'RAI', 16, 76.630],
           'sepang': [2017, 'Malaysian', 'VET', 41, 94.080]}


def fetch(folder, venue):
    def get(path):
        with urlopen('https://raw.githubusercontent.com/' + quote(path), timeout=50) as f:
            return f.read()

    if venue in TUM:
        path = 'TUMFTM/racetrack-database/master/racelines/' + TUM[venue] + '.csv'
        (folder / f'racelines-{venue}.csv').write_bytes(get(path))
    if venue in OUTLINES:
        path = 'bacinger/f1-circuits/master/circuits/' + OUTLINES[venue] + '.geojson'
        (folder / f'geo-{venue}.json').write_bytes(get(path))
        return
    year, event, driver, lap = SESSIONS[venue]
    root = f'TracingInsights/{year}/main/{event} Grand Prix/Qualifying/'
    driver_dir = root + driver + '/'
    laps = json.loads(get(driver_dir + 'laptimes.json'))
    sec = laps['time'][laps['lap'].index(lap)]
    corners = json.loads(get(root + 'corners.json'))
    tel = json.loads(get(driver_dir + str(lap) + '_tel.json'))['tel']
    keys = ['time', 'distance', 'x', 'y', 'speed', 'brake', 'throttle', 'gear']
    rows = np.column_stack([tel[k] for k in keys]).astype(float)
    if not np.isfinite(rows).all():
        raise ValueError(f'Incomplete lap at {venue}')
    data = dict(year=year, event=event, driver=driver, lap=lap, sec=sec,
                labels=corners.get('CornerLabel', corners.get('CornerNumber')),
                apex=corners['Distance'], rows=(np.floor(rows*1000+.5)/1000).tolist())
    (folder / f'ref-{venue}.json').write_text(json.dumps(data))


def grid(c, size=1024):
    closed = np.r_[c, c[0]]
    s = np.r_[0, np.cumsum(abs(np.diff(closed)))]
    return np.interp(np.arange(size)*s[-1]/size, s, closed)


def project(centre, source):
    """Find start, handedness and scale by circular correlation. Refine the
    transform against the road, rejecting displaced sections and hairpins."""
    src, dst = grid(source), grid(centre)
    y = dst - dst.mean()

    def fit(a):
        x = a - a.mean()
        corr = np.fft.ifft(np.conj(np.fft.fft(x))*np.fft.fft(y))
        start = np.argmax(abs(corr))
        factor = corr[start]/np.vdot(x, x)
        return np.median(abs(x*factor-np.roll(y, -start))), factor, a.mean()

    if fit(src.conj())[0] < fit(src)[0]:
        src, source = src.conj(), source.conj()
    _, factor, origin = fit(src)
    points = (source-origin)*factor + dst.mean()
    tree = cKDTree(np.c_[centre.real, centre.imag])
    for iteration in range(8):
        dist, index = tree.query(np.c_[points.real, points.imag])
        if iteration == 7:
            break
        ok = dist < np.clip(1.7*np.percentile(dist, 65), 8, 42)
        a, b = points[ok], centre[index[ok]]
        factor = np.vdot(a-a.mean(), b-b.mean())/np.vdot(a-a.mean(), a-a.mean())
        points = (points-a.mean())*factor+b.mean()
    tangent = np.roll(centre, -3)-np.roll(centre, 3)
    tangent /= abs(tangent)
    lateral = (-1j*(points-centre[index])/tangent[index]).real
    return points, index, dist, lateral


def mapped(folder, venue, centre, ds):
    n = len(centre)
    m = np.arange(n)
    path, speed, brake, throttle, confidence = np.zeros((5, n))
    meta = {}
    if venue in SESSIONS:
        lap = json.loads((folder / f'ref-{venue}.json').read_text())
        x = np.array(lap['rows'])
        q, j, d, bias = project(centre, (x[:, 2]+1j*x[:, 3])/10)
        stations = np.unwrap(j.astype(float), period=n)
        expected = np.r_[0, np.cumsum(abs(np.diff(q)))]/abs(np.diff(q)).sum()*n
        drift = stations-expected
        ok = (abs(drift-np.median(drift)) < 38/ds) & (d < 22)
        if np.count_nonzero(ok) < len(x)*.6:
            raise ValueError(f'Layout mismatch at {venue}')
        u = smooth(stations, 1.4)

        def sample(values, radius=4):
            curve = np.interp(m, u[ok], values[ok], period=n)
            return smooth(curve, radius/ds, mode='wrap')

        speed, brake, throttle = sample(x[:, 4]), sample(x[:, 5], 3), sample(x[:, 6], 3)
        # Reject interpolations across gaps, even on a plausible centre line.
        gap = np.sort(u[ok] % n)
        ix = np.searchsorted(gap, m)
        near = lambda a: abs((m-a+.5*n) % n-.5*n)
        dm = np.minimum(near(gap[ix-1]), near(gap[ix % len(gap)]))
        confidence = np.clip(1-(dm*ds-8)/17, 0, 1)*np.clip(1-(sample(d)-8)/11, 0, 1)
        b = sample(bias, 12)
        path = np.clip(b-smooth(b, 95/ds, mode='wrap'), -6, 6)*confidence
        turns = np.interp(lap['apex'], x[:, 1], u) % n
        meta['session'] = [lap[k] for k in ('year', 'event', 'driver', 'lap', 'sec')]
        meta['turns'] = [[str(k), int(round(i*ds))] for k, i in zip(lap['labels'], turns)]
        count = round(n*ds/10)
        ix = np.rint(np.arange(count)*n/count).astype(int)
        meta['pace'] = [int(round(speed[i])) if confidence[i] > .66 else 0 for i in ix]
        meta['pedals'] = ''.join('?' if confidence[i] <= .66 else 'B' if brake[i] > .45
                                 else 'F' if throttle[i] > 94 else 'P' if throttle[i] > 35
                                 else 'L' for i in ix)
    else:
        geo = json.loads((folder / f'geo-{venue}.json').read_text())
        u = np.array(geo['features'][0]['geometry']['coordinates'])
        outline = (u[:, 0]*np.cos(np.deg2rad(u[0, 1]))+1j*u[:, 1])*111111
        _, j, d, bias = project(centre, outline)
        if np.median(d) > 60:
            raise ValueError(f'Historic layout mismatch at {venue}')
        meta['race'] = HISTORY[venue]
        if venue not in TUM:
            b = smooth(np.interp(m, j, bias, period=n), 22/ds, mode='wrap')
            path = (b-smooth(b, 90/ds, mode='wrap'))*.4
    if venue in TUM:
        points = np.loadtxt(folder / f'racelines-{venue}.csv', delimiter=',')
        _, j, d, bias = project(centre, points[:, 0]+1j*points[:, 1])
        b = smooth(np.interp(m, j, bias, period=n), 15/ds, mode='wrap')
        err = smooth(np.interp(m, j, d, period=n), 14/ds, mode='wrap')
        weight = .36 if venue in SESSIONS else .85
        correction = (b-smooth(b, 100/ds, mode='wrap'))*weight
        path = path*.64+correction*np.clip(1-(err-6)/7, 0, 1)
    return smooth(path, 11/ds, mode='wrap'), speed, meta


def optimize(t, length, path, speed, venue):
    """Minimise periodic curvature in the local normal plane. Re-linearise
    using actual segment lengths, not centre line sample distances."""
    n, m = len(speed), round(length/4)
    j = np.arange(m)
    at = lambda a: np.interp(j*n/m, np.arange(n), a, period=n)
    centre = at(t[:, 0]+1j*t[:, 1])
    f = np.roll(centre, -1)-np.roll(centre, 1)
    normal = 1j*f/abs(f)
    left = np.minimum(t[:, 3], t[:, 5])
    right = np.minimum(t[:, 4], t[:, 6])
    safety = 1.90 if venue == 'yas' else 1.35
    if venue == 'monza':
        right = np.where((np.arange(n)<475)|(np.arange(n)>n-120), np.minimum(5.3, right), right)
    if venue == 'spa':
        left = np.where((np.arange(n)>800)&(np.arange(n)<1300), np.minimum(left, 5.5), left)
    lo = -np.maximum(.3, at(minimum_filter1d(left, 9, mode='wrap'))-safety)
    hi = np.maximum(.3, at(minimum_filter1d(right, 9, mode='wrap'))-safety)
    target = np.clip(.53*at(t[:, 7])+.47*at(path), lo, hi)
    d = target.copy()
    stiffness = .000004*(1+.5*np.clip((at(speed)-155)/130, 0, 1))
    for _ in range(3):
        z = centre+normal*d
        segment = np.clip(abs(np.roll(z, -1)-z), 2.6, 6)
        tangent = np.roll(z, -1)-np.roll(z, 1)
        unit = 1j*tangent/abs(tangent)
        prev, nxt = 1/np.roll(segment, 1), 1/segment
        indices = np.tile(j, 3), np.r_[(j-1)%m, j, (j+1)%m]
        diff = coo_matrix((np.r_[prev, -prev-nxt, nxt], indices), shape=(m, m)).tocsr()
        proj = diags(unit.conj()/np.sqrt(segment))@diff
        k = (proj@diags(normal)).real.tocsr()
        hessian = k.T@k+diags(stiffness)
        q = k.T@(proj@centre).real-stiffness*target

        def cost(x):
            h = hessian@x
            return .5*x@h+x@q, h+q

        solution = minimize(cost, d, jac=True, method='L-BFGS-B', bounds=list(zip(lo, hi)),
                            options={'maxiter': 340, 'ftol': 1.e-12, 'gtol': 1.e-8})
        if solution.status not in (0, 1) or not np.isfinite(solution.x).all():
            raise ValueError(f'{venue} solver failed: {solution.message}')
        d = solution.x
    return np.round(d*100).astype(int).tolist()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('--fetch', action='store_true')
    args = parser.parse_args()
    entries = []
    for venue in sorted(set(SESSIONS) | set(OUTLINES)):
        if args.fetch:
            fetch(args.folder, venue)
        with gzip.open(args.folder / f'track-{venue}.gz') as f:
            track = json.load(f)
        t = np.array(track['ribbon'])
        path, speed, meta = mapped(args.folder, venue, t[:, 0]+1j*t[:, 1], track['ds'])
        offsets = optimize(t, track['L'], path, speed, venue)
        record = dict(length=round(track['L'], 2), offset=offsets, **meta)
        entries.append('  '+json.dumps(venue)+':'+json.dumps(record, separators=(',', ':')))
    (args.folder / 'guidance.json').write_text('{\n'+',\n'.join(entries)+'\n}\n')
