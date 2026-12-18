# Horus Desktop Wallpapers (Tentative)

These 4 theme wallpapers (`horus`, `matte-black`, `tokyo-night`, `kanagawa`) and
their 1/8-scale pre-blurred login backdrops (`*-blur.webp`) are tentative
built-in assets for the Horus Desktop shell.

## Asset format & RAM budget

- **Desktop wallpapers (`*.webp`)**: `720×1280` (9:16 portrait), lossless WebP (`~36–41 KB` on disk).
- **Login backdrops (`*-blur.webp`)**: `90×160` (1/8-scale) with Gaussian blur pre-baked into lossless WebP (`~5–9 KB` on disk, `~29–58 KB` decoded in RAM — eliminating ~20 MB live GPU blur FBOs on low-RAM devices).

## Replacing wallpapers

All wallpaper references are isolated to [`src/desktop/wallpapers.ts`](../../src/desktop/wallpapers.ts).
Swap any `*.webp` and `*-blur.webp` pair here (or update the registry map in
`src/desktop/wallpapers.ts`) without touching desktop layout or theme code.

## Horus wallpaper source

`horus.webp` is a 9:16 crop of a photo from the project's mood board (an eye
framed by a riveted steel Eye of Horus), Atkinson-dithered at 360×640 to a
13-colour palette built from the Horus theme tokens plus steel and navy, then
scaled ×2 nearest-neighbour so each dot is a crisp 2×2 block. It is stored as
lossless WebP (~37 KB) because lossy encoding smears the dither. The top and
bottom are burned down slightly so the macOS layout's widget cards and dock
stay readable. `horus-blur.webp` is the same frame at 1/8 scale with a baked
Gaussian blur.

**Rights:** the source photos are not ours. Their creator gave permission to use
them in Horus on 2026-12-18.

## Other theme wallpapers

The other three themes use frames from the same mood board
(`horus inspo/brandbird(N).jpg`, 1864×2492 each), so all four read as one set:

| Theme | Source | Crop |
| --- | --- | --- |
| `matte-black` | `brandbird(18).jpg`: black monolith doorway in a carved wall | full height, centred at 55% x |
| `tokyo-night` | `brandbird(14).jpg`: white craft on night water | 86% height from 14% down, centred at 47% x, so the craft sits mid-screen |
| `kanagawa` | `brandbird(17).jpg`: cloaked camel riders, arch and pyramid at dusk | full height, centred at 55% x |

Each one goes through the same pipeline as `horus.webp`, except the colour is
replaced instead of kept: crop to 9:16 and downscale to 360×640, take
luminance (1st–99.7th percentile stretch), burn the top 25% and bottom 30%
down for the widget cards and dock, gradient-map the luminance onto a ramp of
the theme's tokens, Atkinson-dither to that ramp plus two accents (12
colours), then scale ×2 nearest-neighbour and save lossless.

- **Matte Black**: neutral graphite ramp (`#08080A` to `#F3F2EF`) with 22% of
  the original colour blended back in, so lit stone can land on the
  `#E68E0D` amber accent.
- **Tokyo Night**: navy ramp through `#3D59A1` and a violet midtone to
  `#7AA2F7` / `#E2E8FF`, plus `#BB9AF7` and `#E0AF68`.
- **Caravan** (id `kanagawa`): sumi ink and wave blues (`#16161D`, `#223249`, `#2D4F67`)
  rising to old paper (`#C8C093`, `#DCD7BA`) for an ink-wash / woodblock look;
  the bright sky gets a stronger top burn so the widgets stay legible.

`*-blur.webp` is the dithered 360×640 frame downscaled to 90×160 with a
Gaussian blur (radius 3), saved lossless.
