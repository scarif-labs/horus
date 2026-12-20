# Horus desktop wallpapers

Each theme has a portrait image, a 16:10 landscape image and a small, softened
login backdrop for each orientation. The registry is in
[`src/desktop/wallpapers.ts`](../../src/desktop/wallpapers.ts).

| Theme | Asset ID | Portrait source | Landscape source |
| --- | --- | --- | --- |
| Horus | `horus` | Dithered Eye of Horus portrait extended above the brow | Approved wide Eye of Horus composition |
| Matte Black | `matte-black` | Supplied Anubis portrait with extra headroom | Wide Anubis composition based on the supplied image |
| Tokyo Night | `tokyo-night` | Existing dithered night-water portrait | Approved wide composition of the craft and waterfront |
| Carava | `kanagawa` | Supplied camel-rider portrait with an extended sky | Wide camel-rider composition based on the supplied image |

The Horus and Tokyo Night portrait sources come from the earlier mood-board set.
Permission to use its source photos in Horus was recorded on 2026-12-18. The
Matte Black and Carava portraits use supplied artwork. The Horus, Matte Black,
and Carava portraits extend the original framing upward so the subjects clear
the desktop widgets on tall screens. The landscape companions are compositions
selected for the tablet layout.

## Formats and decoded size

| Asset | Dimensions | Approximate size decoded as RGBA |
| --- | --- | --- |
| Horus portrait | 887 × 1774 | 6.00 MiB |
| Matte Black and Carava portraits | 941 × 1672 | 6.00 MiB |
| Tokyo Night portrait | 720 × 1280 | 3.52 MiB |
| Horus landscape and Tokyo Night landscape | 1280 × 800 | 3.91 MiB |
| Matte Black and Carava landscapes | 1536 × 960 | 5.63 MiB |
| Horus portrait blur | 90 × 180 | 63.3 KiB |
| Other portrait blurs | 90 × 160 | 56.3 KiB |
| All landscape blurs | 160 × 100 | 62.5 KiB |

The extended portraits and the Matte Black and Carava landscape variants are
encoded at WebP quality 93. Their matching login backdrops are downsampled
from the artwork, softened with a Gaussian blur, and saved as lossless WebP.
The sizes above are per bitmap.

Keep all four files per theme when replacing artwork. Carava retains the
`kanagawa` asset filenames and storage ID.
