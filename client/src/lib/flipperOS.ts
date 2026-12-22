/* The little computer inside the model: menus, tools and a game, drawn into 128 x 64 real pixels.
   Everything here is a simulation. Nothing is sent and nothing is received. */

export type Key = "up" | "down" | "left" | "right" | "ok" | "back";
export type SignalKind = "none" | "subghz" | "ble" | "nfc" | "rfid" | "ir";

export interface Signal {
  kind: SignalKind;
  /** 1 = leaving the device, -1 = arriving */
  dir: 1 | -1;
  /** 0..1, how strong it is drawn */
  level: number;
  /** a card or tag lies under the device and answers */
  found: boolean;
  /** seconds since the last infrared code left the window */
  irAge: number;
}

export type AppId = "subghz" | "rfid" | "nfc" | "ir" | "ble" | "snake" | "settings";

export const APPS: { id: AppId; name: string }[] = [
  { id: "subghz", name: "Sub-GHz" },
  { id: "rfid", name: "125 kHz RFID" },
  { id: "nfc", name: "NFC" },
  { id: "ir", name: "Infrared" },
  { id: "ble", name: "Bluetooth" },
  { id: "snake", name: "Snake" },
  { id: "settings", name: "Settings" },
];

const W = 128;
const H = 64;

// classic 5x7 font, one byte per column, characters 32..126
const FONT =
  "0000000000|00005f0000|0007000700|147f147f14|242a7f2a12|2313086462|3649562050|0008070300|001c224100|0041221c00|2a1c7f1c2a|08083e0808|0080703000|0808080808|0000606000|2010080402|" +
  "3e5149453e|00427f4000|7249494946|2141494d33|1814127f10|2745454539|3c4a494931|4121110907|3649494936|464949291e|0000140000|0040340000|0008142241|1414141414|0041221408|0201590906|" +
  "3e415d594e|7c1211127c|7f49494936|3e41414122|7f4141413e|7f49494941|7f09090901|3e41415173|7f0808087f|00417f4100|2040413f01|7f08142241|7f40404040|7f021c027f|7f0408107f|3e4141413e|" +
  "7f09090906|3e4151215e|7f09192946|2649494932|03017f0103|3f4040403f|1f2040201f|3f4038403f|6314081463|0304780403|6159494d43|007f414141|0204081020|004141417f|0402010204|4040404040|" +
  "0003070800|2054547840|7f28444438|3844444428|384444287f|3854545418|00087e0902|18a4a49c78|7f08040478|00447d4000|2040403d00|7f10284400|00417f4000|7c04780478|7c08040478|3844444438|" +
  "fc18242418|18242418fc|7c08040408|4854545424|04043f4424|3c4040207c|1c2040201c|3c4030403c|4428102844|4c9090907c|4464544c44|0008364100|0000770000|0041360800|0201020402";
const GLYPHS = FONT.split("|").map((g) => [0, 2, 4, 6, 8].map((i) => parseInt(g.slice(i, i + 2), 16)));

// my own small dolphin, 26 x 16
const DOLPHIN = [
  "..........##..............",
  ".........####.............",
  ".......########...........",
  ".....############.........",
  "...################.......",
  "..####.#############......",
  ".#####.##############.....",
  "#######################...",
  ".######################...",
  "...####...##############..",
  "......#####....#########..",
  ".......###........#######.",
  "........#...........#####.",
  "....................######",
  "..................####.###",
  "..................##....##",
];

const FREQS = [
  { mhz: "315.00", note: "US remotes" },
  { mhz: "433.92", note: "EU sensors" },
  { mhz: "868.35", note: "EU smart home" },
];

const IR_KEYS: Record<Exclude<Key, "back">, { label: string; cmd: number }> = {
  ok: { label: "Power", cmd: 0x08 },
  up: { label: "Vol +", cmd: 0x02 },
  down: { label: "Vol -", cmd: 0x03 },
  left: { label: "Ch -", cmd: 0x01 },
  right: { label: "Ch +", cmd: 0x00 },
};

