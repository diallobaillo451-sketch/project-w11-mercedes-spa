# iPhone 13 performance pass + 50 improvements (Doki)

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

## The 50 improvements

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
