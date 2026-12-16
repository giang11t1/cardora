"use client";

import { AnimatedElement } from "./AnimatedElement";

export function ParallaxImage({ children }: { children: React.ReactNode }) {
  return <AnimatedElement settings={{ preset: "parallax", intensity: 0.4 }}>{children}</AnimatedElement>;
}