/** One NEC infrared frame as on/off steps of 0.5625 ms: 9 ms on, 4.5 ms off, 32 bits, stop. */
export function necFrame(address: number, command: number): Uint8Array {
  const out: number[] = [];
  const push = (v: number, n: number) => {
    for (let i = 0; i < n; i++) out.push(v);
  };
  push(255, 16);
  push(0, 8);
  for (const byte of [address, ~address & 255, command, ~command & 255]) {
    for (let b = 0; b < 8; b++) {
      push(255, 1);
      push(0, (byte >> b) & 1 ? 3 : 1);
    }
  }
  push(255, 1);
  const frame = new Uint8Array(128);
  frame.set(out.slice(0, 128));
  return frame;
}

export class FlipperOS {
  readonly px = new Uint8Array(W * H);
  screen: "home" | "menu" | AppId = "home";
  sel = 0;
  t = 0;
  signal: Signal = { kind: "none", dir: 1, level: 0, found: false, irAge: 99 };
  frame = necFrame(0x04, 0x08);
  backlight = 1;
  contrast = 3;
  onBeep: ((hz: number, ms: number) => void) | null = null;

  private since = 0;
  private freq = 1;
  private bars = new Array<number>(60).fill(1);
  private barClock = 0;
  private heard: string[] = [];
  private nextPacket = 2.4;
  private burst = 0;
  private irLabel = "";
  private bleOn = true;
  private setRow = 0;
  private snake: [number, number][] = [];
  private food: [number, number] = [0, 0];
  private dir: [number, number] = [1, 0];
  private turn: [number, number] = [1, 0];
  private step = 0;
  private dead = false;
  private best = 0;

  open(id: AppId | "menu" | "home") {
    this.screen = id;
    this.since = 0;
    this.signal = { kind: "none", dir: 1, level: 0, found: false, irAge: 99 };
    const i = APPS.findIndex((a) => a.id === id);
    if (i >= 0) this.sel = i;
    if (id === "subghz") {
      this.heard = [];
      this.nextPacket = 2.4;
      this.burst = 0;
    }
    if (id === "ir") this.irLabel = "";
    if (id === "snake") this.newGame();
  }

  press(k: Key) {
    const s = this.screen;
    if (k === "back") {
      if (s === "home") return;
      this.open(s === "menu" ? "home" : "menu");
      return;
    }
    if (s === "home") {
      this.open("menu");
    } else if (s === "menu") {
      if (k === "up") this.sel = (this.sel + APPS.length - 1) % APPS.length;
      if (k === "down") this.sel = (this.sel + 1) % APPS.length;
      if (k === "ok" || k === "right") this.open(APPS[this.sel].id);
      if (k === "left") this.open("home");
    } else if (s === "subghz") {
      if (k === "left") this.freq = (this.freq + 2) % 3;
      if (k === "right") this.freq = (this.freq + 1) % 3;
      if (k === "ok") this.heard = [];
    } else if (s === "nfc" || s === "rfid") {
      if (k === "ok") this.open(s);
    } else if (s === "ir") {
      const key = IR_KEYS[k];
      this.irLabel = key.label;
      this.frame = necFrame(0x04, key.cmd);
      this.signal.irAge = 0;
    } else if (s === "ble") {
      if (k === "ok") this.bleOn = !this.bleOn;
    } else if (s === "settings") {
      if (k === "up" || k === "down") this.setRow = 1 - this.setRow;
      const d = k === "right" ? 1 : k === "left" ? -1 : 0;
      if (this.setRow === 0) this.backlight = Math.min(1, Math.max(0.2, this.backlight + d * 0.2));
      else this.contrast = Math.min(5, Math.max(1, this.contrast + d));
    } else if (s === "snake") {
      if (this.dead) {
        if (k === "ok") this.newGame();
        return;
      }
      const n: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
      const v = n[k];
      if (v && (v[0] !== -this.dir[0] || v[1] !== -this.dir[1])) this.turn = v;
    }
  }

