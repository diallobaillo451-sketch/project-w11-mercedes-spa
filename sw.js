// Service worker PROJECT W11 : cache-first pour les ressources (GLB, textures, audio, JS), réseau d'abord pour la page.
// Note iOS : Safari peut purger ce cache après quelques semaines sans utilisation ; pas de mise à jour en arrière-plan.
// v17 : publication phases 1–10 (muret des stands, sols, KTX2 des circuits, barrières) — tout recharger
// v16 : vibreurs Marina (surface.bin + kerbs.json) — recharger les données physiques et visuelles de la piste
// v3 : piste pleine qualité en tuiles (assets/spa/*) mises en cache à mesure qu'elles arrivent → jeu complet hors ligne
// après une première session ; tiles.json en réseau d'abord (mise à jour), le reste en cache d'abord.
// v20 : traces noires (asphalte), arbres hors piste, murs invisibles Barcelone, lightmaps Monza
// v21 : tour de chronométrage Nürburgring en direct, allées hors piste RBR, plafond lightmaps
// v22 : RBR allées et muret éclaircis, touffes d'herbe plus naturelles
// v23 : portique de départ ajouté retiré, vibreurs RBR nets (1024²)
// v24 : arbres d'origine remis (comme la version d'origine) sur tous les circuits
// v26 : retour au build v24 (lightmaps cuites NON publiées, demande de Baillo) ; v25 annulée par git revert
// v27 : lightmaps cuites (planchers anti-noir), IA par écurie (vitesse de pointe du joueur, scénarios rares), murs invisibles Barcelone/Interlagos corrigés, cube Interlagos retiré
// v28 : nuit Yas/Marina (projecteurs, fenêtres, stands éclairés, tunnel de sortie des stands de Yas), retardataires plus propres, écarts IA de Barcelone
// v29 : météo dynamique (soleil → nuages → bruine → averse → déluge → séchage), IA et ingénieur météo, correctif tour de formation Marina
// v30 : 70 améliorations Doki (préréglages iPhone 13 60/50/40/30, cadence, usure visible, banques moteur Ferrari/Honda/Renault, safety car physique, feux arrière, HUD pneus)
// v31 : correctif iPhone — intro supprimée (départ direct en grille), physique complète bornée sur mobile, budget HD TV borné, shaders du plateau précompilés
// v32 : perf globale iPhone — petites pièces de la voiture sans ombre portée (−60 appels de rendu / image) + correctifs v31
// v33 : ultra-réalisme — pneus v2 (IA + joueur), préréglage Moyenne 720p 30 i/s + choix de résolution, feux arrière modélisés, nuit Yas/Marina, foules, plan PBR, ciel en couches, étalonnage TV, bloom de jour resserré
// v34 : optimisation globale — voitures IA fusionnées (moins d'appels de rendu), voile solaire corrigé (bloom de jour sur l'excès seulement), géométrie compressée (meshopt), lightmaps allégées, Montréal et Magny-Cours, écran de démarrage avec captures réelles, textes simplifiés
// v35 : stands praticables sur les 17 circuits (IA aux stands, départ du garage en essais/qualif), collisions = murs visibles (murs invisibles retirés, Marina Bay solide), pose IA anti-rebonds, public plus léger, vibreurs Barcelone
// v36 : casques IA (vrai casque W11 + livrée de chaque pilote), bosses de la grille physique aplanies (Shanghai, Interlagos, RBR, Bahreïn, Yas, Albert Park, Marina…), public assis Sepang (ligne droite) et Nürburgring
// v37 : Red Bull Ring refait, normales des tuiles rétablies (8 circuits), murs invisibles / murs sans collision corrigés (analyseur statique), départ de course iPhone (safety car en arrière-plan, shaders précompilés, LOD par rang, 30 i/s constantes)
// v38 : plantage iPhone au départ (pic mémoire GPU) : pas de modèles HD ni casques réels pour l'IA sur téléphone, livrées IA 256 px, plateau révélé progressivement, perte de contexte traitée une seule fois
// v39 : v37 sans effet translucide (verre dépoli retiré des menus, boutons et HUD)
// v40 : pneus — thermique 2 couches (surface/carcasse, inertie réelle), adhérence selon la température, fenêtres tendre/médium/dur, IA sur le même modèle, HUD pneus branché ; pneus gauches des IA = miroir des droits
// v41 : départ de course iPhone sans perte de contexte WebGL — textures W11 HD de l'IA 4096→256, voiture joueur 1024, piste 2048, IA sans HD ni casques, plateau progressif, gpuLost une seule fois
// v42 : comportement v40 par défaut + option « Mode allégé (v41) » (réglages, ?leger=1)
const V = 'w11-v42-option-20261211'
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => c.addAll(['./', './index.html', './manifest.webmanifest', './assets/spa/tiles.json']).catch(() => {}))) })
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())) })
self.addEventListener('fetch', e => {
  const r = e.request
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin || r.headers.has('range')) return
  if (r.mode === 'navigate' || r.url.endsWith('/tiles.json')) { e.respondWith(fetch(r).then(res => { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); return res }).catch(() => caches.match(r).then(m => m || (r.mode === 'navigate' ? caches.match('./index.html') : m)))); return }
  e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)) } return res })))
})
