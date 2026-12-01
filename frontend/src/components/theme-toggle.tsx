"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { cn } from "./ui/cn";

type Theme = "light" | "dark";
const EVENT = "kentgoz:theme";

function read(): Theme {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

export function setTheme(theme: Theme): void {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem("kentgoz.theme", theme);
  } catch {
    /* yok say */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Etkin tema (sunucuda "light") */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, read, () => "light");
}

export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={next === "dark" ? "Koyu temaya geç" : "Açık temaya geç"}
      title={next === "dark" ? "Koyu tema" : "Açık tema"}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-fg-2 hover:bg-surface-2",
        className,
      )}
    >
      {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

/** <head> içinde boyamadan önce çalışan tema betiği (FOUC önler) */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("kentgoz.theme");if(!t){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
