import { RotateCcw, Sparkles, Wine } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

export type BottleSilhouette = "whiskey" | "rum" | "gin" | "vodka" | "wine" | "beer" | "can";

export type BarRailBottle = {
  id: string;
  name: string;
  brand: string;
  silhouette: BottleSilhouette;
  liquidColor: string;
  backlightColor: string;
  labelTint: string;
  pegsTotal: number;
  pegsRemaining: number;
  pegsSold: number;
  pricePerPegNu: number;
  incomeNu: number;
  /** 0–1 live shelf fill. When set, liquid height follows this instead of pegs. */
  fillRatio?: number;
};

export const DEMO_RAIL_BOTTLES: BarRailBottle[] = [
  {
    id: "rail-1",
    name: "Red Label",
    brand: "Johnnie Walker",
    silhouette: "whiskey",
    liquidColor: "#d97706",
    backlightColor: "#f59e0b",
    labelTint: "#fef3c7",
    pegsTotal: 25,
    pegsRemaining: 19,
    pegsSold: 6,
    pricePerPegNu: 220,
    incomeNu: 1320,
  },
  {
    id: "rail-2",
    name: "Old Monk XXX",
    brand: "Mohan Meakin",
    silhouette: "rum",
    liquidColor: "#92400e",
    backlightColor: "#ea580c",
    labelTint: "#fed7aa",
    pegsTotal: 25,
    pegsRemaining: 14,
    pegsSold: 11,
    pricePerPegNu: 160,
    incomeNu: 1760,
  },
  {
    id: "rail-3",
    name: "Bombay Sapphire",
    brand: "London Dry Gin",
    silhouette: "gin",
    liquidColor: "#38bdf8",
    backlightColor: "#0ea5e9",
    labelTint: "#e0f2fe",
    pegsTotal: 25,
    pegsRemaining: 21,
    pegsSold: 4,
    pricePerPegNu: 260,
    incomeNu: 1040,
  },
  {
    id: "rail-4",
    name: "Absolut Pure",
    brand: "Swedish Vodka",
    silhouette: "vodka",
    liquidColor: "#e2e8f0",
    backlightColor: "#7dd3fc",
    labelTint: "#f8fafc",
    pegsTotal: 25,
    pegsRemaining: 12,
    pegsSold: 13,
    pricePerPegNu: 200,
    incomeNu: 2600,
  },
  {
    id: "rail-5",
    name: "Single Malt 12Y",
    brand: "Glenfiddich",
    silhouette: "whiskey",
    liquidColor: "#b45309",
    backlightColor: "#fbbf24",
    labelTint: "#fde68a",
    pegsTotal: 25,
    pegsRemaining: 9,
    pegsSold: 16,
    pricePerPegNu: 450,
    incomeNu: 7200,
  },
  {
    id: "rail-6",
    name: "Emerald Herbal",
    brand: "House Reserve",
    silhouette: "gin",
    liquidColor: "#10b981",
    backlightColor: "#34d399",
    labelTint: "#d1fae5",
    pegsTotal: 25,
    pegsRemaining: 17,
    pegsSold: 8,
    pricePerPegNu: 280,
    incomeNu: 2240,
  },
];

