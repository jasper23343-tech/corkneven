# CorkNeven

A browser freestyle-skiing game: carve for speed, pop off the lip, throw off-axis corks, grab, stomp the landing and link features into one scoring line. Three.js + TypeScript + Vite, fully static, deployable to GitHub Pages. No backend and no paid APIs. Terrain, park features, textures and audio are generated at runtime; the rider body and the pine tree are free third-party models (CC BY) listed in [CREDITS.md](CREDITS.md).

All code, procedural art, park layouts, trick tables and point values are original; third-party models are credited below.

## Play locally

```bash
npm install
npm run dev        # http://127.0.0.1:5188
```

## Controls

| Key | On snow | In the air |
| --- | --- | --- |
| A / D | Carve | Spin |
| W | Tuck | Frontflip (+A/D = bio) |
| S | Brake | Backflip (+A/D = cork) |
| ← / → | — | Roll (+A/D = flatspin) |
| Space | Hold to load, release to pop | (late pop window just after the lip) |
| ↓ | — | Hold at the lip: chill (half-speed style) |
| Shift / Q / E | — | Mute / Tail / Japan grab (hold ≥ 0.3 s) |
| On rails | A / D rotate the slide, Space pops off | |
| R / Esc or P / V | Restart / Pause / Free camera | |
| C | First-person visor ↔ chase camera | |

Unplanned bump hops suppress trick rotation. At an un-popped takeoff, held rotation inputs are ignored until released and pressed again; a valid late pop clears this latch.

The **Menu** pill (top right) also pauses, which is how you pause on touch screens.

Gamepad (standard mapping) and touch controls (stick + POP/GRAB) are supported.

## Features

- Custom ski physics at 120 Hz: anisotropic edge grip (carve vs skid), drag/friction momentum, lip detection, charged pops, ballistic flight, body-frame rotation integration (real off-axis corks), spin settle assist, landing tilt/yaw/impact grading, procedural crash tumble.
- Trick system: spins, flips, corks, bios, flatspins, doubles, switch, chill, three grabs, rails/boxes with stance swaps; variety decay, line multiplier, banking.
- Six seeded parks with distinct lighting and weighted tree mixes; medals unlock parks (see below).
- Curved, banked courses with rideable side walls, outside berms, steep pitches, rollers and natural drops.
- Park-specific forests: pine, fir, golden larch, white-barked birch with golden crowns, dead snags and rime-covered ghosts.
- Procedural clouds and texel-snapped shadows; High quality adds bloom above sunlit-snow brightness, cool-shadow/warm-highlight grading and a vignette. Low quality renders directly.
- Snow spray particles, carved ski trails, sparkle snow shader with micro-relief and corduroy, instanced forest, flood-lit night park.
- Procedural Web Audio: wind, carve hiss, rail grind, pops, landings, crashes, trick chimes, ambient pad.
- Replays (30 Hz, scrub, slow-mo, chase/orbit/trackside cameras, best replay saved per park) and a free camera.
- Steep drop-ins, trees and rocks in the run (hitting one is a crash), and quick get-ups that keep your speed. Neutral-steering course-follow assist and soft fence steer-back at 23.5 m from the course centre support banked terrain.
- Locker: Rider or Snowman body, five kits (incl. a baggy two-tone Freeride kit), eight colour pickers, slim/regular/baggy fit.
- First-person visor view (C) with compass, pitch ladder and readouts.
- Menus and HUD: home screen with Ride / Locker / Controls / Settings, an illustrated park map with a detail panel, a route minimap with altitude and distance to finish, run timer, km/h or mph.
- Persistent local saves (settings, bests, medals, replays) in `localStorage`.

## Parks

Lengths are finish-gate z positions in metres. Unlocks require at least the listed medal.

- **Larchwood** (`larchwood`): 1,400 m; five tables, boxes/rails, bends and rollers; larch/pine/birch; open initially.
- **Bluebird Bends** (`bends`): 1,170 m; S-turns, rollers, three kickers and boxes/rails; pine/fir/birch; Larchwood bronze.
- **Glacier Line** (`glacier`): 1,520 m; five kickers, rails, banked chutes and steep pitches; fir/pine/snag; Larchwood bronze.
- **Rimewood** (`rimewood`): 1,180 m; three kickers, rails, wave trains and steep chutes; ghost/fir/snag; Glacier Line bronze.
- **Eagle Drops** (`drops`): 1,250 m; four natural drops, three tables and rails; fir/snag/larch; Rimewood bronze.
- **Neven Big Air** (`bigair`): 560 m; banked drop-in, one large kicker and a box/rail exit under floodlights; pine/fir; Glacier Line bronze.

## Tests

```bash
npm test                         # desktop + mobile Chromium
npm run test:gameplay            # gameplay suite only
PW_PAGES=1 npm test -- --project=desktop-chrome   # production build served under /corkneven/
```

The gameplay suite drives the deterministic simulation (`window.advanceTime`, `window.probe`) and asserts momentum, carving, airtime, landing grades, trick names, rails, crashes, finish/results, save persistence, park unlocks, replay and free camera. Screenshots land in `artifacts/screens/`.

## Deploy to GitHub Pages

1. Push this folder to a GitHub repository (default branch `main`).
2. In the repository settings → Pages, set **Source: GitHub Actions**.
3. The workflow in `.github/workflows/deploy.yml` builds, runs the Playwright suite and publishes `dist/`.

`vite.config.ts` uses `base: './'`, so the build works from any Pages sub-path.

## Credits

See [CREDITS.md](CREDITS.md). Models: Quaternius (rider body), Chris Lee (snowy pine).

### Adding the Sketchfab snowman

"Snowman on Skis" by marsmicro (CC BY 4.0) needs a signed-in Sketchfab download, so it is not bundled.
Download it (glTF or GLB), unzip, then:

```bash
npm run import:snowman -- path/to/scene.gltf          # add 3.1416 if it faces backwards
```

Pick **Snowman** in the Locker. Delete the `snowman` entry in `public/models/extra.json` to return to the built-in one.

## Docs

- [docs/DESIGN.md](docs/DESIGN.md) — game design document, architecture, physics plan (Rapier vs custom), asset strategy, roadmap.
- [artifacts/game-progress.md](artifacts/game-progress.md) — progress log and next steps.
