import { zoomImageAt, type ImageSize, type ImageTransform } from "./image-transform.ts";

export type ImageTouchPoint = { identifier: number; clientX: number; clientY: number };
export function imageTouchGesture(points: readonly ImageTouchPoint[]) {
  const [a, b] = points;
  if (!a) return null;
  return { x: b ? (a.clientX + b.clientX) / 2 : a.clientX, y: b ? (a.clientY + b.clientY) / 2 : a.clientY,
    distance: b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0 };
}

export function attachImageTouchGestures(element: HTMLElement, options: {
  getValue: () => ImageTransform;
  getSize: () => { frame: ImageSize; image: ImageSize };
  onChange: (value: ImageTransform) => void;
  maximumScale?: number;
  alwaysActive?: boolean;
  isEnabled?: () => boolean;
  initialTouches?: ImageTouchPoint[];
  onSingleTap?: () => void;
  onDoubleTap?: (x: number, y: number) => void;
  onSwipe?: (offset: number) => void;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
}) {
  const view = element.ownerDocument.defaultView!;
  let previous = imageTouchGesture(options.initialTouches ?? []);
  let start = previous;
  let moved = !!previous?.distance;
  let pinching = !!previous?.distance;
  let lastTap: { x: number; y: number; time: number } | null = null;
  let tapTimer = 0;
  let suppressClickUntil = 0;
  const active = () => options.alwaysActive || options.getValue().scale > 1;
  const claim = (event: Event) => { if (event.cancelable) event.preventDefault(); event.stopPropagation(); };
  const down = (event: TouchEvent) => {
    if (options.isEnabled?.() === false) return;
    view.clearTimeout(tapTimer);
    const next = imageTouchGesture(Array.from(event.touches));
    if (!next) return;
    if (event.touches.length > 1 || active()) { claim(event); options.onGestureStart?.(); }
    if (event.touches.length > 1) {
      pinching = true; moved = true; lastTap = null; view.clearTimeout(tapTimer);
    } else if (!previous) { start = next; moved = false; pinching = false; }
    previous = next;
  };
  const move = (event: TouchEvent) => {
    if (options.isEnabled?.() === false) return;
    const next = imageTouchGesture(Array.from(event.touches));
    if (!next || !previous) return;
    if (start && Math.hypot(next.x - start.x, next.y - start.y) > 6) moved = true;
    if (next.distance > 0 || active() || pinching) {
      claim(event);
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const { frame, image } = options.getSize();
      let value = options.getValue();
      if (next.distance > 0 && previous.distance > 0) {
        value = zoomImageAt(value, value.scale * next.distance / previous.distance,
          (previous.x - rect.left) / rect.width - 0.5, (previous.y - rect.top) / rect.height - 0.5,
          frame, image, options.maximumScale);
      }
      options.onChange({ ...value, positionX: value.positionX + (next.x - previous.x) / rect.width,
        positionY: value.positionY + (next.y - previous.y) / rect.height });
    }
    previous = next;
  };
  const up = (event: TouchEvent) => {
    if (options.isEnabled?.() === false) return;
    if (!previous) return;
    if (pinching || active()) claim(event);
    if (event.touches.length) { previous = imageTouchGesture(Array.from(event.touches)); return; }
    if (!pinching && event.changedTouches.length) {
      const point = event.changedTouches[0];
      previous = { x: point.clientX, y: point.clientY, distance: 0 };
      if (start && Math.hypot(previous.x - start.x, previous.y - start.y) > 6) moved = true;
    }
    suppressClickUntil = Date.now() + 800;
    if (event.type !== "touchcancel" && !moved && !pinching && start) {
      const now = Date.now();
      const double = lastTap && now - lastTap.time < 350 && Math.hypot(start.x - lastTap.x, start.y - lastTap.y) < 24;
      if (double) {
        claim(event); view.clearTimeout(tapTimer);
        const rect = element.getBoundingClientRect();
        options.onDoubleTap?.((start.x - rect.left) / rect.width - 0.5, (start.y - rect.top) / rect.height - 0.5);
        lastTap = null;
      } else {
        lastTap = { ...start, time: now };
        if (options.onSingleTap && !active()) tapTimer = view.setTimeout(() => options.onSingleTap?.(), 350);
      }
    } else if (event.type !== "touchcancel" && !pinching && !active() && start) {
      lastTap = null;
      const dx = previous.x - start.x, dy = previous.y - start.y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) options.onSwipe?.(dx < 0 ? 1 : -1);
    } else { lastTap = null; view.clearTimeout(tapTimer); }
    previous = null; start = null; pinching = false;
    options.onGestureEnd?.();
  };
  const click = (event: MouseEvent) => { if (Date.now() < suppressClickUntil) claim(event); };
  const gesture = (event: Event) => { if (previous?.distance || active()) claim(event); };
  // Non-passive touch listeners can claim a second contact without disabling single-finger page/strip scrolling.
  element.addEventListener("touchstart", down, { passive: false });
  element.addEventListener("touchmove", move, { passive: false });
  element.addEventListener("touchend", up, { passive: false });
  element.addEventListener("touchcancel", up, { passive: false });
  element.addEventListener("click", click, true);
  element.addEventListener("gesturestart", gesture, { passive: false });
  element.addEventListener("gesturechange", gesture, { passive: false });
  return () => {
    view.clearTimeout(tapTimer);
    element.removeEventListener("touchstart", down); element.removeEventListener("touchmove", move);
    element.removeEventListener("touchend", up); element.removeEventListener("touchcancel", up);
    element.removeEventListener("click", click, true);
    element.removeEventListener("gesturestart", gesture); element.removeEventListener("gesturechange", gesture);
    previous = null;
  };
}
