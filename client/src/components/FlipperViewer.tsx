import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls, ContactShadows, useGLTF } from "@react-three/drei";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { APPS, FlipperOS, type AppId, type Key } from "@/lib/flipperOS";
import { Signals } from "./Signals";

export type Mode = "explore" | "use";

/* Names checked against the geometry of the model and the official part names. */
const PARTS: Record<string, { name: string; text: string }> = {
  top: { name: "Front case", text: "The upper half of the shell, with the openings for screen and buttons." },
  bottom: { name: "Rear case", text: "The lower half of the shell. The NFC and RFID antenna sits right behind it, so cards are held to the back." },
  screen: { name: "Screen window", text: "Clear cover that protects the display." },
  display: { name: "Display", text: "Monochrome LCD with 128 x 64 pixels. It stays readable in sunlight." },
  backlight: { name: "Backlight", text: "The orange light behind the display." },
  dpad: { name: "Direction pad", text: "Up, down, left and right. In the menus right also opens an entry." },
  ok: { name: "OK button", text: "Confirms, starts and sends." },
  back: { name: "Back button", text: "One step back. Held down on the real device, it returns to the start screen." },
  ir_window: { name: "Infrared window", text: "Behind it sit the infrared LEDs and a receiver that can learn a remote control." },
  gpio_pins: { name: "GPIO pins", text: "18 contacts along the top edge for modules, sensors and your own circuits." },
  headers: { name: "GPIO socket", text: "The plastic housing that holds the 18 contacts." },
  gpio_label: { name: "GPIO numbers", text: "The printed numbers that say which pin is which." },
  pogo_pins: { name: "iButton contacts", text: "Spring contacts on the back that read and imitate iButton keys, the metal discs used for doors." },
  insertion_outer: { name: "Inner frame", text: "The dark frame around the display inside the case." },
  sd_card: { name: "microSD card", text: "Holds the databases, saved signals and apps." },
  sd_slot: { name: "microSD slot", text: "The spring slot that holds the card." },
  sd_label: { name: "SD marking", text: "The small print next to the card slot." },
  usb: { name: "USB-C port", text: "Charging, updates and connection to a computer." },
  strap: { name: "Strap mount", text: "The bar for a wrist strap." },
  screws: { name: "Screws", text: "They hold the two halves of the case together." },
  logo: { name: "Lettering", text: "The Flipper name on the front." },
  bottom_info: { name: "Rear print", text: "Model details and markings on the back." },
};
const PART_KEYS = Object.keys(PARTS);

/* What each tool really does in the air. Wave lengths are speed of light divided by frequency. */
const AIR: Record<AppId | "menu", { title: string; text: string; facts: [string, string][] }> = {
  menu: {
    title: "It works. Press something.",
    text: "Click the buttons on the device, or use the arrow keys, Enter and Backspace. Open a tool to see what it sends.",
    facts: [],
  },
  subghz: {
    title: "Waves on their way in",
    text: "Doorbells, weather sensors and tyre sensors talk on these bands. The rings run towards the device because it only listens. The real wave is seven Flippers long, so it is drawn at one eighth.",
    facts: [["Band", "315 / 433 / 868 MHz"], ["Wavelength at 433.92 MHz", "69 cm"], ["Range", "about 50 m"]],
  },
  rfid: {
    title: "A field, not a wave",
    text: "The coil in the back makes a magnetic field that swings 125'000 times a second. It powers the tag, and the tag answers by disturbing the field.",
    facts: [["Frequency", "125 kHz"], ["Range", "a few centimetres"], ["Used in", "door tags, pet chips"]],
  },
  nfc: {
    title: "The same trick, a hundred times faster",
    text: "The card has no battery. Its copper coil collects energy from the field and uses it to send its number back.",
    facts: [["Frequency", "13.56 MHz"], ["Range", "a few centimetres"], ["Used in", "bank cards, tickets, stickers"]],
  },
  ir: {
    title: "Light you cannot see",
    text: "Press a direction or OK. The bright and dark stretches are the real NEC code of that key: one long start flash, then 32 bits, slowed down so you can follow them.",
    facts: [["Wavelength", "about 940 nm"], ["Flicker", "38 kHz"], ["One command", "68 ms"]],
  },
  ble: {
    title: "Drawn at its true length",
    text: "From one crest to the next is 12.5 cm, a bit longer than the device. That is how long a Bluetooth wave really is.",
    facts: [["Frequency", "2.4 GHz"], ["Wavelength", "12.5 cm"], ["Used for", "the phone app"]],
  },
  snake: { title: "Yes, it has Snake", text: "The real one does too. Steer with the direction pad or the arrow keys.", facts: [] },
  settings: { title: "Settings", text: "Left and right change the value, up and down pick the line. The backlight changes on the model.", facts: [] },
};

