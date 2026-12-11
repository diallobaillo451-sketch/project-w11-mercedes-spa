# iPhone 13 performance pass + 70 improvements + fixes (Doki)

Branch `doki/iphone13-perf-and-50-improvements`. Everything builds with `npm run build`, type-checks with `npm run lint`
(`tsc --noEmit`, strict) and the unit tests pass with `npm run test:unit` (plus the existing physics, race_sim, race_game suites).

## Performance presets (Options → Graphismes · cadence)

| Key    | Label                     | Target  | Pixel budget | Shadow map | GTAO (desktop) | AI LOD distances |
|--------|---------------------------|---------|--------------|------------|----------------|------------------|
| low    | Performance · 60 i/s      | 60 fps  | 1.0 MP       | 1024       | off            | × 0.8            |
| medium | Équilibré · 50 i/s        | 50 fps  | 1.45 MP      | 2048       | off            | × 0.9            |
| high   | Qualité · 40 i/s          | 40 fps  | 2.08 MP      | 2048       | half res       | × 1.0            |
| ultra  | Haute qualité · 30 i/s    | 30 fps  | 3.0 MP       | 4096       | full res       | × 1.3            |

* `quality/quality.ts` → `detectDevice()` recognises the iPhone 12/13/14 class from 390×844 pt @3× (iOS hides the GPU model);
  iPhone/Android start on Performance 60, iPad on Balanced 50, desktop on Quality 40 (Intel iGPU → Balanced). Settings are migrated
  once (v3) so old saves do not keep a now-different preset.
* `quality/pacer.ts` → `FramePacer`: phase-preserving accumulator that renders 60/50/40/30 fps on 60/120/144 Hz displays, estimates
  the refresh rate (median of rAF deltas), never bursts after a pause. On a 60 Hz panel 50 and 40 fps cannot be perfectly even
  (mix of 16.7/33.3 ms frames); 60 and 30 are. Menus/garage are capped to 30 fps and pause to 20 fps (battery and thermals).
* Adaptive quality keeps working against the preset's own frame budget, is only sampled while driving, and still falls back to an
  even 30 fps rather than blurring below 85 % resolution.
* Draw calls: the 19 AI contact shadows are one InstancedMesh, far cars (Blender LOD3, ~900 tris) are one BatchedMesh, AI brake glow is
  one InstancedMesh. Measured in headless Chromium (SwiftShader) during a race: 473 draw calls / 1.02 M triangles vs 563 / 1.27 M
  on the baseline capture (different moment of the race, so indicative only).
* Zero-allocation hot paths in the frame loop (audio nearby cars, lock detection), wheel display throttled to 20 Hz and only while
  visible, HUD tyre card refreshed every 6 frames with cached DOM writes. Physics stays on its fixed 240 Hz step.

**Not measured on a real iPhone 13.** Headless SwiftShader frame rates are meaningless (≈5 fps on CPU); the numbers above are
draw-call/triangle counts only. Needs a device pass: sustained fps per preset over 10 minutes (thermal throttling), memory, touch latency.

## Blender (headless, EL4CTEO/blender-skills)

