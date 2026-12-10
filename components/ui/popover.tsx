"use client";

import { useEffect, useId, useRef, useState } from "react";

interface PopoverProps {
  /** Render the trigger. Spread `props` on a button. */
  trigger: (props: { onClick: () => void; "aria-expanded": boolean; "aria-controls": string; "aria-haspopup": "dialog" }, open: boolean) => React.ReactNode;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  align?: "start" | "center" | "end";
  side?: "bottom" | "top";
  className?: string;
  panelClassName?: string;
}

/** A small anchored panel. Closes on outside press and Escape, and hands focus back to its trigger. */
export function Popover({ trigger, children, align = "start", side = "bottom", className = "", panelClassName = "" }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      root.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  return (
    <div ref={root} className={`relative ${className}`}>
      {trigger({ onClick: () => setOpen((o) => !o), "aria-expanded": open, "aria-controls": id, "aria-haspopup": "dialog" }, open)}
      {open && (
        <div
          id={id}
          role="dialog"
          className={`gg-fade-up absolute z-40 rounded-[16px] border border-border bg-surface shadow-float ${side === "bottom" ? "top-full mt-2" : "bottom-full mb-2"} ${align === "start" ? "left-0" : align === "end" ? "right-0" : "left-1/2 -translate-x-1/2"} ${panelClassName}`}
        >
          {typeof children === "function" ? children(close) : children}
        </div>
      )}
    </div>
  );
}