const KEYMAP: Record<string, Key> = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "ok", " ": "ok", Backspace: "back", Escape: "back",
};

let audio: AudioContext | null = null;
function blip(hz: number, ms: number, gain = 0.05) {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = "square";
    o.frequency.value = hz;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + ms / 1000);
  } catch {
    /* sound is a bonus */
  }
}

const PAD = new THREE.Vector3(-16.96, 1.6, 51.5); // middle of the direction pad, model units
const SCALE = 8; // canvas pixels per display pixel

interface ModelProps {
  os: FlipperOS;
  mode: Mode;
  selected: string | null;
  exploded: boolean;
  onSelect: (part: string) => void;
  onKey: (k: Key) => void;
  pressed: React.RefObject<{ key: Key; at: number }>;
}

function Model({ os, mode, selected, exploded, onSelect, onKey, pressed }: ModelProps) {
  const { scene } = useGLTF(`${import.meta.env.BASE_URL}flipper_zero.glb`);
  const group = useRef<THREE.Group>(null);
  const parts = useRef(new Map<string, { mesh: THREE.Mesh; home: THREE.Vector3; out: THREE.Vector3; mid: THREE.Vector3 }>());
  const open = useRef(0);
  const push = useRef(0);

  const lcd = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 128 * SCALE;
    canvas.height = 64 * SCALE;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return { canvas, ctx: canvas.getContext("2d")!, texture, last: new Uint8Array(128 * 64).fill(9), look: "" };
  }, []);

  useEffect(() => {
    const map = parts.current;
    map.clear();
    const centre = new THREE.Vector3();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !PARTS[o.name]) return;
      // parts share materials in the file; each gets its own so only one lights up
      const src = o.material as THREE.MeshStandardMaterial;
      if (!o.userData.own) {
        const m = src.clone();
        if (m.color) {
          const hsl = { h: 0, s: 0, l: 0 };
          m.color.getHSL(hsl);
          if (hsl.l < 0.05) m.color.setHSL(hsl.h, hsl.s, 0.05);
        }
        o.material = m;
        o.userData.own = true;
        o.userData.home = o.position.clone();
      }
      o.geometry.computeBoundingBox();
      const mid = o.geometry.boundingBox!.getCenter(new THREE.Vector3());
      centre.add(mid);
      map.set(o.name, { mesh: o, home: o.userData.home, out: new THREE.Vector3(), mid });
    });
    centre.divideScalar(map.size || 1);
    map.forEach((p) => p.out.copy(p.mid).sub(centre));

    // the live screen: flat coordinates taken from the plate itself, up is -x, right is +z
    const d = map.get("display");
    if (d) {
      // in the file the display is a fixed picture cut out as geometry; a plain plate takes its place
      const b = d.mesh.geometry.boundingBox!;
      const g = new THREE.BufferGeometry();
      const y = -0.12;
      g.setAttribute("position", new THREE.Float32BufferAttribute([b.min.x, y, b.min.z, b.min.x, y, b.max.z, b.max.x, y, b.min.z, b.max.x, y, b.max.z], 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2));
      g.setIndex([0, 1, 2, 1, 3, 2]);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      d.mesh.geometry = g;
      d.mesh.material = new THREE.MeshBasicMaterial({ map: lcd.texture, toneMapped: false, side: THREE.DoubleSide });
      const light = map.get("backlight");
      if (light) light.mesh.material = new THREE.MeshBasicMaterial({ color: "#ff9628", toneMapped: false, side: THREE.DoubleSide });
    }
    const glass = map.get("screen")?.mesh.material as THREE.MeshStandardMaterial | undefined;
    if (glass) {
      glass.transparent = true;
      glass.opacity = 0.1;
      glass.roughness = 0.08;
      glass.depthWrite = false;
    }

    const g = group.current;
    if (g) {
      g.scale.setScalar(1);
      g.position.set(0, 0, 0);
      g.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene);
      const s = 2 / Math.max(...box.getSize(new THREE.Vector3()).toArray());
      g.scale.setScalar(s);
      g.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-s);
    }
  }, [scene, lcd]);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    os.tick(dt);
    os.draw();
    const look = `${os.backlight}${os.contrast}${selected === "backlight"}`;
    let changed = look !== lcd.look;
    for (let i = 0; !changed && i < os.px.length; i++) changed = os.px[i] !== lcd.last[i];
    if (changed) {
      const { ctx } = lcd;
      const b = 0.35 + 0.65 * os.backlight;
      ctx.fillStyle = `rgb(${255 * b},${150 * b},${40 * b})`;
      ctx.fillRect(0, 0, lcd.canvas.width, lcd.canvas.height);
      ctx.fillStyle = `rgba(24,9,0,${0.72 + os.contrast * 0.055})`;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) if (os.px[y * 128 + x]) ctx.fillRect(x * SCALE, y * SCALE, SCALE - 0.25, SCALE - 0.25);
      const back = parts.current.get("backlight")?.mesh.material;
      if (back instanceof THREE.MeshBasicMaterial) back.color.set(selected === "backlight" ? "#ffd08a" : `rgb(${Math.round(255 * b)},${Math.round(150 * b)},${Math.round(40 * b)})`);
      lcd.last.set(os.px);
      lcd.look = look;
      lcd.texture.needsUpdate = true;
    }

    open.current += ((exploded ? 1 : 0) - open.current) * (1 - Math.exp(-dt * 6));
    const age = performance.now() - pressed.current.at;
    push.current += ((age < 110 ? 1 : 0) - push.current) * (1 - Math.exp(-dt * 38));
    const key = pressed.current.key;
    parts.current.forEach((p, name) => {
      const m = p.mesh.material;
      if (m instanceof THREE.MeshStandardMaterial) {
        m.emissive.setHex(selected === name ? 0xe8630a : 0);
        m.emissiveIntensity = selected === name ? 0.45 : 0;
      }
      p.mesh.position.copy(p.home).addScaledVector(p.out, open.current * 0.9);
      if ((name === "ok" && key === "ok") || (name === "back" && key === "back")) p.mesh.position.y += push.current * 0.9;
      if (name === "dpad") {
        const a = push.current * 0.07;
        const q = p.mesh.rotation.set(key === "right" ? -a : key === "left" ? a : 0, 0, key === "down" ? a : key === "up" ? -a : 0);
        const c = PAD.clone().applyEuler(q);
        p.mesh.position.add(PAD).sub(c);
      }
    });
  });

  const keyAt = (e: ThreeEvent<PointerEvent | MouseEvent>): Key | null => {
    const n = e.object.name;
    if (n === "ok" || n === "back") return n;
    if (n !== "dpad") return null;
    const l = e.object.worldToLocal(e.point.clone());
    const down = l.x - PAD.x;
    const right = l.z - PAD.z;
    return Math.abs(down) > Math.abs(right) ? (down > 0 ? "down" : "up") : right > 0 ? "right" : "left";
  };

  return (
    <group
      ref={group}
      onPointerDown={(e) => {
        if (mode !== "use") return;
        const k = keyAt(e);
        if (k) {
          e.stopPropagation();
          onKey(k);
        }
      }}
      onPointerMove={(e) => {
        document.body.style.cursor = mode === "explore" || keyAt(e) ? "pointer" : "";
        e.stopPropagation();
      }}
      onPointerOut={() => (document.body.style.cursor = "")}
      onClick={(e) => {
        if (mode !== "explore" || e.delta > 5) return;
        e.stopPropagation();
        // the clear window lies in front of the display, so a click there means the display
        onSelect(e.object.name === "screen" ? "display" : e.object.name);
      }}
    >
      <primitive object={scene} />
    </group>
  );
}

