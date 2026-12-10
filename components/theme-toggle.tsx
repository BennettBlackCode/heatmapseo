"use client";

import { useTheme } from "next-themes";
import { Moon, Sun } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";

/** One button: light to dark and back. The icon is picked in CSS, so there is nothing to wait for. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button
      type="button"
      aria-label="Switch theme"
      title="Switch theme"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      className={`grid size-[34px] shrink-0 place-items-center rounded-lg text-fg-subtle transition-colors hover:bg-line hover:text-accent-strong ${focusRing} ${className}`}
    >
      <Moon className="size-[18px] dark:hidden" />
      <Sun className="hidden size-[18px] dark:block" />
    </button>
  );
}
