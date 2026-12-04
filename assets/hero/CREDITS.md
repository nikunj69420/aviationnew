# Hero building textures

The ground school's exterior finish (see `hero.js`).

## Generated here (no third-party content)

Made by `tools/gen_hero_textures.py` from seeded noise. Run it again and the same files come out.
Full size in this folder (desktop); half size in `lite/` (weak devices).

| File | What it is | Size, scale |
|---|---|---|
| `cladding_diff/nor/rough/ao.webp` | Navy aluminium composite panels: 1.5 m x 0.75 m, 10 mm open joints, per-panel tone and gloss, slight oil-canning, worn edges | 2048 x 1024, one tile = 6 m x 3 m |
| `metal_nor/rough.webp` | Brushed anodised aluminium grain (mullions, fins, coping, sign backing, rooftop plant) | 1024 x 1024 |
| `gravel_diff/nor/rough.webp` | Roof ballast over a dark membrane | 2048 x 2048, one tile = 2 m x 2 m |

Weathering (dirt at the base, streaks under ledges) is a shader in `hero.js`, so it has no texture.
The rooms behind the upper and side windows are a shader too ("interior mapping").

## Reused from the site's existing Poly Haven sets (CC0, polyhaven.com)

| Set | Used for |
|---|---|
| `tex/leafy_grass_nor.jpg` | Leaf relief on the clipped hedges |
| `tex/brushed_concrete_nor.jpg`, `tex/brushed_concrete_rough.jpg` | The monument sign's stone base |
| `tex/rectangular_paving_*`, `tex/brushed_concrete_*` | Forecourt paving, planters, steps (unchanged) |
