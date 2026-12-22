import { FlipperViewer, type Mode } from "@/components/FlipperViewer";
import { useState } from "react";

const VIEWS: { key: Mode; label: string }[] = [
  { key: "explore", label: "Take apart" },
  { key: "use", label: "Use it" },
];

export default function Home() {
  const [mode, setMode] = useState<Mode>(() => (location.hash === "#explore" ? "explore" : "use"));

  return (
    <div className="h-dvh bg-background flex flex-col">
      <header className="shrink-0 px-6 md:px-10 pt-4 md:pt-5 pb-3 md:pb-4 flex items-end justify-between gap-6">
        <h1 className="font-display font-medium text-[24px] md:text-[38px] leading-none pb-2 md:pb-0 text-foreground whitespace-nowrap">Flipper Zero</h1>
        <nav className="shrink-0 flex items-center gap-4 md:gap-6" aria-label="View">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              aria-pressed={mode === v.key}
              onClick={() => {
                setMode(v.key);
                history.replaceState(null, "", `#${v.key}`);
              }}
              className={`min-h-11 px-1 text-[16px] md:text-[17px] border-b-[3px] transition-colors ${
                mode === v.key ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {v.label}
            </button>
          ))}
        </nav>
      </header>
      <main className="flex-1 min-h-0">
        <FlipperViewer mode={mode} />
      </main>
    </div>
  );
}