Blender 5.3.1 + blender-skills v1.4.3 (`install/install.sh --agent all`). Scripts in `source/blender/scripts/`:
`x1_tyre_wear_atlas.py` (procedural tread/graining/blister atlas → `public/fx/tyre_wear.webp`, texture-baking skill),
`x2_ai_lod3.py` (joins/cleans/decimates each team's LOD2 to ~900 tris with the game-optimization `make_lods` collapse → `public/fx/lod3/*.glb`),
`x3_contact_shadow.py` (Cycles AO bake under the car → `public/fx/car_contact.webp`).

## The 70 improvements (50 original + 10 visual + 10 immersion)

### F1 / tyres / racecraft (20)
1. Tyre wear from slip power, super-linear: sliding hard wears far more than driving fast cleanly.
2. Driving style matters: wheelspin, slides and lock-ups wear more than smooth inputs.
3. Kerb and off-track abrasion multipliers.
4. Temperature-dependent wear: overheated rubber and cold tearing (below the window) both wear faster.
5. Wear → grip curve with a real "cliff" (~62–66 %) instead of a flat linear loss.
6. Flat spots from partial lock-ups (longitudinal slip beyond 55 %), not only from fully locked wheels.
7. Worn tyres heat up faster (less rubber mass), the classic end-of-stint overheating.
8. Wearing through the canvas causes a puncture.
9. Race-length compression applied to the player's physics tyres so wear is visible lap by lap in short races.
10. AI wear by situation: pushing/attacking, defending, dirty air in corners, mistakes, SC/VSC.
11. AI tyre management (lift and coast) with a lap-time cost, chosen by the AI when its tyres are going off.
12. AI cars that switch to full physics inherit their wear and flat spots (front/rear split).
13. Tyre tracker (laps on the set, per-lap wear rate per wheel, worst wheel, laps to the cliff).
14. HUD tyre card: 4 tyres laid out like the car, 3 temperature zones each, wear %, life bar, compound, laps, cliff ETA.
15. Puncture and flat-spot states visible on the HUD card (blinking red / amber outline).
16. Steering-wheel TYRES page: big wear %, 3-zone temps, core temp, pressure, states (graining, blisters, flat spot, pick-up, puncture).
17. Steering-wheel RACE page: huge gear, delta, lap, best, position/lap of race, mini tyre block, full-width ERS bar, DRS state.
18. Readable wheel display: 1024×600, mipmaps + 8× anisotropy, monospace digits, 3–6 values per page instead of 12, high contrast, auto-fit text.
19. Race-engineer tyre radio: 50 %, cliff approaching (with laps), cliff reached, flat spots, graining, overheating, puncture.
20. Cockpit mirror of the wheel display (same canvas, tap to change page), toggle in Options.

### Graphics (10)
1. Per-wheel tyre wear shader: satin new rubber → matte worn, exposed carcass near the end.
2. Graining, blisters, rubber pick-up and dirt from a Blender-baked wear atlas.
3. Flat spot drawn where it happened on the tyre.
4. Tyre squash at the contact patch and sidewall bulge under load.
5. AI tyres show their own wear.
6. Far cars rendered to the horizon with Blender LOD3 meshes (vertex-colour livery baked on the GPU) instead of popping out.
7. Cycles-baked contact shadows under every car (AI and player).
8. AI cars follow the real track surface wheel by wheel: pitch, roll and suspension travel over kerbs.
9. AI brake discs glow under heavy braking (simulated disc temperature, one draw call for the whole field).
10. AI plank sparks on compressions (Eau Rouge/Raidillon) and lock-up smoke.

### Own choice (20)
1. Fixed 50 pit KTX2 textures that were base64-encoded twice.
2. Restored the game `index.html` the code expects (boot crash).
3. Fixed `garage_player.glb` (half base64 text; 41 textures failed to load).
4. Frame pacer for 60/50/40/30 fps on any refresh rate.
5. Device detection and per-device default preset.
6. Menus 30 fps / pause 20 fps cap.
7. Adaptive quality only sampled while driving (no false downgrade in pause).
8. Zero-allocation frame hot paths.
9. Perf overlay shows cadence, display Hz, preset, draw calls and triangles.
10. Settings migration v3.
11. Per-preset AI LOD distance scale.
12. 19 contact-shadow draw calls → 1.
13. Far cars in a single BatchedMesh draw call.
14. Graphics/cadence options moved to the top of Options with device and 60 Hz cadence explanations.
15. Wheel display only redrawn when visible (or mirrored), 20 Hz.
16. Unit tests: tyre wear model, frame pacer, device detection.
17. `npm run lint` and `npm run test:unit` scripts.
18. Reproducible Blender asset scripts (x1–x3) checked in.
19. Tyre wear calibrated with an autopilot probe (~5–6 %/lap on C4 at Spa before race compression).
20. Pacer reset when the app returns from background (no catch-up burst).

### Visual, not about tyres (10)
1. AI cars use their team's HD model (≈49 k triangles, its own textures) as LOD0 within ≈16 m (× preset LOD scale), so close-up AI cars have the same finish as the reference car. Mercedes AI keeps its 52 k LOD1, which is already HD.
2. Mid range: LOD1 now holds to 75 m instead of 55 m. LOD switches use 8 % hysteresis, so no flicker at the boundary.
3. FIA rear rain light on every AI car: on in the rain, flashes at 4 Hz under energy harvesting (lift/brake) and on the pit-lane limiter. One draw call for the whole field.
4. AI helmets get a glossy smoked visor band and a smoother shell on LOD0 and LOD1.
5. AI drivers' heads move: they look towards the apex with the steering and nod under braking and acceleration.
6. AI cars throw rooster-tail spray from the rear wheels on a wet track, scaled with the local water film and speed.
7. AI cars kick up dust, grass clods and gravel when a wheel leaves the track (per-wheel surface sampling, the same as the physics).
8. A cinematic speed vignette tightens from 140 km/h in the chase, T-cam and cockpit views. It is a DOM layer with no GPU pass, and it is off in the TV view and in menus.
9. TV-camera lower third, broadcast style: position, driver code, team colour bar, and the gap to the car ahead or LEADER.
10. The safety car is drawn from its physics state: body roll, pitch and heave from the rigid body; the wheels spin, steer and move with the suspension.

### Immersion, not about tyres (10)
1. AI engines play the full bank of their own power unit (Mercedes, Ferrari, Honda for Red Bull/AlphaTauri, Renault). Each AI voice has three on-throttle loops (≈9 k / 10.5 k / 12 k rpm) with an equal-power crossfade and varispeed, plus an off-throttle loop. The old version used a single loop.
2. AI engines are spatialised: a PannerNode in 3D, air-absorption low-pass with distance, and Doppler from the relative radial velocity between car and camera. The 4 nearest cars to the camera get a voice, with stable assignment so voices don't click.
3. AI rpm: the real Vehicle rpm and throttle for full-physics cars, and an 8-speed gearbox model for the rest of the field. The old formula was 4200 + v·68.
4. Gear shifts: a 45 ms ignition cut on upshifts and exhaust crackle on downshifts, for each AI car.
5. Start atmosphere: the field blips its engines on the grid during the start lights; first-gear clutch-slip rpm at launch; a crowd roar at lights out.
6. Pass-by air whoosh when a car passes very close, scaled with relative speed and spatialised.
7. Crowd reactions to the player's overtakes and lost places, to the safety car and to the chequered flag.
8. The safety car can be heard, with the Mercedes bank at road-car gearing for a deeper V8 tone.
9. TV-view helicopter: a dull rotor beat under the broadcast camera.
10. Race-engineer radio beyond tyres: a start report (places gained or lost), places gained or lost, the lead, a car in DRS range behind ("defend the inside"), and the last lap.

### Fixes requested in the second review
* **AI pace**: AI grip ×1.14 (was 1.08), straight-line boost 1.05, and difficulty can go to 110 ("légende"). Race laps at Spa are about 100.2–102 s, against 103–104.5 s before.
* **AI on track**: a tighter lateral band, and run-wide errors stay on the kerb. Samples with 2+ wheels on grass, gravel or void went from 2.3 % to 0.7 % (the rest are mostly physics-car handoffs).
* **Physics AI cars floating**: full-physics AI cars were drawn at their centre of gravity (+0.29 m). They now sit on their wheels.
* **Pit order bug**: race distance in the pit lane was a path projection that jumped by more than 120 m at Spa. It is now monotonic along the pit path, and the player in the lane uses the same mapping, so the order in the lane matches the race order. A P1 player no longer sees cars "ahead" in the pits.
* **Safety car physics**: the SC is a rigid-body Vehicle (suspension, 4 Pacejka tyres on the real surface, kerbs, banking, Eau Rouge compression), driven by the AI driver towards race control's target speed. It falls back to rails only on NaN, a spin or leaving the track. `tests/safety_car_phys.test.ts`: 99.9 % physics-driven, ≥3 wheels in contact 99.9 %, on track 99.9 %.
* **Honda "voice" artifact**: the v1 Honda off-throttle loop came from 108–114 s of `honda_pu.mp3`, which is radio/voice, and the on-throttle loops were spliced from many grains, whose pitch steps gave a vocal warble. `source/tools/audio/build_pu_banks.py` rebuilds Ferrari, Honda and Renault:
  * harmonic-contrast rpm tracking, with non-engine frames excluded;
  * one continuous segment per loop, flattened to constant rpm;
  * a harmonic-locked comb mask (residual −12 dB);
  * loops that are whole engine cycles.
  Harmonicity: Ferrari 0.32→0.55, Honda 0.36→0.66, Renault 0.32→0.57 (Mercedes reference 0.40).
* **Safety car / AI wheel names**: GLTFLoader strips dots from node names (`W_FL.L1` → `W_FLL1`); wheel lookup now handles it.

### Fixes requested in the third review (rear lights)
* **Rain light not attached to the car**: the AI rain light was placed from a bounding box that was wrong after the damage-mesh split and int16 quantisation, so it floated behind or beside the car. Positions now come from the LOD1 mesh bounds per team (crash structure + both rear-wing endplates) and follow the car's full pose (pitch, roll, physics quaternion) at every LOD and from every camera. The player's lights are measured from the real `2020_light` vertices and are children of the car rig, so they cannot drift.
* **All 3 rear lights much brighter**: central rain light + both endplate LEDs on every car (player and AI). Each has an opaque hot core plus a soft glow sprite, is not tone-mapped and draws after spray, so it reads through spray and in daylight. The player's emissive is ×40. Cost: one instanced draw call for the whole field (3 quads per car).
* **Flicker in the wet**: the light is steady in rain or on a wet track (FIA rule); it blinks at 4 Hz only under harvesting in the dry, and on the pit limiter.

### Parked for later
* **Replay mode** (recorder, broadcast director, replay audio, HQ rendering) is in progress on the separate branch `doki/replay-wip`. It is not part of this PR.

**Audio: what to check on a real device**: listen to each PU from behind and from the TV camera (Doppler), the Honda bank in particular, and the grid revs. The low-rpm loops (< 9 000) come from varispeed, because the recordings have little steady low-rpm running.