/** Custom LatheGeometry bottle silhouettes (radius, y). */
function silhouettePoints(kind: BottleSilhouette, scale = 1): THREE.Vector2[] {
  const raw: Array<[number, number]> =
    kind === "rum"
      ? [
          [0, 0],
          [0.52, 0],
          [0.64, 0.14],
          [0.68, 0.85],
          [0.62, 1.38],
          [0.36, 1.72],
          [0.2, 1.92],
          [0.2, 2.38],
          [0.23, 2.42],
        ]
      : kind === "gin"
        ? [
            [0, 0],
            [0.46, 0],
            [0.52, 0.18],
            [0.56, 1.15],
            [0.48, 1.62],
            [0.24, 1.96],
            [0.18, 2.52],
            [0.21, 2.58],
          ]
        : kind === "vodka"
          ? [
              [0, 0],
              [0.42, 0],
              [0.44, 0.2],
              [0.44, 1.75],
              [0.36, 2.02],
              [0.17, 2.25],
          [0.17, 2.75],
          [0.2, 2.8],
        ]
      : kind === "wine"
        ? [
            [0, 0],
            [0.5, 0],
            [0.54, 0.12],
            [0.56, 1.22],
            [0.42, 1.78],
            [0.18, 2.18],
            [0.15, 2.72],
            [0.18, 2.78],
          ]
        : kind === "beer"
          ? [
              [0, 0],
              [0.48, 0],
              [0.5, 0.16],
              [0.5, 1.42],
              [0.38, 1.78],
              [0.2, 2.08],
              [0.18, 2.48],
              [0.22, 2.54],
            ]
          : kind === "can"
            ? [
                [0, 0],
                [0.5, 0],
                [0.52, 0.08],
                [0.52, 1.52],
                [0.5, 1.6],
                [0.28, 1.68],
                [0.28, 1.74],
              ]
            : [
                // tall whiskey
                [0, 0],
                [0.47, 0],
                [0.5, 0.15],
                [0.5, 1.55],
                [0.42, 1.88],
                [0.19, 2.15],
                [0.19, 2.78],
                [0.22, 2.84],
              ];
  return raw.map(([r, y]) => new THREE.Vector2(r * scale, y * scale));
}

function bottleCapY(kind: BottleSilhouette): number {
  if (kind === "rum") return 2.42;
  if (kind === "gin") return 2.58;
  if (kind === "wine") return 2.78;
  if (kind === "beer") return 2.54;
  if (kind === "can") return 1.78;
  return 2.82;
}

function bottleLabelR(kind: BottleSilhouette): number {
  if (kind === "rum") return 0.685;
  if (kind === "gin") return 0.565;
  if (kind === "vodka") return 0.45;
  if (kind === "wine") return 0.57;
  if (kind === "beer" || kind === "can") return 0.53;
  return 0.51;
}

function bottleMaxLiquidH(kind: BottleSilhouette): number {
  if (kind === "rum") return 1.32;
  if (kind === "can") return 1.42;
  if (kind === "beer") return 1.4;
  return 1.58;
}

function bottleMeniscusR(kind: BottleSilhouette): number {
  if (kind === "rum") return 0.54;
  if (kind === "gin" || kind === "wine") return 0.44;
  if (kind === "can" || kind === "beer") return 0.42;
  return 0.39;
}