  tick(dt: number) {
    this.t += dt;
    this.since += dt;
    const g = this.signal;
    let kind: SignalKind = "none";
    let dir: 1 | -1 = 1;
    let want = 0;
    if (this.screen === "subghz") {
      kind = "subghz";
      dir = -1;
      this.burst = Math.max(0, this.burst - dt);
      this.nextPacket -= dt;
      if (this.nextPacket <= 0) {
        const p = [
          ["Doorbell 24 bit", "TPMS tyre 2.3 bar"],
          ["Weather 21.4C 48%", "Doorbell 24 bit", "Weather 21.3C 49%"],
          ["Window: closed", "Radiator: 20.5C"],
        ][this.freq];
        this.heard.unshift(p[(Math.random() * p.length) | 0]);
        this.heard.length = Math.min(this.heard.length, 2);
        this.burst = 0.9;
        this.nextPacket = 3.5 + Math.random() * 3;
        this.onBeep?.(880, 60);
      }
      want = this.burst > 0 ? 1 : 0.18;
      this.barClock += dt;
      while (this.barClock > 0.045) {
        this.barClock -= 0.045;
        this.bars.shift();
        this.bars.push(this.burst > 0 && Math.random() > 0.3 ? 11 + Math.random() * 6 : 1 + Math.random() * 2.5);
      }
    } else if (this.screen === "nfc" || this.screen === "rfid") {
      kind = this.screen;
      want = 1;
      if (!g.found && this.since > 2.6) {
        g.found = true;
        this.onBeep?.(1320, 90);
      }
    } else if (this.screen === "ir") {
      kind = "ir";
      want = 1;
    } else if (this.screen === "ble") {
      kind = "ble";
      want = this.bleOn ? 1 : 0;
    } else if (this.screen === "snake") {
      this.playSnake(dt);
    }
    g.kind = kind;
    g.dir = dir;
    g.level += (want - g.level) * (1 - Math.exp(-dt * 5));
    g.irAge += dt;
  }

  // ------------------------------------------------------------------ snake
  private newGame() {
    this.snake = [[8, 7], [7, 7], [6, 7], [5, 7]];
    this.dir = this.turn = [1, 0];
    this.dead = false;
    this.step = 0;
    this.feed();
  }
  private feed() {
    do {
      this.food = [(Math.random() * 31) | 0, (Math.random() * 13) | 0];
    } while (this.snake.some(([x, y]) => x === this.food[0] && y === this.food[1]));
  }
  private playSnake(dt: number) {
    if (this.dead) return;
    this.step += dt;
    const pace = Math.max(0.07, 0.16 - this.snake.length * 0.002);
    if (this.step < pace) return;
    this.step = 0;
    this.dir = this.turn;
    const head: [number, number] = [this.snake[0][0] + this.dir[0], this.snake[0][1] + this.dir[1]];
    const eats = head[0] === this.food[0] && head[1] === this.food[1];
    const body = eats ? this.snake : this.snake.slice(0, -1);
    if (head[0] < 0 || head[1] < 0 || head[0] > 30 || head[1] > 12 || body.some(([x, y]) => x === head[0] && y === head[1])) {
      this.dead = true;
      this.best = Math.max(this.best, this.snake.length - 4);
      this.onBeep?.(160, 220);
      return;
    }
    this.snake.unshift(head);
    if (eats) {
      this.feed();
      this.onBeep?.(990, 40);
    } else this.snake.pop();
  }

