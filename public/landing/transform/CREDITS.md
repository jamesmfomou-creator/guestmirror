# Transformation hero media

- `loft-chambre-*`: Pexels photo 30767888, "Cozy Modern Bedroom in Santa Teresa, Brazil", by Jonathan Borba
  (https://www.pexels.com/photo/30767888/). Original 8192x5464, downloaded at 2000 px wide.

Pexels licence: free commercial use (websites, ads, marketing), modification allowed, no attribution required. The
landing credits the photographer anyway.

- `loft-chambre-avant-*`: the original photo, cropped to 4:3.
- `loft-chambre-gm-*`: the same photo after GuestMirror's photo studio (`enhancePhoto`, src/lib/photoStudio.ts,
  maxDimension 1800, quality 95, fullChroma), same 4:3 crop, so the slider lines up. Measured impact 73/100.
  Studio notes: "Photo éclaircie", "Contraste local renforcé". Mean luminance 99 → 131 (0–255).

Nothing is added to or removed from the room.

History (2026-12-12):
1. Villa pair (Pexels 31817155 / 31817156, Ahmet ÇÖTÜR): two different photos (new cover). Replaced because the
   advisor wanted the same photo before/after.
2. Living room, Pexels 30580637 (Karolina K), impact 40, luminance 157 → 161. Replaced because the difference was not
   visible enough.
3. This loft bedroom, chosen among ~70 Pexels candidates run through the studio: the largest visible change on a real
   photo (one higher score was a watermarked 3D render, rejected).
