// node --import ./jsonhook.mjs … : autorise `import x from './a.json'` (sans attribut) pour les tests Node qui chargent la course complète
import { register } from 'node:module'
register('data:text/javascript,' + encodeURIComponent(`
import { readFile } from 'node:fs/promises'
export async function load(url, ctx, next) {
  if (url.endsWith('.json')) return { format: 'json', source: await readFile(new URL(url), 'utf8'), shortCircuit: true }
  return next(url, ctx)
}`))
