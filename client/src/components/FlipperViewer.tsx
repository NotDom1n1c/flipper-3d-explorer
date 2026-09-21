import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, ContactShadows, useGLTF } from "@react-three/drei";
import { useRef, useState, useMemo, useEffect } from "react";
import * as THREE from "three";
import { Suspense } from "react";
import { Play, Pause } from "lucide-react";

interface ComponentInfo {
  name: string;
  description: string;
  color: string;
}

/* Category colors: shell = orange, interface = sage, hardware detail = stone */
const SHELL = "#C75B12";
const INTERFACE = "#4C6B5F";
const DETAIL = "#A79D8C";

const COMPONENT_INFO: Record<string, ComponentInfo> = {
  back: {
    name: "Back Cover",
    description: "Protective rear shell that houses internal components",
    color: SHELL,
  },
  backlight: {
    name: "LCD Backlight",
    description: "Provides illumination for the display",
    color: INTERFACE,
  },
  bottom: {
    name: "Bottom Cover",
    description: "Base enclosure of the device",
    color: SHELL,
  },
  bottom_info: {
    name: "Bottom Label",
    description: "Silkscreen information on the bottom",
    color: DETAIL,
  },
  display: {
    name: "LCD Display",
    description: "128x64 pixel monochrome display",
    color: INTERFACE,
  },
  dpad: {
    name: "D-Pad",
    description: "Directional navigation buttons",
    color: INTERFACE,
  },
  gpio_label: {
    name: "GPIO Label",
    description: "Silkscreen labeling for GPIO pins",
    color: DETAIL,
  },
  gpio_pins: {
    name: "GPIO Pins",
    description: "18-pin external connector for expansion",
    color: SHELL,
  },
  headers: {
    name: "Pin Headers",
    description: "Pin headers for module expansion",
    color: SHELL,
  },
  insertion_outer: {
    name: "SD Card Slot",
    description: "Housing for microSD card insertion",
    color: DETAIL,
  },
  ir_window: {
    name: "IR Window",
    description: "Infrared transmitter window",
    color: INTERFACE,
  },
  logo: {
    name: "Logo",
    description: "Flipper branding",
    color: INTERFACE,
  },
  ok: {
    name: "OK Button",
    description: "Center confirmation button",
    color: INTERFACE,
  },
  pogo_pins: {
    name: "Pogo Pins",
    description: "Programming and debug connector",
    color: SHELL,
  },
  screen: {
    name: "Screen Panel",
    description: "LCD display panel assembly",
    color: INTERFACE,
  },
  screws: {
    name: "Screws",
    description: "Fasteners holding the device together",
    color: DETAIL,
  },
  sd_card: {
    name: "SD Card",
    description: "Removable microSD card storage",
    color: SHELL,
  },
  sd_label: {
    name: "SD Label",
    description: "Silkscreen labeling for SD slot",
    color: DETAIL,
  },
  sd_slot: {
    name: "SD Slot Mechanism",
    description: "Card insertion and ejection mechanism",
    color: DETAIL,
  },
  strap: {
    name: "Carrying Strap",
    description: "Attachment point for carrying strap",
    color: DETAIL,
  },
  top: {
    name: "Top Cover",
    description: "Upper shell of the device",
    color: SHELL,
  },
  usb: {
    name: "USB Port",
    description: "USB-C charging and data connector",
    color: INTERFACE,
  },
};

interface FlipperModelProps {
  selectedPart: string | null;
  onSelectPart: (part: string | null) => void;
  explodedView: boolean;
}

