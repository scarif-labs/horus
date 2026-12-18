A set of 15 dithered 1-bit "cabinet of curiosities" seals for Horus profiles. The app tints them with the active theme, so the shipped files are masks, not colour art.

Generated with Venice AI, model `nano-banana-3`, square 1024x1024, one image per subject with this prompt:

> Square app avatar icon, 1-bit dithered pixel art (Atkinson dithering, visible pixel grid, about 48x48 pixel resolution upscaled crisp), a single {subject} centered, rendered in warm off-white #EDE8D0 dithering on a flat near-black #15151C background, with exactly one small detail in gold #E6C384. Minimal, iconic, bold silhouette readable at small size, no text, no frame, no border, generous padding.

The moth, moon and key came from a slightly earlier wording of the same prompt.

Subjects (id: subject, gold detail):
1. moth: moth with spread wings, gold body mark
2. moon: crescent moon, gold four-point star
3. key: ornate skeleton key, gold bow stud
4. quill: feather quill, gold nib
5. seashell: spiral nautilus-style shell, gold spiral centre
6. crystal: quartz crystal cluster, gold sparkle
7. hourglass: hourglass, gold sand stream
8. skull: human skull, gold tooth
9. candle: dripping candle, gold flame
10. potion: round potion flask with cork, gold label sparkle
11. lantern: oil lantern, gold flame
12. bell-jar: glass bell jar, gold rose
13. book: closed leather book, gold cover diamond
14. bird-skull: bird skull, gold ring on the beak
15. scales: balance scales, gold pivot

Processing (`process_seals.py <dir of generated PNGs>`):
- Each pixel's coverage is its brightest channel ramped from just above the background (70) to the ink tone (190), so faint glows drop out. Warm hue (15-62 degrees) with saturation above ~0.24-0.34 is gold; everything else is ink. The ink mask is coverage times (1 - gold weight), the accent mask is coverage times gold weight.
- The subject is cropped to the bounding box of solid pixels and scaled so its longer side spans 74% of the tile, centred.
- Masks are area-resampled (the dither averages into tone at small sizes instead of aliasing) and their alpha steepened around 50% so edges stay crisp.
- Output: `assets/avatars/<id>-ink{,@2x,@3x}.png` and `<id>-accent{,@2x,@3x}.png` at 96/192/288 px, white RGB with alpha, coloured by `tintColor` (theme ink and accent) in `src/ui/ProfileAvatar.tsx`. The 512 px RGB masters here are the same crop on the original background.
