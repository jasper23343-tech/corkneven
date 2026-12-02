# CorkNeven — progress log

Original prompt: build a high-quality 3D browser freestyle skiing game inspired by cork7.com (original code/assets), Three.js + TS + Vite, GitHub Pages, Playwright testing; prioritise game feel. Name: CorkNeven.

## Skills (installed to ~/.claude/skills after review)
- threejs-game-skills (all 10; director = primary workflow; asset generators unused: procedural-only, no paid APIs)
- develop-web-game (recovered from openai/skills history; removed upstream in #370)
- game-feel, physics-tuning, procedural-gen (awesome-gamedev-agent-skills)
- systematic-debugging, verification-before-completion (superpowers)
- Skipped: wolffe/three.js-skills (WebGPU-only, its own director conflicts), Claude-Code-Game-Studios (full studio framework with hooks/agents — conflicts with director), superpowers' session hooks.

## Decisions
- Custom physics over Rapier (see docs/DESIGN.md §3).
- 120 Hz fixed step, render interpolation; deterministic hooks for tests.
- Analytic terrain oracle shared by physics + mesh; kickers built up, landings dug in and blended.
- Spin settle (PD capture to nearest 180) + self-levelling make releases land cleanly.

## Verified
- Playwright: 12/12 desktop, 12/12 mobile (dev server); 12/12 desktop on production build under /corkneven/.
- Perf (headless GPU Chromium, Glacier start view): ~126 draw calls, ~420k triangles.
- Bundle: 658 KB JS (176 KB gzip).

## Known limits / next
- Audio verified for errors only (headless); tune mix by ear.
- Rider is primitive-based (capsules); a skinned model would raise fidelity.
- Rail balance, butters, gondola, multiplayer not implemented (non-goals).
- Real integrated-GPU FPS not measured on hardware; Performance preset exists.

## Update — models, physics rev. 2, Cork7-style UI (2026-12-01)
- Skills added: freshtechbro/claudedesignskills, donchitos/claude-code-game-studios (framework copied into the session's .claude/).
- Models: Quaternius rider (CC BY 4.0 / CC0) and Chris Lee snowy pine (CC BY 3.0); originals in assets-src/, web copies via scripts/prepare-assets.mjs; CREDITS.md + in-game Credits.
- Physics: kickers baked into the slope profile with full-width landings (no pits/counter-slopes), seam-free stamps, min-impact launch assist, ground adhesion, fence steer-back, fall-line drift only when nearly stopped. Bot: every kicker in all parks lands as a stomp.
- UI after Cork7's layout (own art/wording): home cards (Ride + Enter chip, bests, How to play/Credits), icon top bar (Home/Locker/Controls/Settings), illustrated park map with pins + side panel, side pause menu, HUD with Menu/Esc pill, route minimap, altitude, km to finish, run timer, units setting, hint fade, boot progress bar.
- Forest: 1800 trees on High (was 2200) to stay under 500k triangles.
- Verified: Playwright 24/24 (desktop + mobile) on dev and on the production build under /corkneven/. Perf: 88 calls, ~480k triangles.
- Next: user playtest feedback, then more maps.

## Update — playtest round 1 fixes (2026-12-01)
- Crash loop fixed: getting up on a steep landing used to launch the rider; held W then flipped them into another crash every ~2 s. Now: velocity along the snow, 0.9 s grace (no crest launch, no flip/roll input), get up at 60% of crash speed (9–20 m/s), 1.0 s crash, step clear of obstacles ahead. Regression test watched failing on the old code (second crash 1.9 s later) before passing.
- Rail/box exits: no spin input for 0.3 s after leaving, crash only beyond 100° yaw on rail exits.
- Speed: steep drop-in (+0.36 grade from z −12 to ~40), mu 0.035, drag 0.0042/0.0021. ~67 km/h after 5 s, 85–93 km/h on open pitches.
- Parks: Larchwood 960 m (5 tables, 7 rails), Glacier 1100 m (5 kickers, 7 rails), Big Air 540 m + jib line. Medals rescaled.
- Obstacles: seeded trees/rocks in the run, centre lane (|dx| < 6) always clear, edges only near features; collisions crash. Bots: all parks, zero crashes.
- Locker customizer (body, kits, 8 colours, fit), built-in snowman, importer for the Sketchfab snowman (needs a signed-in download).
- First-person visor (C / View pill), bigger minimap with obstacles.
- Verified: Playwright 26/26 dev + 26/26 production build under /corkneven/. Perf ~492k triangles, 102 calls.

## Update — maps, bumps and visuals (2026-12-02)

- Maps: six parks with updated lengths, medals and unlocks; added Bluebird Bends, Rimewood and Eagle Drops. Weighted tree mixes distinguish each park.
- Geometry: eased bends, rideable walls, capped outside berms (`BERM = 12`), pitches and natural drops with lip, steep face and steep landing. Jumps/rails use straight sections; authored bend curvature targets approximately 0.019.
- Handling: `hop` suppresses trick rotation on unplanned bump airs; `latch` ignores axes held through un-popped takeoffs until released and re-pressed. A valid late pop clears both. Extra bump adhesion, neutral-steering course-follow assist and soft fence response at 23.5 m support banked terrain.
- Visuals: procedural fir, golden larch, white-barked/golden-crowned birch, dead snag and rime-covered ghost; pine retains its credited model. Procedural clouds, texel-snapped shadows and High-only bloom, split-tone grading and vignette; Low renders directly. No new third-party assets.
- Source review confirmed park data, terrain/handling rules, species builders and rendering paths; README, CREDITS and DESIGN now describe them. Runtime visuals and performance were not rechecked in this documentation-only round.
- Regression present: `bumps: carving with tuck held over rollers and banks never crashes` exercises tuck/carving without pops in Larchwood and Bluebird Bends, requires landings and asserts zero crashes. Verified, see below.
- Verification (2026-12-02): Playwright 28/28 on dev and 28/28 against the production build (`PW_PAGES=1`). The bumps regression test was watched failing with the fix disabled (4 crashes, incl. a 0.28 s bump hop) before passing.
- Bots: all six parks finish with 0 crashes (kicker bot and hands-off run; hands-off stays within ~4 m of the line).
- Perf, High quality, 6 s into each park: 134-222 draw calls (incl. shadow + post passes), 338-415k triangles. Perf test now samples mid-run on Glacier (budget < 240 calls, < 500k triangles). Bundle 809 kB (220 kB gzip).