function bottleFillRatio(b: BarRailBottle): number {
  if (typeof b.fillRatio === "number" && Number.isFinite(b.fillRatio)) {
    return Math.max(0, Math.min(1, b.fillRatio));
  }
  if (b.pegsTotal <= 0) return 0;
  return Math.max(0, Math.min(1, b.pegsRemaining / b.pegsTotal));
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function makeLabelTexture(name: string, brand: string, tint: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = tint;
    ctx.lineWidth = 6;
    ctx.strokeRect(18, 18, 476, 220);
    ctx.strokeStyle = "rgba(217,179,108,0.55)";
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 28, 456, 200);

    ctx.fillStyle = tint;
    ctx.font = "600 22px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText(brand.toUpperCase(), 256, 86);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 44px Georgia, serif";
    ctx.fillText(name.slice(0, 18), 256, 146);

    ctx.fillStyle = "rgba(217,179,108,0.9)";
    ctx.font = "600 18px system-ui, sans-serif";
    ctx.fillText("RESERVE • 30ML PEG", 256, 194);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

type BottleRig = {
  id: string;
  group: THREE.Group;
  liquidMesh: THREE.Mesh;
  liquidGeo: THREE.LatheGeometry;
  meniscusMesh: THREE.Mesh;
  meniscusBaseY: number;
  meniscusPositions: Float32Array;
  backlight: THREE.PointLight;
  baseX: number;
  baseY: number;
  sloshEnergy: number;
  pourTimer: number;
  hoverLift: number;
  maxLiquidH: number;
};

type Props = {
  bottles?: BarRailBottle[];
  onPourPeg?: (bottleId: string) => void;
  title?: string;
};

/**
 * Photorealistic 3D CGI Bar Bottle Rail (Pure Three.js — zero React 19 peer conflicts).
 * - MeshPhysicalMaterial glass refraction (transmission 0.92, roughness 0.08, ior 1.52, thickness 0.4)
 * - Backlit brushed-brass & dark oak luxury shelf with per-bottle caustic point lights
 * - Real-time animated meniscus sloshing + hover lift/tilt + click-to-pour 1 peg
 * - Horizontal scroll slider + mouse parallax + glassmorphic floating HUD
 */
export function BarBottleRail3D({ bottles: initialProp, onPourPeg, title = "3D Backlit Bar Rail" }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [bottles, setBottles] = useState<BarRailBottle[]>(() =>
    initialProp && initialProp.length > 0 ? initialProp : DEMO_RAIL_BOTTLES,
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [pouringName, setPouringName] = useState<string | null>(null);
  const [hudPos, setHudPos] = useState<{ x: number; y: number }>({ x: 50, y: 18 });

  const bottlesRef = useRef(bottles);
  bottlesRef.current = bottles;
  const scrollRef = useRef(scrollOffset);
  scrollRef.current = scrollOffset;
  const rigsRef = useRef<BottleRig[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  hoveredIdRef.current = hoveredId;
  const onPourRef = useRef(onPourPeg);
  onPourRef.current = onPourPeg;

  // Keep synced when live prop changes length/ids
  useEffect(() => {
    if (initialProp && initialProp.length > 0) {
      setBottles(initialProp);
    }
  }, [initialProp]);

  const maxScroll = useMemo(() => Math.max(0, (bottles.length - 5) * 2.2), [bottles.length]);

  const handleRestock = useCallback(() => {
    setBottles((prev) =>
      prev.map((b) => ({
        ...b,
        pegsRemaining: b.pegsTotal,
      })),
    );
    for (const rig of rigsRef.current) {
      rig.sloshEnergy = 0.85;
    }
  }, []);

  const hoveredBottle = useMemo(
    () => bottles.find((b) => b.id === hoveredId) ?? null,
    [bottles, hoveredId],
  );

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const width = container.clientWidth || 720;
    const height = container.clientHeight || 360;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x09090d);
    scene.fog = new THREE.FogExp2(0x09090d, 0.045);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 60);
    camera.position.set(0, 2.3, 8.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Subtle luxury ambient + rim lighting
    scene.add(new THREE.HemisphereLight(0xfde68a, 0x0f172a, 0.55));
    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.4);
    keyLight.position.set(4, 7, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd97706, 0.65);
    rimLight.position.set(-5, 3, -4);
    scene.add(rimLight);

    // Backlit dark oak & brushed brass shelf
    const shelfGroup = new THREE.Group();
    scene.add(shelfGroup);

    const oakMat = new THREE.MeshStandardMaterial({
      color: 0x1c130d,
      roughness: 0.42,
      metalness: 0.15,
    });
    const shelfBase = new THREE.Mesh(new THREE.BoxGeometry(Math.max(14, bottles.length * 2.5), 0.34, 2.6), oakMat);
    shelfBase.position.set(0, -0.17, 0);
    shelfGroup.add(shelfBase);

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc9a255,
      roughness: 0.22,
      metalness: 0.92,
    });
    const brassTrim = new THREE.Mesh(new THREE.BoxGeometry(Math.max(14, bottles.length * 2.5), 0.06, 0.08), brassMat);
    brassTrim.position.set(0, -0.02, 1.3);
    shelfGroup.add(brassTrim);

    // Glowing recessed back wall panel
    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.max(18, bottles.length * 3), 5.6),
      new THREE.MeshStandardMaterial({
        color: 0x120e0a,
        roughness: 0.72,
        metalness: 0.2,
      }),
    );
    backWall.position.set(0, 2.2, -1.35);
    shelfGroup.add(backWall);

    // Build custom glass bottles + liquid + meniscus + backlight
    const spacing = 2.15;
    const totalW = (bottles.length - 1) * spacing;
    const rigs: BottleRig[] = [];
    const pickTargets: THREE.Object3D[] = [];

    bottles.forEach((b, idx) => {
      const group = new THREE.Group();
      const baseX = idx * spacing - totalW / 2;
      const baseY = 0;
      group.position.set(baseX, baseY, 0);
      group.userData = { bottleId: b.id };
      shelfGroup.add(group);

      // Outer photorealistic glass shell
      const glassPts = silhouettePoints(b.silhouette, 1.0);
      const glassGeo = new THREE.LatheGeometry(glassPts, 36);
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        transmission: 0.92,
        roughness: 0.08,
        ior: 1.52,
        thickness: 0.4,
        metalness: 0.02,
        transparent: true,
        opacity: 1,
        reflectivity: 0.9,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      });
      const glassMesh = new THREE.Mesh(glassGeo, glassMat);
      glassMesh.userData = { bottleId: b.id };
      group.add(glassMesh);
      pickTargets.push(glassMesh);

      // Metallic cap
      const capY = bottleCapY(b.silhouette);
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(b.silhouette === "can" ? 0.3 : 0.21, b.silhouette === "can" ? 0.3 : 0.22, b.silhouette === "can" ? 0.08 : 0.28, 24),
        b.silhouette === "can"
          ? new THREE.MeshStandardMaterial({ color: 0xc0c8d4, metalness: 0.86, roughness: 0.22 })
          : brassMat,
      );
      cap.position.y = capY;
      group.add(cap);

      // Embossed front label
      const labelTex = makeLabelTexture(b.name, b.brand, b.labelTint);
      const labelR = bottleLabelR(b.silhouette);
      const labelGeo = new THREE.CylinderGeometry(labelR, labelR, b.silhouette === "can" ? 1.05 : 0.82, 28, 1, true, -0.85, 1.7);
      const labelMat = new THREE.MeshStandardMaterial({
        map: labelTex,
        roughness: 0.65,
        metalness: 0.15,
      });
      const labelMesh = new THREE.Mesh(labelGeo, labelMat);
      labelMesh.position.y = b.silhouette === "can" ? 0.82 : b.silhouette === "rum" ? 0.78 : 0.98;
      group.add(labelMesh);

      // Inner dynamic liquid mesh
      const liqPts = silhouettePoints(b.silhouette, 0.88);
      const maxLiquidH = bottleMaxLiquidH(b.silhouette);
      const liquidGeo = new THREE.LatheGeometry(liqPts, 32);
      const liquidMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(b.liquidColor),
        emissive: new THREE.Color(b.backlightColor),
        emissiveIntensity: 0.34,
        roughness: 0.12,
        metalness: 0.05,
        transparent: true,
        opacity: 0.9,
      });
      const liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
      liquidMesh.position.y = 0.09;
      group.add(liquidMesh);

      // Animated top meniscus disc for real-time sloshing
      const menRadius = bottleMeniscusR(b.silhouette);
      const menGeo = new THREE.CircleGeometry(menRadius, 28);
      menGeo.rotateX(-Math.PI / 2);
      const meniscusPositions = (menGeo.attributes.position.array as Float32Array).slice();
      const menMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(b.backlightColor),
        emissive: new THREE.Color(b.backlightColor),
        emissiveIntensity: 0.65,
        roughness: 0.15,
        transparent: true,
        opacity: 0.9,
      });
      const meniscusMesh = new THREE.Mesh(menGeo, menMat);
      group.add(meniscusMesh);

      // Per-bottle warm caustic backlight
      const backlight = new THREE.PointLight(new THREE.Color(b.backlightColor), 3.4, 5.2, 2);
      backlight.position.set(baseX, 1.15, -0.82);
      shelfGroup.add(backlight);

      rigs.push({
        id: b.id,
        group,
        liquidMesh,
        liquidGeo,
        meniscusMesh,
        meniscusBaseY: 0.09,
        meniscusPositions,
        backlight,
        baseX,
        baseY,
        sloshEnergy: 0.25,
        pourTimer: 0,
        hoverLift: 0,
        maxLiquidH,
      });
    });
    rigsRef.current = rigs;

    // Interaction: parallax + hover + click-to-pour
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let targetCamX = 0;
    let targetCamY = 2.3;

    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      pointer.set(nx, ny);
      targetCamX = nx * 1.1;
      targetCamY = 2.25 + ny * 0.35;

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickTargets, false);
      const hitId = hits[0]?.object?.userData?.bottleId;
      if (typeof hitId === "string") {
        setHoveredId(hitId);
        setHudPos({
          x: Math.min(82, Math.max(18, ((e.clientX - rect.left) / rect.width) * 100)),
          y: Math.min(68, Math.max(16, ((e.clientY - rect.top) / rect.height) * 100 - 10)),
        });
        renderer.domElement.style.cursor = "pointer";
      } else {
        setHoveredId(null);
        renderer.domElement.style.cursor = "default";
      }
    };

    const onClick = () => {
      const id = hoveredIdRef.current;
      if (!id) return;
      const rig = rigsRef.current.find((r) => r.id === id);
      if (rig) {
        rig.pourTimer = 1.0;
        rig.sloshEnergy = 1.4;
      }
      setBottles((prev) =>
        prev.map((b) => {
          if (b.id !== id || b.pegsRemaining <= 0) return b;
          setPouringName(b.name);
          window.setTimeout(() => setPouringName(null), 950);
          return {
            ...b,
            pegsRemaining: b.pegsRemaining - 1,
            pegsSold: b.pegsSold + 1,
            incomeNu: b.incomeNu + b.pricePerPegNu,
          };
        }),
      );
      onPourRef.current?.(id);
    };

    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault();
        setScrollOffset((s) => Math.max(-maxScroll / 2, Math.min(maxScroll / 2, s + (e.deltaX || e.deltaY) * 0.01)));
      }
    };

    const el = renderer.domElement;
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("click", onClick);
    el.addEventListener("wheel", onWheel, { passive: false });

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 360;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    const clock = new THREE.Clock();
    let raf = 0;

    const animate = () => {
      raf = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      // Smooth camera parallax
      camera.position.x += (targetCamX - camera.position.x) * 0.06;
      camera.position.y += (targetCamY - camera.position.y) * 0.06;
      camera.lookAt(0, 1.35, 0);

      // Smooth horizontal rail scroll
      shelfGroup.position.x += (-scrollRef.current - shelfGroup.position.x) * 0.1;

      const curList = bottlesRef.current;
      for (let i = 0; i < rigsRef.current.length; i += 1) {
        const rig = rigsRef.current[i]!;
        const data = curList.find((x) => x.id === rig.id);
        const ratio = data ? bottleFillRatio(data) : 0;

        // Smooth hover lift & subtle tilt
        const isHover = hoveredIdRef.current === rig.id;
        rig.hoverLift += ((isHover ? 0.34 : 0) - rig.hoverLift) * 0.12;
        if (isHover) rig.sloshEnergy = Math.max(rig.sloshEnergy, 0.55);

        // Pouring animation
        let pourTilt = 0;
        if (rig.pourTimer > 0) {
          rig.pourTimer = Math.max(0, rig.pourTimer - 0.025);
          pourTilt = Math.sin(rig.pourTimer * Math.PI) * 0.58;
        }

        rig.group.position.y = rig.baseY + rig.hoverLift + Math.sin(t * 2 + i) * 0.012;
        rig.group.rotation.z = pourTilt + (isHover ? Math.sin(t * 3.2) * 0.035 : 0);
        rig.group.rotation.y = isHover ? Math.sin(t * 1.6) * 0.16 : 0;

        // Dynamic caustic backlight intensity
        rig.backlight.intensity += ((isHover ? 8.2 : 3.2) - rig.backlight.intensity) * 0.12;

        // Liquid height scales to pegsRemaining / pegsTotal
        const targetScaleY = Math.max(0.01, ratio * 0.72);
        rig.liquidMesh.scale.y += (targetScaleY - rig.liquidMesh.scale.y) * 0.1;
        rig.liquidMesh.visible = ratio > 0.01;

        // Animated top meniscus sloshing
        rig.sloshEnergy += (0.14 - rig.sloshEnergy) * 0.02;
        const menY = rig.meniscusBaseY + targetScaleY * 2.15;
        rig.meniscusMesh.position.y = menY;
        rig.meniscusMesh.visible = ratio > 0.01;
        const posAttr = rig.meniscusMesh.geometry.attributes.position;
        const arr = posAttr.array as Float32Array;
        const base = rig.meniscusPositions;
        for (let k = 0; k < arr.length; k += 3) {
          const bx = base[k]!;
          const bz = base[k + 2]!;
          arr[k + 1] =
            Math.sin(t * 5.2 + bx * 5 + i) * 0.045 * rig.sloshEnergy +
            Math.cos(t * 4.1 + bz * 4 + i) * 0.035 * rig.sloshEnergy;
        }
        posAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("click", onClick);
      el.removeEventListener("wheel", onWheel);
      renderer.dispose();
    };
    // Re-init scene only when bottle count changes
  }, [bottles.length, maxScroll]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-amber-500/20 bg-[#09090d] shadow-2xl">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/50 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-2 text-amber-100">
          <Sparkles className="size-4 text-amber-400" aria-hidden />
          <span className="text-xs font-bold uppercase tracking-[0.14em]">{title}</span>
          {pouringName ? (
            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
              Pouring 1 peg · {pouringName}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden text-[11px] text-slate-400 sm:inline">
            Hover to inspect · Click bottle to pour 1 peg
          </span>
          <button
            type="button"
            onClick={handleRestock}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 cursor-pointer"
          >
            <RotateCcw className="size-3.5" aria-hidden /> Restock Bar
          </button>
        </div>
      </div>

      {/* 3D Canvas */}
      <div ref={hostRef} className="h-[340px] w-full touch-pan-y sm:h-[380px]" />

      {/* Glassmorphic Floating Hover HUD */}
      {hoveredBottle ? (
        <div
          className="pointer-events-none absolute z-20 w-56 -translate-x-1/2 -translate-y-full rounded-xl border border-amber-400/30 bg-slate-950/75 p-3 text-white shadow-2xl backdrop-blur-xl"
          style={{ left: `${hudPos.x}%`, top: `${hudPos.y}%` }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[10px] font-semibold uppercase tracking-widest text-amber-300">
              {hoveredBottle.brand}
            </span>
            <Wine className="size-3.5 text-amber-400" aria-hidden />
          </div>
          <div className="mt-0.5 truncate text-sm font-bold">{hoveredBottle.name}</div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.round((hoveredBottle.pegsRemaining / Math.max(1, hoveredBottle.pegsTotal)) * 100)}%`,
                backgroundColor: hoveredBottle.backlightColor,
              }}
            />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
            <span className="text-slate-400">Remaining</span>
            <span className="text-right font-mono font-semibold">
              {hoveredBottle.pegsRemaining} / {hoveredBottle.pegsTotal} pegs
            </span>
            <span className="text-slate-400">Sold</span>
            <span className="text-right font-mono font-semibold">
              {hoveredBottle.pegsSold} pegs
            </span>
            <span className="text-slate-400">Income</span>
            <span className="text-right font-mono font-bold text-emerald-400">
              Nu {hoveredBottle.incomeNu.toLocaleString("en-BT")}
            </span>
          </div>
        </div>
      ) : null}

      {/* Horizontal shelf scroll slider */}
      {maxScroll > 0 ? (
        <div className="flex items-center gap-3 border-t border-white/10 bg-black/55 px-4 py-2 text-[11px] text-slate-300">
          <span className="shrink-0 font-semibold uppercase tracking-wider text-slate-400">
            Scroll Shelf
          </span>
          <input
            type="range"
            min={-maxScroll / 2}
            max={maxScroll / 2}
            step={0.1}
            value={scrollOffset}
            onChange={(e) => setScrollOffset(Number(e.target.value))}
            className="h-1.5 flex-1 accent-amber-400"
            aria-label="Scroll bar bottle rail"
          />
        </div>
      ) : null}
    </div>
  );
}
