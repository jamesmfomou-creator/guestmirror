"use client";

import {
  useCallback,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

// Before/after slider of the transformation hero (HeroTransformVisual).
// - Automatic: the CSS animation (globals.css .htx-slider, custom property --htx-pos) starts with the first paint,
//   before hydration: original photo first, the retouched one sweeps in, then the handle settles in the middle.
// - Manual: drag anywhere on the photo (mouse, pen, finger) or use the arrow keys on the handle. The first
//   interaction stops the animation for good. touch-action: pan-y keeps vertical page scrolling on phones.
// - prefers-reduced-motion: no animation, the slider rests at 50 % and stays draggable.
export function HeroCompareSlider({
  before,
  after,
  children,
}: {
  before: ReactNode;
  after: ReactNode;
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [pos, setPos] = useState<number | null>(null);

  const fromPointer = useCallback((clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  }, []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    fromPointer(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) fromPointer(e.clientX);
  };
  const stop = () => {
    dragging.current = false;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    const step = e.shiftKey ? 20 : 5;
    const cur = pos ?? 50;
    const next =
      e.key === "ArrowLeft"
        ? cur - step
        : e.key === "ArrowRight"
          ? cur + step
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? 100
              : null;
    if (next === null) return;
    e.preventDefault();
    setPos(Math.min(100, Math.max(0, next)));
  };

  const shown = Math.round(pos ?? 50);
  return (
    <div
      ref={box}
      className="htx-slider absolute inset-0 cursor-ew-resize touch-pan-y select-none"
      data-manual={pos === null ? undefined : ""}
      style={
        pos === null
          ? undefined
          : ({ "--htx-pos": `${pos}%` } as React.CSSProperties)
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      <div className="absolute inset-0">{before}</div>
      <div className="htx-after-layer absolute inset-0">{after}</div>
      {children}
      {/* Divider + handle, following --htx-pos. Moved with a transform on a full-size track (translateX(%) of a
          full-width element = % of the photo), so the movement is not a layout shift. */}
      <div className="htx-track pointer-events-none absolute inset-0">
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-[2px] -translate-x-1/2 bg-white shadow-[0_0_10px_rgba(0,0,0,0.35)]"
        />
        <span
          role="slider"
          tabIndex={0}
          aria-label="Comparer la photo avant et après retouche"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={shown}
          aria-valuetext={`${100 - shown} % de la photo retouchée visible`}
          onKeyDown={onKeyDown}
          className="htx-handle pointer-events-auto absolute top-1/2 left-0 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-foreground shadow-[0_4px_14px_rgba(0,0,0,0.25)] outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <svg
            aria-hidden
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 7l-5 5 5 5M16 7l5 5-5 5" />
          </svg>
        </span>
      </div>
    </div>
  );
}