  // ------------------------------------------------------------------ drawing
  private set(x: number, y: number, v = 1) {
    if (x >= 0 && y >= 0 && x < W && y < H) this.px[(y | 0) * W + (x | 0)] = v;
  }
  private rect(x: number, y: number, w: number, h: number, v = 1) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, v);
  }
  private box(x: number, y: number, w: number, h: number) {
    this.rect(x + 1, y, w - 2, 1);
    this.rect(x + 1, y + h - 1, w - 2, 1);
    this.rect(x, y + 1, 1, h - 2);
    this.rect(x + w - 1, y + 1, 1, h - 2);
  }
  private text(s: string, x: number, y: number, v = 1, size = 1) {
    for (const ch of s) {
      const g = GLYPHS[ch.charCodeAt(0) - 32] ?? GLYPHS[31];
      for (let c = 0; c < 5; c++)
        for (let r = 0; r < 8; r++) if ((g[c] >> r) & 1) this.rect(x + c * size, y + r * size, size, size, v);
      x += 6 * size;
    }
  }
  private mid(s: string, y: number, v = 1, size = 1) {
    this.text(s, ((W - s.length * 6 * size + size) / 2) | 0, y, v, size);
  }
  private title(s: string) {
    this.rect(0, 0, W, 11);
    this.text(s, 3, 2, 0);
  }
  private icon(id: AppId, x: number, y: number, v: number) {
    const p = (a: number, b: number, w = 1, h = 1) => this.rect(x + a, y + b, w, h, v);
    if (id === "subghz" || id === "ble") {
      p(4, 4, 2, 6);
      p(1, 2, 1, 4);
      p(8, 2, 1, 4);
      if (id === "ble") p(3, 1, 4, 1);
    } else if (id === "rfid" || id === "nfc") {
      p(0, 1, 10, 1);
      p(0, 8, 10, 1);
      p(0, 1, 1, 8);
      p(9, 1, 1, 8);
      p(3, 4, id === "nfc" ? 4 : 2, 2);
    } else if (id === "ir") {
      p(3, 0, 4, 10);
      this.rect(x + 4, y + 1, 2, 2, 1 - v);
    } else if (id === "snake") {
      p(0, 7, 6, 2);
      p(4, 3, 2, 5);
      p(4, 2, 5, 2);
    } else {
      p(0, 2, 10, 1);
      p(0, 7, 10, 1);
      p(6, 0, 2, 5);
      p(2, 5, 2, 5);
    }
  }

  draw() {
    this.px.fill(0);
    const s = this.screen;
    const t = this.t;
    if (s === "home") {
      const bob = Math.round(Math.sin(t * 2) * 2);
      const x0 = 50 + Math.round(Math.sin(t * 0.6) * 14);
      DOLPHIN.forEach((row, j) => row.split("").forEach((c, i) => c === "#" && this.set(x0 + i, 16 + j + bob)));
      for (let x = 0; x < W; x++) {
        const y = 38 + Math.round(Math.sin(x * 0.16 + t * 2.4) * 1.6);
        this.set(x, y);
        if ((x + ((t * 9) | 0)) % 9 < 4) this.set(x, y + 4);
      }
      const now = new Date();
      this.text(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`, 2, 2);
      this.box(110, 2, 15, 8);
      this.rect(112, 4, 11, 4);
      this.rect(125, 4, 2, 4);
      this.mid("Press OK", 53);
    } else if (s === "menu") {
      for (let k = -1; k <= 1; k++) {
        const i = (this.sel + k + APPS.length) % APPS.length;
        const y = 24 + k * 21;
        if (k === 0) this.rect(2, y - 2, 118, 20);
        this.icon(APPS[i].id, 9, y + 3, k ? 1 : 0);
        this.text(APPS[i].name, 27, y + 4, k ? 1 : 0);
      }
      for (let y = 1; y < H; y += 3) this.set(125, y);
      this.rect(124, 1 + Math.round((this.sel * 52) / (APPS.length - 1)), 3, 9);
    } else if (s === "subghz") {
      const f = FREQS[this.freq];
      this.title(`< ${f.mhz} MHz >`);
      this.text(f.note, 3, 14);
      this.bars.forEach((b, i) => this.rect(4 + i * 2, 41 - Math.round(b), 1, Math.round(b)));
      this.rect(4, 42, 120, 1);
      this.heard.forEach((h, i) => this.text(h, 3, 46 + i * 9));
      if (!this.heard.length) this.text("Listening" + ".".repeat(((t * 2) | 0) % 4), 3, 46);
    } else if (s === "nfc" || s === "rfid") {
      const nfc = s === "nfc";
      this.title(nfc ? "NFC  13.56 MHz" : "RFID  125 kHz");
      if (!this.signal.found) {
        this.mid("Hold card to back", 18);
        const p = (t * 3) % 4;
        for (let r = 0; r < 4; r++) if (r <= p) this.box(58 - r * 7, 40 - r * 3, 12 + r * 14, 6 + r * 6);
      } else if (nfc) {
        this.text("NTAG213, 144 bytes", 3, 16);
        this.text("UID 04 A2 5C 1B", 3, 27);
        this.text("    7E 61 80", 3, 36);
        this.text("OK: read again", 3, 52);
      } else {
        this.text("EM4100 tag", 3, 16);
        this.text("ID 1D 00 4A 8F C2", 3, 27);
        this.text("Card 36802", 3, 37);
        this.text("OK: read again", 3, 52);
      }
    } else if (s === "ir") {
      this.title("Infrared  TV");
      const on = this.signal.irAge < 0.35 ? this.irLabel : "";
      const b = (l: string, x: number, y: number, w: number) => {
        if (on === l) {
          this.rect(x, y, w, 13);
          this.text(l, x + 4, y + 3, 0);
        } else {
          this.box(x, y, w, 13);
          this.text(l, x + 4, y + 3);
        }
      };
      b("Vol +", 45, 14, 38);
      b("Ch -", 4, 30, 32);
      b("Power", 45, 30, 38);
      b("Ch +", 92, 30, 32);
      b("Vol -", 45, 46, 38);
    } else if (s === "ble") {
      this.title("Bluetooth LE");
      this.mid(this.bleOn ? "Advertising" : "Off", 20);
      this.mid(this.bleOn ? "as \"Flipper\"" : "", 31);
      this.mid(this.bleOn ? "OK: switch off" : "OK: switch on", 52);
      if (this.bleOn) for (let i = 0; i < 3; i++) if ((t * 3) % 4 > i) {
        this.rect(14 - i * 4, 26 - i * 3, 1, 5 + i * 6);
        this.rect(113 + i * 4, 26 - i * 3, 1, 5 + i * 6);
      }
    } else if (s === "settings") {
      this.title("Settings");
      const row = (i: number, l: string, val: number, max: number) => {
        const y = 17 + i * 17;
        const on = this.setRow === i;
        if (on) this.rect(0, y - 3, W, 14);
        this.text(l, 4, y, on ? 0 : 1);
        for (let k = 0; k < max; k++) if (k < val) this.rect(76 + k * 9, y, 7, 7, on ? 0 : 1);
          else this.rect(76 + k * 9, y + 6, 7, 1, on ? 0 : 1);
      };
      row(0, "Backlight", Math.round(this.backlight * 5), 5);
      row(1, "Contrast", this.contrast, 5);
      this.text("< > to change", 4, 54);
    } else if (s === "snake") {
      this.box(0, 9, W, H - 9);
      this.text(`Snake ${this.snake.length - 4}`, 1, 0);
      this.text(`Best ${this.best}`, 86, 0);
      this.snake.forEach(([x, y]) => this.rect(2 + x * 4, 11 + y * 4, 3, 3));
      this.box(2 + this.food[0] * 4, 11 + this.food[1] * 4, 3, 3);
      if (this.dead) {
        this.rect(22, 22, 84, 27, 0);
        this.box(22, 22, 84, 27);
        this.mid("Game over", 26);
        this.mid("OK: again", 37);
      }
    }
  }
}
