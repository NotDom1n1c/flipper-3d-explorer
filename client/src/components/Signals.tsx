/* What leaves and reaches the device, made visible. Lengths are true to the model where they fit:
   the model is 2 units long and stands for 100 mm, so Bluetooth's 12.5 cm wave is 2.5 units. */
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { FlipperOS } from "@/lib/flipperOS";

const INK = new THREE.Color("#C2410C");

const material = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { uT: { value: 0 }, uA: { value: 0 }, uInk: { value: INK }, ...uniforms },
    transparent: true,
    depthWrite: false,
  });

/** Rings around the device that ride on the wave itself. */
function waveRings() {
  const pos: number[] = [];
  const RINGS = 90;
  const SEG = 120;
  for (let i = 0; i < RINGS; i++) {
    const r = 0.35 + i * 0.085;
    for (let k = 0; k < SEG; k++)
      for (const j of [k, k + 1]) {
        const a = (j / SEG) * Math.PI * 2;
        pos.push(r, a, i / RINGS);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const m = material(
    `uniform float uT,uLen,uDir; varying float vR,vW;
     void main(){ float r=position.x,a=position.y; float ph=6.2832*(r/uLen)-uDir*uT*4.2; vW=sin(ph); vR=position.z;
       float amp=.20*smoothstep(.3,1.,r)/(1.+r*.10);
       gl_Position=projectionMatrix*modelViewMatrix*vec4(cos(a)*r,vW*amp,sin(a)*r,1.); }`,
    `uniform vec3 uInk; uniform float uA; varying float vR,vW;
     void main(){ gl_FragColor=vec4(uInk,uA*pow(1.-vR,1.4)*(.12+.88*smoothstep(-.2,1.,vW))); }`,
    { uLen: { value: 2.5 }, uDir: { value: 1 } }
  );
  return new THREE.LineSegments(g, m);
}

/** Magnetic field lines of the coil: near fields have no waves, they swing back and forth. */
function fieldLines() {
  const pos: number[] = [];
  const inf: number[] = [];
  const PL = 14;
  const N = 60;
  for (let p = 0; p < PL; p++)
    for (const L of [0.55, 0.85, 1.25]) {
      const az = (p / PL) * Math.PI * 2;
      for (let k = 0; k < N; k++)
        for (const j of [k, k + 1]) {
          const th = 0.12 + (j / N) * (Math.PI - 0.24);
          const r = L * Math.sin(th) ** 2;
          pos.push(Math.cos(az) * r * Math.sin(th), Math.cos(th) * r * 1.5, Math.sin(az) * r * Math.sin(th) * 0.8);
          inf.push(j / N, L);
        }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("inf", new THREE.Float32BufferAttribute(inf, 2));
  const m = material(
    `attribute vec2 inf; varying vec2 vI; void main(){ vI=inf; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    `uniform vec3 uInk; uniform float uA,uT,uFast; varying vec2 vI;
     void main(){ float sw=sin(uT*uFast); float d=fract(vI.x*vI.y*9.-sin(uT*uFast)*.55);
       float dash=smoothstep(.0,.12,d)*smoothstep(.62,.5,d);
       gl_FragColor=vec4(uInk,uA*(.12+.65*dash)*(1.25-vI.y*.62)*(.45+.55*abs(cos(uT*uFast)))+0.*sw); }`,
    { uFast: { value: 3 } }
  );
  return new THREE.LineSegments(g, m);
}

/** Light bursts leaving the infrared window; the pattern is the real code of the pressed key. */
function irBeam() {
  const pos: number[] = [];
  const RINGS = 160;
  const SEG = 28;
  const LEN = 3.2;
  for (let i = 0; i < RINGS; i++) {
    const d = (i / RINGS) * LEN;
    const r = 0.05 + d * 0.2;
    for (let k = 0; k < SEG; k++)
      for (const j of [k, k + 1]) {
        const a = (j / SEG) * Math.PI * 2;
        pos.push(-d, Math.sin(a) * r, Math.cos(a) * r * 1.2);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const tex = new THREE.DataTexture(new Uint8Array(128), 128, 1, THREE.RedFormat);
  tex.needsUpdate = true;
  const m = material(
    `varying float vD; void main(){ vD=-position.x; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    `uniform vec3 uInk; uniform float uA,uAge; uniform sampler2D uCode; varying float vD;
     void main(){ float q=(uAge*2.6-vD)/4.2; float on=(q>0.&&q<1.)?texture2D(uCode,vec2(q,.5)).r:0.;
       gl_FragColor=vec4(uInk,uA*(on*.85+.05)*(1.-vD/3.2)); }`,
    { uAge: { value: 99 }, uCode: { value: tex } }
  );
  return new THREE.LineSegments(g, m);
}

export function Signals({ os }: { os: FlipperOS }) {
  const rings = useMemo(waveRings, []);
  const field = useMemo(fieldLines, []);
  const beam = useMemo(irBeam, []);
  useMemo(() => [rings, field, beam].forEach((o) => o.layers.set(1)), [rings, field, beam]);
  const card = useRef<THREE.Group>(null);
  const cardY = useRef(-2.4);
  const shown = useRef({ rings: 0, field: 0, beam: 0 });

  useFrame((_, dt) => {
    const s = os.signal;
    const step = 1 - Math.exp(-dt * 6);
    const want = {
      rings: s.kind === "subghz" || s.kind === "ble" ? s.level : 0,
      field: s.kind === "nfc" || s.kind === "rfid" ? s.level : 0,
      beam: s.kind === "ir" ? 1 : 0,
    };
    (Object.keys(want) as (keyof typeof want)[]).forEach((k) => {
      shown.current[k] += (want[k] - shown.current[k]) * step;
      const o = { rings, field, beam }[k];
      const m = o.material as THREE.ShaderMaterial;
      o.visible = shown.current[k] > 0.01;
      m.uniforms.uA.value = shown.current[k];
      m.uniforms.uT.value = os.t;
    });
    const r = (rings.material as THREE.ShaderMaterial).uniforms;
    if (s.kind === "ble" || s.kind === "subghz") {
      r.uLen.value = s.kind === "ble" ? 2.5 : 1.73; // 69 cm would be 13.8 units, drawn at one eighth
      r.uDir.value = s.dir;
    }
    if (s.kind === "nfc" || s.kind === "rfid") (field.material as THREE.ShaderMaterial).uniforms.uFast.value = s.kind === "nfc" ? 4.5 : 1.8;
    const b = (beam.material as THREE.ShaderMaterial).uniforms;
    b.uAge.value = s.irAge;
    const img = b.uCode.value.image as { data: Uint8Array };
    if (img.data !== os.frame) {
      img.data = os.frame;
      b.uCode.value.needsUpdate = true;
    }
    // the card slides under the back of the device
    const on = s.kind === "nfc" || s.kind === "rfid";
    cardY.current += ((on ? -0.42 : -2.4) - cardY.current) * (1 - Math.exp(-dt * 3.2));
    if (card.current) {
      card.current.visible = cardY.current > -2.2;
      card.current.position.y = cardY.current;
      card.current.scale.setScalar(s.kind === "rfid" ? 0.62 : 1);
    }
  });

  return (
    <group>
      <primitive object={rings} />
      <primitive object={field} position={[0, -0.12, 0]} />
      <primitive object={beam} position={[-0.98, 0, 0]} />
      <group ref={card} position={[0, -2.4, 0]} rotation={[0, 0.16, 0]}>
        {/* a bank-card sized tag, 85.6 x 54 mm, with its copper coil */}
        <mesh>
          <boxGeometry args={[1.71, 0.018, 1.08]} />
          <meshStandardMaterial color="#F8F6EF" roughness={0.45} />
        </mesh>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} position={[0, 0.011, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[1.5 - i * 0.07, 0.88 - i * 0.07, 1]}>
            <ringGeometry args={[0.488, 0.5, 4, 1, Math.PI / 4]} />
            <meshStandardMaterial color="#B87333" metalness={0.8} roughness={0.35} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
