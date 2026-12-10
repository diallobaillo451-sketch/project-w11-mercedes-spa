// Profil d'allocations (objets collectés compris) d'un script de test : npx tsx tests/_alloc_prof.ts tests/xxx.ts > rapport
import { Session } from 'node:inspector/promises'
import { writeFileSync } from 'node:fs'
const s = new Session(); s.connect()
await s.post('HeapProfiler.enable')
await s.post('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true } as any)
await s.post('Profiler.enable'); await s.post('Profiler.start')
const done = async () => {
  const { profile } = await s.post('HeapProfiler.stopSampling') as any
  const { profile: cpu } = await s.post('Profiler.stop') as any
  writeFileSync('/tmp/prof/alloc.heapprofile', JSON.stringify(profile)); writeFileSync('/tmp/prof/run.cpuprofile', JSON.stringify(cpu))
  // agrégation : octets alloués par fonction (auto) et par site
  const self = new Map<string, number>()
  const walk = (n: any) => { const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + n.selfSize); n.children.forEach(walk) }
  walk(profile.head)
  const tot = [...self.values()].reduce((a, b) => a + b, 0)
  console.error('ALLOC total MB', (tot / 1048576).toFixed(1))
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.error('ALLOC', (v / 1048576).toFixed(2).padStart(8), 'MB', k)
  // CPU : temps propre par fonction
  const hit = new Map<number, number>(); for (const id of cpu.samples) hit.set(id, (hit.get(id) ?? 0) + 1)
  const cs = new Map<string, number>(); for (const n of cpu.nodes) { const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`; cs.set(k, (cs.get(k) ?? 0) + (hit.get(n.id) ?? 0)) }
  const N = cpu.samples.length
  for (const [k, v] of [...cs].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.error('CPU', (100 * v / N).toFixed(1).padStart(5), '%', k)
}
process.on('beforeExit', async () => { if ((globalThis as any).__done) return; (globalThis as any).__done = 1; await done() })
const origExit = process.exit; (process as any).exit = async (c?: number) => { if (!(globalThis as any).__done) { (globalThis as any).__done = 1; await done() } origExit(c) }
await import(new URL('../' + process.argv[2], import.meta.url).href)
