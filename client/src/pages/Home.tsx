import { FlipperViewer } from "@/components/FlipperViewer";
import { FlipperScreen } from "@/components/FlipperScreen";
import { useState } from "react";

const VIEWS = [
  { key: "model", label: "3D Model" },
  { key: "screen", label: "Screen" },
] as const;

export default function Home() {
  const [view, setView] = useState<(typeof VIEWS)[number]["key"]>("model");
  const showScreen = view === "screen";

  return (
    <div className="h-screen bg-background flex flex-col">
      {/* Masthead */}
      <header className="shrink-0 border-b border-border px-6 md:px-10 py-4 flex items-end justify-between gap-6 rise-in">
        <div className="min-w-0">
          <p className="font-mono text-[10px] tracking-[0.28em] uppercase text-accent mb-1.5">
            Interactive Teardown · No. 01
          </p>
          <h1 className="font-display font-medium text-3xl md:text-[34px] leading-none text-foreground truncate">
            Flipper Zero
          </h1>
        </div>

        {/* View switch */}
        <div className="shrink-0 flex items-center gap-1 border border-border rounded-full p-1 bg-card">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              onClick={() => setView(v.key)}
              className={`px-4 py-1.5 rounded-full font-mono text-[11px] tracking-[0.12em] uppercase transition-colors ${
                view === v.key
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className={`flex-1 min-h-0 ${showScreen ? "overflow-auto" : "overflow-hidden"}`}>
        {showScreen ? (
          <div className="flex justify-center items-start py-10 px-4">
            <FlipperScreen />
          </div>
        ) : (
          <FlipperViewer />
        )}
      </main>

      {/* Spec strip */}
      <footer className="shrink-0 border-t border-border px-6 md:px-10 py-2.5 hidden lg:flex items-center justify-between gap-6 font-mono text-[10px] tracking-[0.18em] uppercase text-muted-foreground whitespace-nowrap">
        <span>100 × 40 × 25 mm · 102 g</span>
        <span>ARM Cortex-M4 · 64 MHz</span>
        <span>1.4″ LCD · 128 × 64 px</span>
        <span>Sub-GHz · NFC · RFID · IR · BLE</span>
      </footer>
    </div>
  );
}
