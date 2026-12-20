# Horus desktop wallpapers

Each theme has a portrait image, a 16:10 landscape image and a small, softened
login backdrop for each orientation. The registry is in
[`src/desktop/wallpapers.ts`](../../src/desktop/wallpapers.ts).

| Theme | Asset ID | Portrait source | Landscape source |
| --- | --- | --- | --- |
| Horus | `horus` | Existing dithered Eye of Horus portrait | Approved wide Eye of Horus composition |
| Matte Black | `matte-black` | Supplied full-frame Anubis portrait | Wide Anubis composition based on the supplied image |
| Tokyo Night | `tokyo-night` | Existing dithered night-water portrait | Approved wide composition of the craft and waterfront |
| Carava | `kanagawa` | Supplied full-frame camel-rider portrait | Wide camel-rider composition based on the supplied image |

The Horus and Tokyo Night portrait images and their login backdrops come from
the earlier mood-board set. Permission to use its source photos in Horus was
recorded on 2026-12-18. The new Matte Black and Carava portraits use the supplied
JPEGs with proportional scaling and WebP conversion. The landscape companions
are generated compositions selected for the tablet layout.

## Formats and decoded size

| Filename suffix | Dimensions | Approximate size decoded as RGBA |
| --- | --- | --- |
| `.webp` | 720 × 1280 for Horus and Tokyo Night, 720 × 962 for Matte Black and Carava | 3.52 MiB or 2.64 MiB |
| `-blur.webp` | 90 × 160 for Horus and Tokyo Night, 90 × 120 for Matte Black and Carava | 56.3 KiB or 42.2 KiB |
| `-landscape.webp` | 1280 × 800 | 3.91 MiB |
| `-landscape-blur.webp` | 160 × 100 | 62.5 KiB |

The new desktop variants were proportionally resized from their source files
and encoded with WebP quality 90. The new login backdrops were resized through
24-pixel-wide platform thumbnails and saved as lossless WebP. This keeps the
login backdrop soft at a small decoded size. The sizes above are per bitmap.

Keep all four files per theme when replacing artwork. Carava retains the
`kanagawa` asset filenames and storage ID.