function FlipperModel({ selectedPart, onSelectPart, explodedView }: FlipperModelProps) {
  const { scene } = useGLTF(`${import.meta.env.BASE_URL}flipper_zero.glb`);
  const groupRef = useRef<THREE.Group>(null);
  const meshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const originalPositionsRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const explodeDirectionsRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const explodeAmountRef = useRef(0);

  useEffect(() => {
    if (!scene) return;

    meshesRef.current.clear();
    originalPositionsRef.current.clear();
    explodeDirectionsRef.current.clear();

    // Collect all meshes
    scene.traverse((child) => {
      if (child.name && child.name !== "model" && child.name !== "flipper" && child instanceof THREE.Mesh) {
        meshesRef.current.set(child.name, child);
        originalPositionsRef.current.set(child.name, child.position.clone());

        // Convert to MeshStandardMaterial
        if (Array.isArray(child.material)) {
          child.material = child.material.map((mat) => {
            if (mat instanceof THREE.MeshStandardMaterial) {
              return mat;
            }
            return new THREE.MeshStandardMaterial({
              color: 0x888888,
              metalness: 0.3,
              roughness: 0.7,
            });
          });
        } else if (!(child.material instanceof THREE.MeshStandardMaterial)) {
          child.material = new THREE.MeshStandardMaterial({
            color: 0x888888,
            metalness: 0.3,
            roughness: 0.7,
          });
        }

        // Lift pitch-black materials slightly so they read as objects
        // (not holes) against the light stage background
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((mat) => {
          if (mat instanceof THREE.MeshStandardMaterial) {
            const hsl = { h: 0, s: 0, l: 0 };
            mat.color.getHSL(hsl);
            if (hsl.l < 0.09) {
              mat.color.setHSL(hsl.h, hsl.s, 0.09);
              mat.roughness = Math.min(mat.roughness, 0.6);
            }
          }
        });
      }
    });

    // The GLB stores geometry in model coordinates while node positions are ~(0,0,0),
    // so explode along the vector from the model center to each part's own center.
    const modelCenter = new THREE.Vector3();
    const partCenters = new Map<string, THREE.Vector3>();
    meshesRef.current.forEach((mesh, name) => {
      mesh.geometry.computeBoundingBox();
      const center = mesh.geometry
        .boundingBox!.getCenter(new THREE.Vector3())
        .add(originalPositionsRef.current.get(name)!);
      partCenters.set(name, center);
      modelCenter.add(center);
    });
    if (partCenters.size > 0) {
      modelCenter.divideScalar(partCenters.size);
    }
    partCenters.forEach((center, name) => {
      explodeDirectionsRef.current.set(name, center.sub(modelCenter));
    });

    // The GLB is only ~0.1 world units across while the camera sits 2.5 units
    // away. Normalize: scale and center the model so it spans ~2 units at the
    // origin, which matches the camera distance and the orbit/zoom limits.
    const group = groupRef.current;
    if (group) {
      group.scale.setScalar(1);
      group.position.set(0, 0, 0);
      group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene);
      const size = box.getSize(new THREE.Vector3());
      const worldCenter = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);
      if (maxDim > 0) {
        const s = 2 / maxDim;
        group.scale.setScalar(s);
        group.position.copy(worldCenter).multiplyScalar(-s);
      }
    }
  }, [scene]);

  useFrame(() => {
    // Smoothly animate the explosion amount (0 = assembled, 1 = fully exploded)
    const targetAmount = explodedView ? 1 : 0;
    explodeAmountRef.current += (targetAmount - explodeAmountRef.current) * 0.1;

    meshesRef.current.forEach((mesh, name) => {
      const isSelected = selectedPart === name;

      // Update highlight
      if (mesh.material) {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((mat) => {
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.emissive.setHex(isSelected ? 0xe8630a : 0x000000);
            mat.emissiveIntensity = isSelected ? 0.38 : 0;
            mat.metalness = isSelected ? 0.45 : 0.3;
          }
        });
      }

      // Push each part outward from the model center
      const originalPos = originalPositionsRef.current.get(name);
      const direction = explodeDirectionsRef.current.get(name);
      if (originalPos && direction) {
        mesh.position
          .copy(originalPos)
          .addScaledVector(direction, explodeAmountRef.current * 0.9);
      }
    });
  });

  return (
    <group ref={groupRef} onClick={(e) => {
      e.stopPropagation();
      const object = e.object as THREE.Object3D;
      if (object && object.name && meshesRef.current.has(object.name)) {
        onSelectPart(object.name);
      }
    }}>
      <primitive object={scene} />
    </group>
  );
}

