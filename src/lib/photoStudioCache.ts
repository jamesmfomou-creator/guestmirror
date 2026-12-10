import type { StudioResult } from "@/lib/photoStudio";

// Per-instance memo of retouched photos (nothing is stored anywhere): a photo
// and its ?meta=1 sibling, or the ZIP right after the single files, are
// usually asked for together. Bounded, oldest out first.
const memo = new Map<string, Promise<StudioResult>>();
const MAX_ENTRIES = 40;

export function rememberStudio(key: string, make: () => Promise<StudioResult>): Promise<StudioResult> {
  let p = memo.get(key);
  if (!p) {
    p = make();
    memo.set(key, p);
    p.catch(() => memo.delete(key));
    if (memo.size > MAX_ENTRIES) memo.delete(memo.keys().next().value!);
  }
  return p;
}
