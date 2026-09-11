import { useState } from "react";
import { ChevronUp, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

type ScreenMode = "main" | "nfc" | "rfid" | "ir" | "sub_ghz" | "bluetooth" | "settings" | "about";

interface MenuItem {
  label: string;
  mode: ScreenMode;
}

const MAIN_MENU_ITEMS: MenuItem[] = [
  { label: "NFC", mode: "nfc" },
  { label: "RFID", mode: "rfid" },
  { label: "Infrared", mode: "ir" },
  { label: "Sub-GHz", mode: "sub_ghz" },
  { label: "Bluetooth", mode: "bluetooth" },
  { label: "Settings", mode: "settings" },
  { label: "About", mode: "about" },
];

interface ScreenContent {
  title: string;
  content: string[];
  actions?: string[];
}

const SCREEN_CONTENT: Record<ScreenMode, ScreenContent> = {
  main: {
    title: "Flipper Zero",
    content: ["Main Menu", "Navigate with UP/DOWN", "Press OK to select"],
    actions: [],
  },
  nfc: {
    title: "NFC",
    content: ["NFC Reader/Writer", "", "Ready to scan", "Place card nearby"],
    actions: ["Read", "Write", "Emulate"],
  },
  rfid: {
    title: "RFID",
    content: ["RFID Reader", "", "Frequency: 125kHz", "Ready to scan"],
    actions: ["Read", "Emulate"],
  },
  ir: {
    title: "Infrared",
    content: ["Infrared Control", "", "TV Remote Mode", "Ready to learn"],
    actions: ["Learn", "Send", "Test"],
  },
  sub_ghz: {
    title: "Sub-GHz",
    content: ["Sub-GHz Receiver", "", "Frequency: 433MHz", "Scanning..."],
    actions: ["Scan", "Transmit"],
  },
  bluetooth: {
    title: "Bluetooth",
    content: ["Bluetooth Module", "", "Status: Ready", "Scanning devices..."],
    actions: ["Connect", "Scan"],
  },
  settings: {
    title: "Settings",
    content: ["Settings Menu", "", "Display", "Sound", "System"],
    actions: ["Adjust", "Back"],
  },
  about: {
    title: "About",
    content: ["Flipper Zero", "Version: 1.0", "Battery: 100%", "© Flipper Devices"],
    actions: ["OK"],
  },
};

/* Authentic amber-tinted monochrome LCD look */
const LCD_INK = "#3A3120";

export function FlipperScreen() {
  const [currentMode, setCurrentMode] = useState<ScreenMode>("main");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isInMenu, setIsInMenu] = useState(true);

  const screenContent = SCREEN_CONTENT[currentMode];

  const handleUp = () => {
    if (isInMenu) {
      setSelectedIndex((prev) => (prev - 1 + MAIN_MENU_ITEMS.length) % MAIN_MENU_ITEMS.length);
    }
  };

  const handleDown = () => {
    if (isInMenu) {
      setSelectedIndex((prev) => (prev + 1) % MAIN_MENU_ITEMS.length);
    }
  };

  const handleOk = () => {
    if (isInMenu && currentMode === "main") {
      const selectedItem = MAIN_MENU_ITEMS[selectedIndex];
      setCurrentMode(selectedItem.mode);
      setIsInMenu(false);
      setSelectedIndex(0);
    }
  };

  const handleBack = () => {
    if (!isInMenu) {
      setCurrentMode("main");
      setIsInMenu(true);
      setSelectedIndex(0);
    }
  };

  const padButton =
    "w-11 h-11 rounded-full grid place-items-center transition-transform active:scale-95 select-none";

  return (
    <div className="w-full max-w-sm rise-in">
      {/* Device card */}
      <div className="bg-card border border-border rounded-2xl px-7 pt-6 pb-7 shadow-[0_24px_48px_-32px_rgba(45,36,20,0.45)]">
        <p className="font-mono text-[10px] tracking-[0.28em] uppercase text-muted-foreground text-center mb-4">
          Screen Simulator
        </p>

        {/* LCD */}
        <div
          className="rounded-lg border-[3px] bg-gradient-to-b from-[#FAEECC] to-[#F4E3B2] px-4 py-3 font-mono text-[12px]"
          style={{ borderColor: LCD_INK, color: LCD_INK }}
        >
          {/* LCD header */}
          <div
            className="flex items-center justify-between pb-1.5 mb-2 border-b"
            style={{ borderColor: LCD_INK }}
          >
            <span className="font-medium tracking-wide">{screenContent.title}</span>
            <span className="text-[10px] tracking-widest">BAT 100%</span>
          </div>

          {/* LCD body */}
          {isInMenu && currentMode === "main" ? (
            <div>
              {MAIN_MENU_ITEMS.map((item, index) => (
                <div
                  key={item.mode}
                  className="px-2 py-[3px] flex items-center gap-2"
                  style={
                    index === selectedIndex
                      ? { backgroundColor: LCD_INK, color: "#F7ECC8" }
                      : undefined
                  }
                >
                  <span className="text-[10px]">{index === selectedIndex ? "▶" : " "}</span>
                  {item.label}
                </div>
              ))}
            </div>
          ) : (
            <div className="min-h-[120px]">
              {screenContent.content.map((line, index) => (
                <div key={index} className="px-2 py-[3px]">
                  {line || " "}
                </div>
              ))}
              {screenContent.actions && screenContent.actions.length > 0 && (
                <div className="px-2 pt-2 text-[10px] tracking-widest opacity-75">
                  [{screenContent.actions.join("] [")}]
                </div>
              )}
            </div>
          )}

          {/* LCD footer */}
          <div
            className="mt-2 pt-1.5 border-t text-center text-[10px] tracking-widest"
            style={{ borderColor: LCD_INK }}
          >
            {isInMenu && currentMode === "main" ? "↑↓ SELECT · OK ENTER" : "← BACK TO MENU"}
          </div>
        </div>

        {/* D-pad — OK sits in the center, like on the real device */}
        <div className="mt-7 grid grid-cols-3 gap-2 w-fit mx-auto">
          <span />
          <button onClick={handleUp} title="Up"
            className={`${padButton} bg-accent text-accent-foreground hover:brightness-105`}>
            <ChevronUp size={18} />
          </button>
          <span />

          <button onClick={handleBack} title="Back"
            className={`${padButton} bg-accent text-accent-foreground hover:brightness-105`}>
            <ChevronLeft size={18} />
          </button>
          <button onClick={handleOk} title="OK"
            className={`${padButton} bg-foreground text-background font-mono text-[11px] tracking-widest`}>
            OK
          </button>
          <button disabled title="Right (unused)"
            className={`${padButton} bg-secondary text-muted-foreground cursor-not-allowed`}>
            <ChevronRight size={18} />
          </button>

          <span />
          <button onClick={handleDown} title="Down"
            className={`${padButton} bg-accent text-accent-foreground hover:brightness-105`}>
            <ChevronDown size={18} />
          </button>
          <span />
        </div>

        {/* Legend */}
        <p className="mt-6 text-center font-mono text-[10px] tracking-[0.2em] uppercase text-muted-foreground">
          ↑↓ Navigate · OK Enter · ← Back
        </p>
      </div>

      {/* Status line */}
      <p className="mt-4 text-center font-mono text-[10px] tracking-[0.2em] uppercase text-muted-foreground/80">
        Current: {isInMenu ? "Main Menu" : screenContent.title}
      </p>
    </div>
  );
}
