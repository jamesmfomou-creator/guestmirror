import type { StudioResult } from "@/lib/photoStudio";
import { normalizedOrder } from "@/lib/transformation";

// The one retouched photo a LOCKED report shows full size (free page, owner's
// brief 2026-12-11): the new cover when the studio changed it, otherwise the
// first photo of the recommended order the studio did change, otherwise the
// cover. Decided on the server (api/photo-studio), from the same light
// measurements the page shows, so the free page and the files it may load
// always agree. The other photos are only served as small tiles until the
// report is unlocked.

export async function showcasePhotoNumber(
  recommendedOrder: unknown,
  images: string[],
  measure: (n: number) => Promise<StudioResult | null>
): Promise<number | null> {
  const order = normalizedOrder(recommendedOrder, images.length).filter((n) => Boolean(images[n - 1]));
  if (order.length === 0) return null;
  for (const n of order) {
    const r = await measure(n).catch(() => null);
    if (r?.changed) return n;
  }
  return order[0];
}
