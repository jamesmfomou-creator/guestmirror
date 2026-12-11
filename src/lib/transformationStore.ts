"use client";

import { useSyncExternalStore } from "react";

// Small client-side store shared by the transformation result page and the
// site header (no context provider: the header lives in the root layout).
//   - headerAction: on a LOCKED transformation result, the header's
//     "Tester mon annonce" becomes "Récupérer mon annonce" (same purchase, the
//     paywall of THIS report). Every other page keeps the usual CTA.
//   - studio: how many photos the studio really retouched, once measured, so
//     the paywall never promises more retouched photos than exist.

export interface HeaderAction {
  label: string;
  /** Narrow phones (< 390 px): a shorter label, so the button stays inside the header. */
  shortLabel?: string;
  onClick: () => void;
}
export interface StudioCounts {
  total: number;
  retouched: number;
}

let headerAction: HeaderAction | null = null;
let studio: StudioCounts | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function setHeaderAction(a: HeaderAction | null) {
  headerAction = a;
  emit();
}
export function useHeaderAction(): HeaderAction | null {
  return useSyncExternalStore(subscribe, () => headerAction, () => null);
}

export function setStudioCounts(c: StudioCounts | null) {
  if (studio?.total === c?.total && studio?.retouched === c?.retouched) return;
  studio = c;
  emit();
}
export function useStudioCounts(): StudioCounts | null {
  return useSyncExternalStore(subscribe, () => studio, () => null);
}
