"use client";

import { motion, useAnimationControls, useInView, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { animationFrames, animationSchema, defaultAnimation, type AnimationSettings } from "@/config/animation-presets";
import { templateAnimationProfiles } from "@/config/template-animation-profiles";
import { useWeddingAnimation } from "./AnimationProvider";
import { useInvitationScroll } from "./use-invitation-scroll";

const subscribeEnvironment = () => () => {};
const needsVisibleFallback = () => new URLSearchParams(window.location.search).get("continuousEditor") === "true" || !("IntersectionObserver" in window);
const serverVisibleFallback = () => false;

export function AnimatedElement({ children, settings, animationId, role = "heading", className = "" }: {
  children: React.ReactNode; settings?: Partial<AnimationSettings>; animationId?: string; role?: "heading" | "photo"; className?: string;
}) {
  const context = useWeddingAnimation();
  const configured = animationId ? context.document.elements[animationId] : undefined;
  const config = animationSchema.parse({ ...defaultAnimation, ...templateAnimationProfiles[context.slug][role], ...configured, ...settings });
  return <AnimationSurface key={`${context.epoch}:${JSON.stringify(config)}`} config={{ ...config, enabled: config.enabled && (config.trigger !== "on-scroll" || context.document.effects.scroll), intensity: config.intensity * context.document.effects.intensity * 2 }} className={className}>{children}</AnimationSurface>;
}

export function AnimationSurface({ config, children, className = "", intersectionAmount }: { config: AnimationSettings; children: React.ReactNode; className?: string; intersectionAmount?: number }) {
  const element = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const context = useWeddingAnimation();
  const inView = useInView(element, { amount: intersectionAmount ?? config.threshold, margin: "0px" });
  const [clicks, setClicks] = useState(0);
  const controls = useAnimationControls();
  const scrollYProgress = useInvitationScroll(element);
  const parallax = useTransform(scrollYProgress, [0, 1], [config.intensity * 24, -config.intensity * 24]);
  const enabled = config.enabled && !reduced;
  const visibleFallback = useSyncExternalStore(subscribeEnvironment, needsVisibleFallback, serverVisibleFallback);
  const ready = config.trigger === "on-load" || config.trigger === "continuous" ? true : config.trigger === "on-click" ? clicks > 0 : visibleFallback || inView;
  const { from, to } = animationFrames(config);
  const frameKey = JSON.stringify({ from, to });
  useEffect(() => {
    if (!enabled) { controls.set(to); return; }
    if (!context.active || context.paused || (!inView && (config.trigger === "continuous" || config.repeat > 0))) { controls.stop(); return; }
    if (ready) {
      if (config.trigger === "on-click" || (config.trigger === "on-scroll" && inView && !visibleFallback)) controls.set(from);
      void controls.start(to);
    } else controls.set(to);
    return () => controls.stop();
  // Serialized frames avoid restarting on unrelated context renders.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ready, clicks, inView, visibleFallback, context.paused, context.active, config.trigger, config.repeat, controls, frameKey]);
  const transition = {
    duration: config.duration, delay: config.delay, ease: config.easing,
    repeat: config.trigger === "continuous" && enabled ? Infinity : config.repeat,
    repeatType: config.direction === "alternate" || ["floating", "bounce"].includes(config.preset) ? "reverse" as const : "loop" as const,
  };
  // Observing a fully clipped element prevents it from reaching its own threshold.
  const clipped = ["clip-reveal", "handwriting", "typewriter"].includes(config.preset);
  return <motion.div ref={element} className={`wedding-animated ${className}`} data-animation={config.preset} data-reveal={enabled && ready && !context.paused ? "true" : "false"}
    initial={false} animate={clipped ? undefined : controls} transition={transition}
    style={{ "--reveal-duration": `${config.duration}s`, "--reveal-delay": `${config.delay}s` } as React.CSSProperties}
    tabIndex={config.trigger === "on-click" && enabled ? 0 : undefined}
    aria-keyshortcuts={config.trigger === "on-click" ? "Enter Space" : undefined}
    onKeyDown={config.trigger === "on-click" ? (event) => {
      if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setClicks((value) => value + 1); }
    } : undefined}
    onClick={config.trigger === "on-click" ? () => setClicks((value) => value + 1) : undefined}>
    {clipped ? <motion.div className="wedding-animation-clip" initial={false} animate={controls} transition={transition}>{children}</motion.div> : config.preset === "parallax" && enabled ? <motion.div style={{ y: parallax }}>{children}</motion.div> : config.preset === "stagger" && enabled ? <motion.div className="wedding-stagger" initial="hidden" animate={ready ? "visible" : "hidden"} variants={{ visible: { transition: { staggerChildren: 0.1 } } }}>{Array.isArray(children) ? children.map((child, index) => <motion.div key={index} variants={{ hidden: { opacity: 0, y: 10 }, visible: { opacity: 1, y: 0 } }}>{child}</motion.div>) : children}</motion.div> : children}
    {config.preset === "svg-draw" && <svg className="wedding-drawn-rule" viewBox="0 0 240 24" aria-hidden="true"><motion.path d="M5 12H95L108 3 120 12 132 3 145 12H235M108 12L120 21 132 12" fill="none" stroke="currentColor" strokeWidth="1.5" initial={false} animate={{ pathLength: reduced || ready ? 1 : 0 }} transition={{ duration: config.duration, delay: config.delay }} /></svg>}
  </motion.div>;
}
