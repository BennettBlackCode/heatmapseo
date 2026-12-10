"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "@phosphor-icons/react";

interface Place {
  x: number;
  top?: number;
  bottom?: number;
}

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  /**
   * How the trigger is built:
   *  - `label` set: the trigger is a button with that accessible name (icon-only triggers).
   *  - `focusable`: the trigger is plain content that becomes a tab stop.
   *  - neither: the children already contain a focusable control.
   */
  label?: string;
  focusable?: boolean;
  /** Panel width in px. It never grows past the screen. */
  width?: number;
  className?: string;
}

const GAP = 8;
/** Roughly the tallest panel we show; used only to decide whether to open upward. */
const ROOM = 200;

/**
 * A description that stays out of the layout until asked for.
 * Opens on hover and on keyboard focus, toggles on tap, closes on Escape,
 * outside press, blur and scroll. The panel is rendered at the top of the
 * document so cards and scroll areas never clip it.
 */
export function Tooltip({ content, children, label, focusable = false, width = 248, className = "" }: TooltipProps) {
  const [place, setPlace] = useState<Place | null>(null);
  const id = useId();
  const anchor = useRef<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const shownAt = useRef(0);
  const open = place !== null;

  const show = () => {
    window.clearTimeout(timer.current);
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom > ROOM || r.top < ROOM;
    if (!open) shownAt.current = Date.now();
    setPlace({ x: r.left + r.width / 2, ...(below ? { top: r.bottom + GAP } : { bottom: window.innerHeight - r.top + GAP }) });
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setPlace(null);
  };
  /** A short grace period, so the pointer can travel from the trigger onto the panel. */
  const hideSoon = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPlace(null), 140);
  };

  useEffect(() => {
    if (!open) return;
    const close = () => setPlace(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (anchor.current?.contains(t) || t?.closest?.("[data-tooltip]")) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const handlers = {
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === "mouse" && show(),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === "mouse" && hideSoon(),
    onFocus: show,
    onBlur: hide,
    // Tap (and click) toggles. A tap focuses first, which already opened it: don't close it straight away.
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!open) show();
      else if (Date.now() - shownAt.current > 300) hide();
    },
    "aria-describedby": open ? id : undefined,
  };
  const setAnchor = (el: HTMLElement | null) => {
    anchor.current = el;
  };

  const panel =
    open &&
    createPortal(
      <div
        id={id}
        role="tooltip"
        data-tooltip
        onPointerEnter={() => window.clearTimeout(timer.current)}
        onPointerLeave={hideSoon}
        className="gg-fade-up fixed z-[90] rounded-[12px] bg-inverse px-3 py-2.5 text-left text-caption leading-[1.5] font-normal tracking-normal whitespace-normal text-inverse-fg normal-case shadow-float"
        style={{
          ["--w" as string]: `min(${width}px, calc(100vw - 16px))`,
          width: "var(--w)",
          left: `clamp(calc(var(--w) / 2 + 8px), ${place.x}px, calc(100vw - var(--w) / 2 - 8px))`,
          translate: "-50% 0",
          top: place.top,
          bottom: place.bottom,
        }}
      >
        {content}
      </div>,
      document.body,
    );

  if (label) {
    return (
      <>
        <button ref={setAnchor} type="button" aria-label={label} {...handlers} className={`inline-grid shrink-0 place-items-center rounded-full text-icon outline-none transition-colors hover:text-fg focus-visible:text-fg focus-visible:ring-2 focus-visible:ring-fg/70 ${open ? "text-fg" : ""} ${className}`}>
          {children}
        </button>
        {panel}
      </>
    );
  }
  return (
    <>
      <span ref={setAnchor} tabIndex={focusable ? 0 : undefined} {...handlers} className={`${focusable ? "cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-fg/70" : ""} ${className || "inline-flex"}`}>
        {children}
      </span>
      {panel}
    </>
  );
}

/** The small (i) next to a metric name. `label` names what it explains. */
export function InfoTip({ label, children, width, className = "" }: { label: string; children: React.ReactNode; width?: number; className?: string }) {
  return (
    <Tooltip content={children} label={`About ${label}`} width={width} className={`size-[18px] ${className}`}>
      <Info weight="fill" className="size-[14px]" />
    </Tooltip>
  );
}

/** A worked sum inside a tooltip: "858 ÷ 121" on the left, the answer on the right. */
export function TipMath({ sum, result }: { sum: string; result: string }) {
  return (
    <span className="mt-2 flex items-baseline justify-between gap-3 border-t border-inverse-fg/20 pt-2 font-mono">
      <span>{sum}</span>
      <span className="font-medium">{result}</span>
    </span>
  );
}
