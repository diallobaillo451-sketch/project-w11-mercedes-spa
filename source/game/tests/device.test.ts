// Détection d'appareil → préréglage initial (iPhone 13 = Performance 60).
import { detectDevice, defaultQuality, QUALITY } from '../src/quality/quality.ts'
let fails = 0
const ok = (c: boolean, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++ }
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1'
const i13 = detectDevice({ userAgent: IOS, maxTouchPoints: 5 }, { width: 390, height: 844 }, 3)
ok(i13.kind === 'iphone' && i13.model === 'iPhone 12/13/14', 'iPhone 13 reconnu : ' + i13.model)
ok(defaultQuality(i13) === 'low' && QUALITY.low.fps === 60, 'iPhone 13 → Performance 60 i/s')
const land = detectDevice({ userAgent: IOS, maxTouchPoints: 5 }, { width: 844, height: 390 }, 3)
ok(land.model === 'iPhone 12/13/14', 'orientation paysage : même modèle')
const ipad = detectDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', maxTouchPoints: 5 }, { width: 820, height: 1180 }, 2)
ok(ipad.kind === 'ipad' && defaultQuality(ipad) === 'medium', 'iPad (UA de bureau + tactile) → Équilibré 50')
const mac = detectDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', maxTouchPoints: 0 }, { width: 1512, height: 982 }, 2, 'Apple M2')
ok(mac.kind === 'desktop' && defaultQuality(mac) === 'high', 'Mac → Qualité 40')
ok(defaultQuality({ ...mac, gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 620)' }) === 'medium', 'PC GPU intégré Intel → Équilibré')
const fps = (['low', 'medium', 'high', 'ultra'] as const).map(k => QUALITY[k].fps).join('/')
ok(fps === '60/50/40/30', 'cadences des préréglages : ' + fps)
const px = (['low', 'medium', 'high', 'ultra'] as const).map(k => QUALITY[k].pxBudget)
ok(px.every((v, i) => i === 0 || v > px[i - 1]), 'budget de pixels croissant avec la qualité')
if (fails) { console.log(fails + ' échec(s)'); process.exit(1) } else console.log('device : tout est bon')
