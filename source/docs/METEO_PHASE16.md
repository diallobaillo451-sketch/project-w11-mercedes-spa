# Phase 16 — météo dynamique

Branche `phase16-weather` (part de `phase15-tyreui`, elle-même sur `phase14-night`).

## Principe
- `src/physics/weatherDyn.ts` — **WeatherDirector** : il écrit une séquence lissée (images clés, interpolation smoothstep, pas de saut)
  de couverture nuageuse et de pluie (mm/h) sur la durée de la séance, puis pilote à 10 Hz `env.cloud`, `env.rainRate`, `airT`,
  `trackTTarget` et `humidity`.
- **L'eau reste physique** (`TrackEnv.update`) : pluie × flaques − drainage − évaporation − passages. La trajectoire sèche en premier,
  les flaques se résorbent lentement, le hors-trajectoire reste humide (mesuré : 1,8× → 9,8× plus d'eau hors trajectoire pendant le séchage).
- Le directeur **ne change jamais `env.weather`** (le libellé du réglage) : pas de bascule brutale du rendu, pas de réinitialisation par `applySettings`.

## Scénarios
`sun`, `heat`, `clouds`, `drizzle` (bruine), `shower` (averse), `storm` (orage tropical bref et violent), `deluge`, `drying` (départ mouillé).
Phases nommées : soleil → chaleur → nuages → bruine → averse → déluge → accalmie → séchage.

## Climat par circuit (`CLIMATE`)
| circuit | pluie / course | part orage |
|---|---|---|
| Bahreïn, Yas | 1 % (quasi jamais) | 0 |
| Spa 45 %, Silverstone 35 %, Interlagos 40 %, Nürburgring 40 %, Sepang 45 %, Shanghai 30 %, Hungaroring 25 % | possible | 8–45 % |
| Marina Bay | 35 % | 75 % (orages tropicaux courts et violents) |
| autres | 7 % | 10 % |

## Effets
- Rendu : ciel / brouillard / soleil suivent `cloud` et `rainRate` en continu ; mouillé de chaussée continu (plus de marche au début de la pluie) ;
  brume de chaleur selon température de piste × soleil ; ombres de nuages maximales en ciel de traîne, faibles en plein soleil, nulles en ciel couvert.
- Grip : film d'eau (existant) + fenêtre de température de piste pour les slicks (25–48 °C ; −0,25 %/°C en dessous, −0,15 %/°C au-dessus, plancher −6 %).
- IA : décision avec prévision ~1 tour (`RaceSim.forecast`) : anticipation d'une vraie averse, pas d'arrêt pour une bruine passagère,
  pas de retour en slicks si la pluie revient, intermédiaires ↔ pluie selon l'eau ; seuils propres à chaque pilote (talent pluie + pari).
- Capsule pneus : `TyrePick.advise(…, forecast)` ; radio ingénieur alignée sur la même logique (averse dans un tour, gouttes sans lendemain,
  trop d'eau pour les inters, garder les inters si une autre averse arrive, ligne sèche).
- Réglage **Évolution : Dynamique / Fixe** (Conditions). Un réglage Météo mouillé + Dynamique démarre en scénario « séchage ».

## Paramètres d'URL
- `?wx=fixed` coupe la météo dynamique ; `?wx=dyn` la force ; `?wx=<scénario>` force un scénario.
- `?wxspeed=<k>` accélère le temps météo (l'eau suit au même rythme) ; `?wxseed=<n>` tirage reproductible ; `?wxt=0..1` démarre à cet instant de la séquence ;
  `?wxdbg=1` journal des phases.

## Tests
- `npx tsx tests/weather_race.ts` : contrôles du directeur (climat, continuité) + 4 courses complètes accélérées (Bahreïn soleil, Spa averse,
  Marina orage, Silverstone séchage) — toutes se terminent.
- Correctif découvert par ce test : à Marina Bay la ligne est avant les places de grille → des voitures rentraient aux stands pendant le tour
  de formation et la dernière restait bloquée (course jamais lancée). `sim.ts` (pas de décision d'arrêt en formation) et `control.ts` (mise en grille).

## Assets
Aucun asset modifié ni ajouté.
