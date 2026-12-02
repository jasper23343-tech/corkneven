# CorkNeven — Design & Technical Plan

*Névé* (Neven) is the old granular snow that freestyle parks are cut from. CorkNeven is a browser freestyle-skiing game about building **clean, flowing lines** through terrain parks: carve for speed, pop off a lip, wind up an off-axis cork, grab it, and stomp the landing to bank the combo.

This is an independent implementation with original code, procedural geometry, textures, audio, park layouts, trick tables, point values, UI and art direction. Third-party models are listed in [CREDITS.md](../CREDITS.md).

Applied lessons from the [design research](research/cork7-reference.md):

- Let terrain launch the skier automatically, with charged pops for deliberate tricks.
- Combine spin, pitch and roll into off-axis tricks; settling assistance and graded landings support learning.
- Reward held grabs and recent trick variety alongside rotation.
- Give parks distinct terrain rhythms, with clear approaches and landings around jumps and rails.
- Scale rendering through quality presets and offer replay review after a run.

---

## 1. Game Design Document

### 1.1 Player promise
> "Every jump is a little physics puzzle I solve with my thumbs — and when I stomp a double cork, it *feels* like it."

**Target feeling:** flow and weight. Speed is earned on the slope, rotation is earned at the lip, points are earned on the landing.

### 1.2 Verbs
| Verb | Input (keyboard) | Notes |
| --- | --- | --- |
| Carve / spin | A / D | On snow: edge angle and turn. In air: spin (yaw about body axis). |
| Tuck / frontflip | W | Snow: tuck (less drag). Air: forward flip. |
| Brake / backflip | S | Snow: skid-brake. Air: backflip. With spin → **cork**. |
| Air roll | ← / → | Roll about ski axis. With spin → **flatspin**. |
| Load / pop | Space (hold → release) | Charge 0–0.6 s. Charged pop = higher, faster rotation. |
| Grabs | Shift (mute), Q (tail), E (japan) | Hold ≥0.3 s to count. |
| Rail | Land on/ride onto rail | A/D swap slide stance; Space pops off. |
| Restart | R | Back to the drop-in. |
| Camera | V | Free camera (photo mode) toggles; pauses sim. |
| Pause | Esc / P | |

Gamepad: left stick carve/spin + flip, right stick roll, A pop, LB/X/Y grabs, Start pause. Touch: on-screen stick + POP + GRAB buttons.

### 1.3 Core loop contract
`Player carves to build speed and line up a feature, pops and rotates to throw a trick, while landing angle and speed create crash risk; a clean landing banks points and grows the combo multiplier, a crash wipes the unbanked line and costs time.`

- **5–30 s loop:** approach → load → pop → rotate/grab → spot landing → stomp/crash.
- **1–5 min loop:** a full park run (6–9 features), score vs. medal targets, replay.
- **Session loop:** unlock parks with medals, chase personal bests (saved locally).

### 1.4 What a better player does
Carves to keep speed rather than tucking straight; times the pop on the lip; uses charged pops for bigger rotations; stops input early so rotation settles into a clean landing; mixes tricks (repeats pay less); links features without crashing to grow the line multiplier.

### 1.5 Trick system
Rotation is integrated in the body frame, so combining inputs produces genuinely off-axis motion rather than canned animations.

- **Spin** = accumulated yaw about the body up axis, rounded to nearest 180°.
- **Flip** = accumulated pitch (W front / S back), rounded to nearest 360°.
- **Roll** = accumulated roll about ski axis, rounded to nearest 360°.
- **Naming:** spin+backflip → `Cork`; spin+frontflip → `Bio`; spin+roll → `Flatspin`; flip only → `Backflip`/`Frontflip`; roll only → `Sideflip`; multiples → `Double`/`Triple`. Prefixes: `Switch` (rode backwards at takeoff), `Left/Right`. Suffix grab names (`Mute`, `Tail`, `Japan`, `Mute-Japan`).
- **Chill** modifier: hold ↓ at the lip for half-speed stylish rotation (+10 % style).

