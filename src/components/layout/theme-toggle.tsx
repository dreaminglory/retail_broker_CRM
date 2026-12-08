"use client";

import { useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Monitor, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { setThemeAction } from "@/app/(dashboard)/theme-actions";
import { nextTheme, type Theme } from "@/lib/theme";

const ICON = { light: Sun, dark: Moon, system: Monitor } as const;

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Puts the theme on <html> now; the cookie keeps it for the next load. */
function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark" || (theme === "system" && window.matchMedia(DARK_QUERY).matches));
}

/**
 * The sun/moon button in the user block (spec app-polish rule 12, AD-079): cycles light → dark →
 * system, its tooltip naming the next state.
 */
export function ThemeToggle({ theme: initial }: { theme: Theme }) {
  const t = useTranslations("theme");
  const [theme, setTheme] = useState(initial);
  const [seenInitial, setSeenInitial] = useState(initial);
  if (initial !== seenInitial) {
    setSeenInitial(initial);
    setTheme(initial);
  }
  const [pending, startTransition] = useTransition();

  // In `system`, follow the OS while the page is open (the <head> script covers the first paint).
  useEffect(() => {
    if (theme !== "system") return;
    const media = window.matchMedia(DARK_QUERY);
    const follow = () => document.documentElement.classList.toggle("dark", media.matches);
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [theme]);

  const next = nextTheme(theme);
  const label = t("switch", { current: t(theme), next: t(next) });
  const Icon = ICON[theme];

  function onClick() {
    const previous = theme;
    setTheme(next);
    applyTheme(next);
    startTransition(async () => {
      const result = await setThemeAction(next);
      if (!result.success) {
        setTheme(previous);
        applyTheme(previous);
        toast.error(t("error"));
      }
    });
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-label={label}
      title={label}
      className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