export function FlipperViewer() {
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [explodedView, setExplodedView] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);

  const allComponents = useMemo(() => {
    return Object.entries(COMPONENT_INFO).map(([key, info]) => ({
      key,
      ...info,
    }));
  }, []);

  const selectedIndex = useMemo(
    () => allComponents.findIndex((c) => c.key === selectedPart),
    [allComponents, selectedPart]
  );
  const componentInfo = selectedIndex >= 0 ? allComponents[selectedIndex] : null;

  const controlClass = (isActive: boolean) =>
    `flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-full border font-mono text-[11px] tracking-[0.12em] uppercase transition-colors ${
      isActive
        ? "border-foreground bg-foreground text-background"
        : "border-border bg-card text-muted-foreground hover:text-foreground"
    }`;

  return (
    <div className="w-full h-full flex">
      {/* Stage */}
      <div className="relative flex-1 min-w-0 bg-surface">
        <Canvas
          camera={{ position: [0, 0, 2.5], fov: 50 }}
          gl={{ antialias: true, alpha: true }}
          onPointerMissed={() => setSelectedPart(null)}
        >
          <ambientLight intensity={1.0} />
          <directionalLight position={[5, 6, 4]} intensity={1.1} />
          <directionalLight position={[-5, -3, -5]} intensity={0.35} />
          <Suspense fallback={null}>
            <FlipperModel
              selectedPart={selectedPart}
              onSelectPart={setSelectedPart}
              explodedView={explodedView}
            />
            <ContactShadows
              position={[0, -0.62, 0]}
              opacity={0.32}
              scale={7}
              blur={2.6}
              far={1.4}
              resolution={512}
              color="#3d3527"
            />
          </Suspense>
          <OrbitControls
            makeDefault
            autoRotate={autoRotate}
            autoRotateSpeed={1.6}
            enableZoom
            enablePan={false}
            enableRotate
            zoomSpeed={0.6}
            minDistance={1.2}
            maxDistance={7}
            maxPolarAngle={Math.PI * 0.62}
            target={[0, 0, 0]}
          />
        </Canvas>

        {/* Stage annotations */}
        <div className="pointer-events-none absolute top-4 left-5 font-mono text-[10px] tracking-[0.22em] uppercase text-muted-foreground fade-in">
          Fig. 1 — {explodedView ? "Exploded assembly" : "Assembled unit"}
        </div>
        <div className="pointer-events-none absolute bottom-4 left-5 font-mono text-[10px] tracking-[0.22em] uppercase text-muted-foreground/80">
          Drag to rotate · Scroll to zoom · Click a part
        </div>
      </div>

      {/* Sidebar */}
      <aside className="w-[340px] shrink-0 border-l border-border bg-background flex flex-col min-h-0">
        {/* Controls */}
        <div className="px-6 py-4 border-b border-border">
          <div className="flex gap-2">
            <button
              onClick={() => setAutoRotate(!autoRotate)}
              className={controlClass(autoRotate)}
            >
              {autoRotate ? <Pause size={12} /> : <Play size={12} />}
              Rotation
            </button>
            <button
              onClick={() => setExplodedView(!explodedView)}
              className={controlClass(explodedView)}
            >
              Exploded
            </button>
          </div>
        </div>

        {/* Selected component */}
        <div className="px-6 py-5 border-b border-border min-h-[126px]">
          {componentInfo ? (
            <div className="fade-in" key={componentInfo.key}>
              <p className="font-mono text-[10px] tracking-[0.25em] uppercase text-accent mb-1.5">
                Part {String(selectedIndex + 1).padStart(2, "0")} / {String(allComponents.length).padStart(2, "0")}
              </p>
              <h3 className="font-display font-medium text-[22px] leading-tight text-foreground">
                {componentInfo.name}
              </h3>
              <p className="text-[13px] text-muted-foreground leading-relaxed mt-1.5">
                {componentInfo.description}
              </p>
            </div>
          ) : (
            <div className="h-full flex flex-col justify-center">
              <p className="font-mono text-[10px] tracking-[0.25em] uppercase text-muted-foreground mb-1.5">
                Nothing selected
              </p>
              <p className="text-[13px] text-muted-foreground leading-relaxed">
                Click a part on the model — or pick one from the index below.
              </p>
            </div>
          )}
        </div>

        {/* Component index */}
        <div className="flex-1 min-h-0 flex flex-col">
          <p className="px-6 pt-4 pb-2 font-mono text-[10px] tracking-[0.25em] uppercase text-muted-foreground">
            Component index
          </p>
          <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3">
            {allComponents.map(({ key, name, color }, i) => {
              const active = selectedPart === key;
              return (
                <button
                  key={key}
                  onClick={() => setSelectedPart(key)}
                  className={`w-full flex items-center gap-3 px-3 py-[7px] rounded-md text-left transition-colors ${
                    active
                      ? "bg-foreground text-background"
                      : "text-foreground hover:bg-secondary"
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] w-5 shrink-0 ${
                      active ? "text-background/70" : "text-muted-foreground"
                    }`}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="text-[13px] truncate flex-1">{name}</span>
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