### 1.6 Scoring (CorkNeven values)
| Component | Rule |
| --- | --- |
| Rotation base | `300 × h^1.55`, `h` = half-turn units (spin/180 or flip/180, whichever larger) + 2 per extra axis (off-axis bonus). 360 ≈ 880, 720 ≈ 2.6k, 1080 ≈ 5.0k, dbl cork 1080 ≈ 8.7k |
| Air | +40 per 0.1 s of airtime above 0.4 s |
| Grab | held ≥0.3 s ×1.2, ≥0.9 s ×1.4; two different grabs extra ×1.15 |
| Landing | **Stomp** (tilt <18°, yaw err <15°): +400 and ×1.2 · **Clean** (<30°/<28°) ×1.0 · **Sketchy** (<48°/<55°) ×0.55, speed loss · else **Crash**: unbanked line lost |
| Rails | 120 / m slid + 400 for swap/rotation on, ×1.25 if rotated off |
| Line multiplier | +0.3 per linked feature; banked after 3 s on snow without a new trick |
| Variety | same trick name in last 4: ×0.7, ×0.5, ×0.3 |

### 1.7 Parks (procedural mountain, authored layouts)
All parks sit on a procedurally generated mountain (seeded fBm + ridged noise, sculpted fall line, tree line, rocks). Feature layouts are data-driven.

Lengths are finish-gate z positions, not curved-path distances. Medals are bronze / silver / gold; tree mixes are relative weights.

| Park (id) | Length | Medals | Unlock | Tree weights | Main features |
| --- | --- | --- | --- | --- | --- |
| Larchwood (`larchwood`) | 1,400 m | 9k / 24k / 48k | Open | larch 5, pine 4, birch 2 | Five tables, boxes/rails, bends, rollers, pitch |
| Bluebird Bends (`bends`) | 1,170 m | 8k / 22k / 45k | Larchwood bronze | pine 4, fir 3, birch 3 | S-turns, rollers, three kickers, boxes/rails, pitches |
| Glacier Line (`glacier`) | 1,520 m | 22k / 60k / 120k | Larchwood bronze | fir 5, pine 3, snag 2 | Five kickers, rails/boxes, bends, pitches, rollers |
| Rimewood (`rimewood`) | 1,180 m | 14k / 38k / 75k | Glacier Line bronze | ghost 7, fir 2, snag 1 | Three kickers, rails/boxes, wave trains, bends, pitches |
| Eagle Drops (`drops`) | 1,250 m | 12k / 32k / 65k | Rimewood bronze | fir 4, snag 3, larch 2 | Four drops (3, 4, 5, 3.5 m), three tables, rails/box, bends, rollers |
| Neven Big Air (`bigair`) | 560 m | 11k / 28k / 50k | Glacier Line bronze | pine 5, fir 3 | Banked drop-in, one large kicker, exit box/rail, floodlights |

### 1.8 Failure & retry
Crash → ragdoll-like tumble (procedural), snow burst, screen shake, line lost; rider recovers after 1.0 s with reduced speed and 0.9 s of recovery grace. R restarts instantly. Run ends at the finish gate → results card (score, best trick, medals) → Replay / Retry / Next park.

### 1.9 Non-goals (this version)
Multiplayer, cosmetics shop, butters, gondola ride, video export, account sync.

---

## 2. Technical Architecture

**Stack:** Three.js r184 (WebGL 2, WebGL 1 fallback not required by three ≥ r163 — WebGL2 required), TypeScript strict, Vite 8, Playwright. No runtime backend; `base: './'` build deploys to any GitHub Pages path.

```
src/
  main.ts                 boot, error overlay
  core/   Loop (fixed 120 Hz sim + interpolated render), Input (kb/gamepad/touch → intents), Events (typed bus), math utils, rng
  world/  noise, Terrain (height/normal oracle + chunked meshes), Parks (layout data), Features (kicker/rail meshes), Scenery (instanced trees/rocks), Sky (gradient shader + sun), Lighting
  player/ SkierPhysics (ground/air/rail/crash state machine), TrickTracker, Scoring, SkierRig (procedural character + pose blending)
  fx/     SnowSpray (pooled GPU points), SkiTrails (ring-buffer ribbon), Camera (chase / free / replay cams, trauma shake, FOV)
  audio/  AudioEngine (procedural Web Audio: wind, carve, pop, land, grind, crash, UI, ambience pad)
  replay/ Recorder + Player (60 Hz frames, quantized storage)
  save/   SaveStore (versioned localStorage, settings, bests, medals, best replays)
  ui/     Hud, Menus (title, park select, pause, results, settings, replay bar)
  game/   Game orchestrator, test hooks (render_game_to_text, advanceTime)
```

**Update order (per 1/120 s tick):** input sample → SkierPhysics.step → TrickTracker → Scoring → Events dispatch → Recorder. **Per frame:** interpolate skier transform → SkierRig pose → Camera → FX → Audio params → HUD → render.

**Determinism:** all randomness via seeded mulberry32; `advanceTime(ms)` steps the fixed sim directly so Playwright can drive gameplay without depending on rAF timing; `injectInput()` overrides intents for scripted bot runs.

