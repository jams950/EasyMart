import { Moon, Sun } from "lucide-react";
import { setA11y, useA11y } from "@/hooks/a11y";
import { cn } from "@/utils/format";

/** Sun/moon button that switches between the light (default) and dark themes. Saved on this device. */
export function ThemeToggle({ className }: { className?: string }) {
  const { darkMode } = useA11y();
  return (
    <button type="button" onClick={() => setA11y({ darkMode: !darkMode })} aria-pressed={darkMode}
      aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"} title={darkMode ? "Light mode" : "Dark mode"}
      className={cn("grid h-9 w-9 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-heading", className)}>
      {darkMode ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
    </button>
  );
}
