"use client";

import { useEffect, useRef } from "react";
import { setResultVersionOverride, setTxLayout, track } from "@/lib/analytics";
import { TRANSFORMATION_LAYOUT, TRANSFORMATION_VERSION } from "@/lib/transformation";

/**
 * Marks every analytics event of this page as result_version
 * transformation_v1. Set during render (before any child effect, the page's
 * beacons included) and cleared when the page goes away.
 */
export function TransformationVersionMark() {
  setResultVersionOverride(TRANSFORMATION_VERSION);
  setTxLayout(TRANSFORMATION_LAYOUT);
  useEffect(
    () => () => {
      setResultVersionOverride(null);
      setTxLayout(null);
    },
    []
  );
  return null;
}

const THRESHOLDS = [10, 30, 60, 120, 300];

/**
 * Visible time on the result page (tab in front only), sent once per
 * threshold: result_time_spent { seconds }. A secondary signal -- never a
 * substitute for purchases.
 */
export function ResultTimeSpent({ analysisId, locked }: { analysisId: string; locked: boolean }) {
  const sent = useRef(new Set<number>());
  useEffect(() => {
    let visible = 0;
    let last = Date.now();
    const tick = () => {
      const now = Date.now();
      if (document.visibilityState === "visible") visible += (now - last) / 1000;
      last = now;
      for (const s of THRESHOLDS) {
        if (visible >= s && !sent.current.has(s)) {
          sent.current.add(s);
          track("result_time_spent", { analysisId, seconds: s, locked });
        }
      }
    };
    const id = window.setInterval(tick, 2000);
    const onVis = () => tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [analysisId, locked]);
  return null;
}