**Performance budget (integrated GPU, 1080p @ DPR ≤1.5):** < 120 draw calls, < 400k triangles, one 2048 shadow map with a tight frustum following the rider, instanced scenery, terrain chunks frustum-culled, High adds full-screen bloom with its threshold above sunlit snow, cool-shadow/warm-highlight split-tone grading, contrast/saturation and a speed-sensitive vignette before output tone mapping. Low renders directly. Both use a rider-following, texel-snapped shadow camera to reduce shimmer. Quality also changes DPR, shadow size and tree density. These are design budgets, not current measurements.

---

## 3. Physics Plan — Rapier vs custom

| Criterion | Rapier.js | Custom ski model |
| --- | --- | --- |
| Terrain | Heightfield collider; contact normals from triangles (faceted at speed) | Analytic height function → exact smooth normals and curvature at any resolution |
| Ski behaviour | Rigid-body friction is isotropic; carving needs custom anisotropic forces anyway | Anisotropic edge friction is the core model |
| Takeoff | Contact solver can bounce/jitter at lips | Explicit lip detection via `v·n` against next surface normal |
| Rotation | Would fight scripted trick rotation | Trick rotation owned by input model in body frame |
| Rails | Thin capsule contacts are fragile at 20 m/s | Analytic segment projection, perfect lock-on |
| Cost | ~2 MB WASM, async init | ~0 KB, synchronous, deterministic |

**Decision: custom physics.** A skier is one body on a smooth surface; game feel depends on hand-shaped forces that a general solver would only obstruct. Rapier would be reconsidered only for dynamic props (not in scope).

### Model
- **Integrator:** semi-implicit Euler at 120 Hz, accumulator clamped to 0.1 s; render interpolates.
- **Ground forces:** gravity projected on the tangent plane; snow friction `μ·N` (μ 0.04 waxed, 0.35 braking); aerodynamic drag `k·|v|·v` with `k` 0.0018 tuck → 0.0045 upright.
- **Carving:** ski heading `ψ` turns at a rate set by input and speed (`edge` 0..1 eased). Velocity is split into along-ski and lateral components; lateral is removed by edge grip `G = gripBase + edgeAngle·gripEdge`, capped by available normal force — beyond that the ski *skids* (energy loss + spray). Result: fast carved arcs preserve speed, aggressive turns skid and scrub speed.
- **Takeoff:** surface separation or required adhesion exceeding available normal pull launches the rider; deliberate pops add a charge-dependent normal impulse. Kicker lips also receive launch assist. See Unplanned air below for bump handling.
- **Air:** ballistic + light drag. Body angular velocity in body frame eases toward input targets (spin 1.9 rev/s, flip 1.25 rev/s, roll 1.2 rev/s; ×1.25 charged pop; ×0.5 chill). Release → rates decay and an auto-level assist (proportional to remaining airtime) nudges body up toward the predicted landing normal.
- **Landing:** on contact compare body up vs surface normal (tilt) and ski heading vs velocity on plane (yaw error, folded for switch). Grades: stomp / clean / sketchy / crash. Landing on a slope pointing downhill preserves speed; flat landings bleed speed proportional to impact normal velocity ("knuckle" penalty).
- **Rails:** segments with endpoints; capture when rider is within 0.45 m laterally, falling onto it or riding onto it, and heading within 50°. On rail: velocity projected on rail direction, small friction, gravity along rail; A/D rotate slide stance (90° = boardslide style); Space pops off; leaving the end launches into air.
- **Kickers (rev. 2):** the slope profile itself includes each kicker: a near-flat run-in under the deck (grade 0.08), a full-width landing pitched at the landing angle, and a 14 m transition back to the base slope, so landings never end in a counter-slope. The ramp, lip face and deck are added on top as pure height offsets on the local snow (no seams at the stamp edges).
- **Launch assist:** at take-off the rider's speed is scaled (±25 %) toward the speed whose arc meets the landing with the lowest normal impact, between the knuckle and 60 % down the landing; a harder pop aims further down. This keeps big kickers fun without making them automatic.
- **Ground hold:** required normal acceleration above gravity times the vertical normal plus 5.5 m/s^2 of adhesion, plus `bumpAdhesion` away from kicker lips, or separation above 0.35 m triggers takeoff; recovery grace suppresses crest launches.
- **Crash:** procedural tumble — body spins with decaying angular velocity, sliding with high friction; recovers after 1.0 s.

### Course geometry rev 3

