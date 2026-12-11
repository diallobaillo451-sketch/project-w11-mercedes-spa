// Détection d'appareil → préréglage initial (iPhone 13 = Performance 60).
import { detectDevice, defaultQuality, QUALITY, RES_PX } from '../src/quality/quality.ts'
let fails = 0
const ok = (c: boolean, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++ }
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1'
const i13 = detectDevice({ userAgent: IOS, maxTouchPoints: 5 }, { width: 390, height: 844 }, 3)
ok(i13.kind === 'iphone' && i13.model === 'iPhone 12/13/14', 'iPhone 13 reconnu : ' + i13.model)
ok(defaultQuality(i13) === 'low' && QUALITY.low.fps === 60, 'iPhone 13 → Performance 60 i/s')
const land = detectDevice({ userAgent: IOS, maxTouchPoints: 5 }, { width: 844, height: 390 }, 3)
ok(land.model === 'iPhone 12/13/14', 'orientation paysage : même modèle')
const ipad = detectDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', maxTouchPoints: 5 }, { width: 820, height: 1180 }, 2)
ok(ipad.kind === 'ipad' && defaultQuality(ipad) === 'medium', 'iPad (UA de bureau + tactile) → Moyenne 720p 30')
const mac = detectDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', maxTouchPoints: 0 }, { width: 1512, height: 982 }, 2, 'Apple M2')
ok(mac.kind === 'desktop' && defaultQuality(mac) === 'high', 'Mac → Qualité 40')
ok(defaultQuality({ ...mac, gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 620)' }) === 'medium', 'PC GPU intégré Intel → Moyenne')
const fps = (['low', 'medium', 'high', 'ultra'] as const).map(k => QUALITY[k].fps).join('/')
ok(fps === '60/30/40/30', 'cadences des préréglages : ' + fps)
const px = (['low', 'medium', 'high', 'ultra'] as const).map(k => QUALITY[k].pxBudget)
ok(px[1] === 1280 * 720 && px[2] > px[0] && px[3] > px[2], 'budgets : Moyenne = 720p, Qualité > Performance, Haute qualité > Qualité')
ok(RES_PX['720'] === 921600 && RES_PX['1080'] === 2073600 && RES_PX['1440'] === 3686400, 'résolutions 720p / 1080p / 2K')
if (fails) { console.log(fails + ' échec(s)'); process.exit(1) } else console.log('device : tout est bon')
