"use client";

import { useEffect } from "react";
import { setLandingVersion } from "@/lib/analytics";

/** Tags the session with the landing version. Rendered before AnalyticsBeacon: its effect runs first, so landing_view carries it. */
export function LandingVersionMark({ version }: { version: string }) {
  useEffect(() => {
    setLandingVersion(version);
  }, [version]);
  return null;
}
