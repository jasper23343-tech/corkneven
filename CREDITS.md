# Credits

CorkNeven's code, terrain, parks, audio, UI and effects are original. The 3D models
below are third-party work, used under their licenses. Original files are kept in
`assets-src/`; `scripts/prepare-assets.mjs` produces the web copies in `public/models/`.

| Asset | Author | Source | License | Changes |
| --- | --- | --- | --- | --- |
| Rider body ("Animated Base Character", Universal Animation Library) | [Quaternius](https://quaternius.com) | [poly.pizza/m/cwYvO5UauX](https://poly.pizza/m/cwYvO5UauX) · [itch.io](https://quaternius.itch.io/universal-animation-library) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) as listed on Poly Pizza (released by Quaternius as CC0) | Animations removed; posed procedurally at runtime; clothing colours and thickness added from skin weights; helmet and goggles added. |
| Snowman body, when imported ("Snowman on Skis") | [marsmicro](https://sketchfab.com/marsmicro775071) | [sketchfab.com/3d-models/snowman-on-skis-ff2da874e91b445cbe54a512176c2610](https://sketchfab.com/3d-models/snowman-on-skis-ff2da874e91b445cbe54a512176c2610) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Not bundled: Sketchfab only serves it to signed-in accounts. Download it yourself and run `npm run import:snowman -- <file>`; animations are removed, it is rescaled, and it rides on the same physics body as the human rider. Until then the game uses its own built-in snowman. |
| Snowy pine ("Pine Tree with Snow") | Chris Lee | [poly.pizza/m/3pWKPFASEn-](https://poly.pizza/m/3pWKPFASEn-) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | Merged into one vertex-coloured mesh, rescaled, instanced in three proportions. |

Skis, poles, the built-in snowman, rocks, rails, boxes, kickers, gates, fences, lights, sky,
mountains and snow are generated procedurally in code.

All tree species except the pine (fir, larch, birch, snag and ghost), and all terrain,
sky (including clouds) and post-processing effects are original procedural code. The pine
uses the credited downloaded model, with a procedural fallback. No new third-party assets
were added in the maps, bumps and visuals round.
