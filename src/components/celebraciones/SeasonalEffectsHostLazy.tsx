"use client";

import dynamic from "next/dynamic";

const SeasonalEffectsHost = dynamic(
  () => import("./components/SeasonalEffectsHost"),
  { ssr: false },
);

export default function SeasonalEffectsHostLazy() {
  return <SeasonalEffectsHost />;
}