const VIEW = { explore: [1.5, 1.9, 2.7], use: [0.05, 2.4, 1.5], beam: [1.7, 2.1, 2.2] } as const;

function Rig({ view, wide }: { view: keyof typeof VIEW; wide: boolean }) {
  const { camera, gl, scene, size } = useThree();
  const left = useRef(1.2);
  const goal = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    const p = new THREE.PMREMGenerator(gl);
    const env = p.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.55;
    return () => {
      env.dispose();
      p.dispose();
    };
  }, [gl, scene]);
  useEffect(() => {
    left.current = 1.2;
  }, [view, wide]);
  useEffect(() => {
    camera.layers.enable(1); // signals live on their own layer so they cast no shadow
  }, [camera]);
  useFrame((_, dt) => {
    if (left.current <= 0) return;
    left.current -= dt;
    const far = Math.max(1, 1.45 / (size.width / size.height)) * (wide ? 1.6 : 1);
    goal.fromArray(VIEW[view] as unknown as number[]).multiplyScalar(far * (view === "explore" && wide ? 0.82 : 1));
    camera.position.lerp(goal, 1 - Math.exp(-dt * 5));
  });
  return null;
}

export function FlipperViewer({ mode }: { mode: Mode }) {
  const os = useMemo(() => new FlipperOS(), []);
  const [selected, setSelected] = useState<string | null>(null);
  const [exploded, setExploded] = useState(false);
  const [turning, setTurning] = useState(true);
  const [app, setApp] = useState<FlipperOS["screen"]>("home");
  const [sound, setSound] = useState(true);
  const pressed = useRef<{ key: Key; at: number }>({ key: "ok", at: -1e9 });

  useEffect(() => {
    if (import.meta.env.DEV || location.search.includes("test")) (window as unknown as { __os: FlipperOS }).__os = os;
    os.onBeep = sound ? (hz, ms) => blip(hz, ms) : null;
  }, [os, sound]);

  const press = useCallback(
    (k: Key) => {
      pressed.current = { key: k, at: performance.now() };
      if (sound) blip(k === "ok" ? 240 : 190, 18, 0.035);
      os.press(k);
      setApp(os.screen);
    },
    [os, sound]
  );
  const openApp = (id: AppId) => {
    os.open(id);
    setApp(id);
  };

  useEffect(() => {
    if (mode !== "use") {
      os.open("home");
      setApp("home");
      return;
    }
    setExploded(false);
    setSelected(null);
    const down = (e: KeyboardEvent) => {
      const k = KEYMAP[e.key];
      if (!k || e.ctrlKey || e.metaKey || e.altKey) return;
      // Enter and space on a focused control keep doing what that control does
      if (k === "ok" && e.target instanceof Element && e.target.closest("button")) return;
      e.preventDefault();
      press(k);
    };
    addEventListener("keydown", down);
    return () => removeEventListener("keydown", down);
  }, [mode, os, press]);

  const waves = mode === "use" && (app === "subghz" || app === "ble" || app === "ir");
  const air = AIR[app === "home" ? "menu" : app];
  const part = selected ? PARTS[selected] : null;
  const toggle = (on: boolean) =>
    `py-1 text-[15px] border-b-2 transition-colors ${on ? "border-accent text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`;
  const row = (on: boolean) =>
    `w-full min-h-11 md:min-h-0 px-3 py-2 text-left text-[15px] border-l-[3px] transition-colors ${on ? "border-accent font-medium" : "border-transparent hover:bg-secondary"}`;

  return (
    <div className="w-full h-full flex flex-col md:flex-row">
      <div className="relative h-[56%] md:h-auto md:flex-1 min-w-0 bg-surface touch-none">
        <Canvas camera={{ position: [2.4, 2.6, 4], fov: 35 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }} onPointerMissed={() => setSelected(null)}>
          <directionalLight position={[-3, 6, 3]} intensity={1.7} />
          <directionalLight position={[4, 2, -4]} intensity={0.7} />
          <Rig view={mode === "use" && app === "ir" ? "beam" : mode} wide={waves || exploded} />
          <Suspense fallback={null}>
            <Model os={os} mode={mode} selected={selected} exploded={exploded} onSelect={setSelected} onKey={press} pressed={pressed} />
            <Signals os={os} />
            {!exploded && <ContactShadows position={[0, -0.62, 0]} opacity={0.35} scale={6} blur={2.4} far={1.4} resolution={256} color="#3d3527" />}
          </Suspense>
          <OrbitControls makeDefault autoRotate={mode === "explore" && turning && !selected} autoRotateSpeed={1.2} enablePan={false} zoomSpeed={0.6} minDistance={1.6} maxDistance={11} />
        </Canvas>
      </div>

      <aside className="flex-1 md:flex-none md:w-[350px] min-h-0 overflow-y-auto bg-background px-6 md:px-7 py-6 md:py-8">
        {mode === "explore" ? (
          <>
            <div className="min-h-[132px]">
              <h2 className="font-display font-medium text-[27px] leading-tight">{part ? part.name : "Take it apart"}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
                {part ? part.text : "Click a part on the model or in the list. Drag to turn it, scroll to come closer."}
              </p>
            </div>
            <div className="mt-4 flex gap-6">
              <button className={toggle(exploded)} aria-pressed={exploded} onClick={() => setExploded(!exploded)}>
                Pull apart
              </button>
              <button className={toggle(turning)} aria-pressed={turning} onClick={() => setTurning(!turning)}>
                Turn slowly
              </button>
            </div>
            <div className="mt-6 -mx-3">
              {PART_KEYS.map((k) => (
                <button key={k} className={row(selected === k)} onClick={() => setSelected(k)}>
                  {PARTS[k].name}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="md:min-h-[236px]" aria-live="polite">
              <h2 className="font-display font-medium text-[27px] leading-tight">{air.title}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{air.text}</p>
              {air.facts.length > 0 && (
                <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[15px]">
                  {air.facts.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="font-medium text-right">{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
            <div className="mt-6 -mx-3">
              {APPS.map((a) => (
                <button key={a.id} className={row(app === a.id)} onClick={() => openApp(a.id)}>
                  {a.name}
                </button>
              ))}
            </div>
            <button className={`mt-6 ${toggle(sound)}`} aria-pressed={sound} onClick={() => setSound(!sound)}>
              Sound
            </button>
            <p className="mt-6 text-[14px] leading-relaxed text-muted-foreground">
              A simulation: the page neither sends nor reads anything. The cards and sensors are made up.
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