- `centerX(z)` combines park meander with authored bends using `shift * (t - sin(2*pi*t)/(2*pi))`, with clamped progress `t`. Curvature eases in and out from zero. Heights, feature positions and course-follow steering share this centre line.
- Rideable side walls rise smoothly between 13 and 27 m from the centre; park wall heights range from 3 to 4.5 m. Berms build only the outside of turns: `abs(curvature) * BERM * ramp`, with `BERM = 12`. The lateral ramp caps at 18 and fades into the hillside; the inside is not excavated.
- Pitches add gradient with eased entry/exit. Natural drops shape the full run into a shallow lip, steep face and steep landing that eases back into the base slope.
- Layout rules: jumps and rails belong on straight sections, with approach and landing clearance; drops also stay clear of bends. Development checks warn about overlaps. Bend shifts/lengths target a curvature cap of approximately 0.019 (`x''` along z); this is an authored-layout limit, not a runtime clamp.
- With neutral steering, moving skis ease toward course direction and back toward the middle. The soft fence response starts 23.5 m from `centerX`, steering/pushing inward.

### Unplanned air

- `hop` marks a crest/bump launch without a pop and away from a kicker lip. Hops suppress spin, flip and roll input and use more forgiving landing limits; severe impact or misalignment can still crash.
- `latch` records steer, flip and roll axes held at an un-popped takeoff, including automatic kicker launches. Each stays ignored until released to neutral and pressed again. A valid late pop clears both `hop` and the latch, enabling deliberate tricks.
- Extra `bumpAdhesion` (3.5 m/s² away from kicker lips) keeps skis attached over rollers, berms and wall edges. Previously, W/A/D held for tuck/carve became flips/spins as soon as bumps launched the rider, causing unintended crashes.
- Regression: `bumps: carving with tuck held over rollers and banks never crashes` in `tests/gameplay.spec.ts` weaves through Larchwood and Bluebird Bends without popping, requires at least one landing and asserts zero crashes in both probes. This is the test contract, not a fresh test result.

---

## 4. Asset Strategy (procedural first, credited CC models where they help)
- **Third-party models:** rider body (Quaternius, rigged) posed procedurally by IK at runtime and dressed via skin-weight vertex colours; snowy pine (Chris Lee) instanced. Both CC BY, credited in CREDITS.md and on the in-game Credits screen. Procedural fallbacks load if a file fails.
- **Terrain:** analytic height (fBm + ridged + sculpted fall line + feature stamps), vertex normals from analytic gradient, custom snow shader (sparkle glints, cool shadow tint, wind-ripple detail normal from noise).
- **Park features:** extruded authored profiles (kicker lip, deck, landing) baked into the heightfield + side walls; rails as metal tubes with posts; boxes with plastic tops; banners/flags as canvas textures.
- **Scenery:** weighted per-park species: downloaded pine (procedural fallback), procedural fir, golden larch, white-barked birch with golden crowns, dead snag and rime-covered ghost. Rocks, lift towers, fences and flood lights are procedural; the sky shader adds procedural clouds.
- **Character:** procedural articulated skier (jacket, pants, helmet, goggles, gloves, skis, poles) with a pose system (crouch, tuck, edge lean, grab poses, arm balance, crash flail). Colours customizable in settings.
- **Textures:** generated at runtime on canvas (snow sparkle, soft particle sprite, sky dither). No external downloads.
- **Audio:** fully synthesized in Web Audio at runtime (noise buffers, filters, oscillators, convolution reverb from generated impulse).
- **Fonts:** system font stack with a heavy italic display style via CSS (no font downloads).

---

## 5. Phased Roadmap
| Phase | Deliverable | Verification |
| --- | --- | --- |
| P0 | Scaffold, docs, test hooks, Pages config | build passes, boot test |
| P1 | Terrain + skier physics on snow + chase camera | speed builds downhill, carve changes heading, screenshot |
| P2 | Kickers, takeoff, air, landing grades, crash | scripted jump: airtime > 1 s, clean vs crash landings |
| P3 | Trick rotation, grabs, naming, scoring, combos | scripted cork 720 produces name + points |
| P4 | Rails/boxes | scripted rail engagement & points |
| P5 | Six parks, progression, saves | medal unlock persists after reload |
| P6 | Snow spray, trails, audio, rig polish, sky/lighting | visual inspection, draw-call budget |
| P7 | Replay + free camera | replay frames play back, free-cam moves |
| P8 | UI polish, touch/gamepad, perf presets, QA, Pages workflow | full Playwright suite, production build |
