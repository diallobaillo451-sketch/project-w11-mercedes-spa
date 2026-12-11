/** paramètres d'URL mis en cache (DOK-6 : plus d'objet URLSearchParams créé à chaque image) ; relu seulement si l'URL change */
let qs: string | null = null, qp = new URLSearchParams()
export function urlQ(): URLSearchParams {
  const s = typeof location !== 'undefined' ? location.search : ''
  if (s !== qs) { qs = s; qp = new URLSearchParams(s) }
  return qp
}
