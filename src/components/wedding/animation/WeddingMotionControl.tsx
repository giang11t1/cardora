"use client";

import { useState } from "react";

export function WeddingMotionControl() {
  const [paused, setPaused] = useState(false);
  return <button className="wedding-animation-controls" aria-pressed={paused} onClick={() => {
    setPaused(!paused);
    window.dispatchEvent(new CustomEvent("hy-animation-playback", { detail: paused ? "play" : "pause" }));
    document.documentElement.classList.toggle("demo-playback-paused", !paused);
  }}>{paused ? "Tiếp tục hiệu ứng" : "Dừng hiệu ứng"}</button>;
}
