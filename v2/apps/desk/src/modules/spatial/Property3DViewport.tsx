import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { HkStatus, Room } from "../../lib/front-office-store";
import {
  viewTypeColor,
  type NoiseZone,
  type RoomSpatialMeta,
} from "../../lib/spatial-store";

export type ColorMode = "status" | "view" | "noise";
export type StaySignal = "vacant" | "arriving" | "in_house" | "departing";

export type SpatialRoomRenderItem = {
  room: Room;
  meta: RoomSpatialMeta;
  signal: StaySignal;
  hk: HkStatus;
  highlighted?: boolean;
  selected?: boolean;
};

type Props = {
  items: SpatialRoomRenderItem[];
  bearingDeg: number;
  explodeFactor: number; // 0 = compact building, 1 = exploded floors
  isolatedFloor: number | null; // null = all floors
  colorMode: ColorMode;
  highlightClusterIds: string[];
  modelUrl?: string;
  placeName?: string;
  lat?: number | null;
  lng?: number | null;
  onSelectRoom: (roomId: string) => void;
};

function roomColorHex(item: SpatialRoomRenderItem, mode: ColorMode): string {
  if (mode === "view") {
    return viewTypeColor(item.meta.viewType);
  }
  if (mode === "noise") {
    const n: NoiseZone = item.meta.noiseZone;
    return n === "quiet" ? "#10b981" : n === "moderate" ? "#f59e0b" : "#ef4444";
  }
  // Live operational status
  if (item.hk === "ooo") return "#ef4444";
  if (item.signal === "arriving") return "#06b6d4";
  if (item.signal === "departing") return "#f97316";
  if (item.signal === "in_house") return "#3b82f6";
  if (item.hk === "dirty") return "#f59e0b";
  if (item.hk === "inspected") return "#0d9488";
  if (item.hk === "clean") return "#10b981";
  return "#64748b";
}

function makeRoomLabelSprite(text: string, sub?: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 128);
    ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
    ctx.beginPath();
    ctx.roundRect(24, 18, 208, 92, 18);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 46px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 128, sub ? 52 : 66);

    if (sub) {
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "600 22px system-ui, -apple-system, sans-serif";
      ctx.fillText(sub, 128, 88);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 1.6, 1);
  return sprite;
}

export function Property3DViewport({
  items,
  bearingDeg,
  explodeFactor,
  isolatedFloor,
  colorMode,
  highlightClusterIds,
  modelUrl,
  placeName,
  lat,
  lng,
  onSelectRoom,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectRoom);
  onSelectRef.current = onSelectRoom;
  const [lidarState, setLidarState] = useState<"idle" | "loading" | "loaded" | "error">("idle");

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const width = container.clientWidth || 360;
    const height = container.clientHeight || 420;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    scene.fog = new THREE.FogExp2(0x0f172a, 0.011);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 300);
    camera.position.set(22, 20, 26);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minDistance = 8;
    controls.maxDistance = 85;
    controls.target.set(0, 4, 0);

    // Lighting rig
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 0.95);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xfffbeb, 1.15);
    dir.position.set(24, 38, 22);
    dir.castShadow = true;
    dir.shadow.mapSize.width = 1024;
    dir.shadow.mapSize.height = 1024;
    scene.add(dir);

    // Ground grid & compass base
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(42, 48),
      new THREE.MeshStandardMaterial({ color: 0x132033, roughness: 0.95 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.1;
    ground.receiveShadow = true;
    scene.add(ground);

    const grid = new THREE.GridHelper(64, 32, 0x334155, 0x1e293b);
    grid.position.y = -0.05;
    scene.add(grid);

    // Building root rotated by compass bearing
    const building = new THREE.Group();
    building.rotation.y = (-bearingDeg * Math.PI) / 180;
    scene.add(building);

    // Phase 3: Optional LiDAR / .GLB / .GLTF architectural backdrop
    const trimmedModel = modelUrl?.trim() ?? "";
    if (trimmedModel && /\.(glb|gltf)(\?.*)?$/i.test(trimmedModel)) {
      setLidarState("loading");
      const gltfLoader = new GLTFLoader();
      gltfLoader.load(
        trimmedModel,
        (gltf) => {
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const m = obj as THREE.Mesh;
              const mat = m.material as THREE.MeshStandardMaterial;
              if (mat && typeof mat === "object" && "opacity" in mat) {
                mat.transparent = true;
                mat.opacity = 0.72;
              }
            }
          });
          building.add(gltf.scene);
          setLidarState("loaded");
        },
        undefined,
        () => setLidarState("error"),
      );
    } else {
      setLidarState("idle");
    }

    // North arrow indicator anchored on ground
    const northArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, 0.15, 0),
      18,
      0x38bdf8,
      2.2,
      1.3,
    );
    scene.add(northArrow);
    const northLabel = makeRoomLabelSprite("N", "North");
    northLabel.position.set(0, 1.4, -19.5);
    northLabel.scale.set(2.8, 1.4, 1);
    scene.add(northLabel);

    const visibleItems =
      isolatedFloor === null
        ? items
        : items.filter((it) => it.room.floor === isolatedFloor);

    const floors = [...new Set(visibleItems.map((it) => it.room.floor))].sort((a, b) => a - b);
    const floorGap = 3.2 + explodeFactor * 5.2;
    const baseFloorIndex = floors[0] ?? 0;

    // Floor slab plates
    const floorPositions = new Map<number, number>();
    let minX = -8;
    let maxX = 8;
    let minZ = -6;
    let maxZ = 6;
    for (const it of visibleItems) {
      minX = Math.min(minX, it.meta.posX - it.meta.width / 2 - 1.5);
      maxX = Math.max(maxX, it.meta.posX + it.meta.width / 2 + 1.5);
      minZ = Math.min(minZ, it.meta.posY - it.meta.depth / 2 - 1.5);
      maxZ = Math.max(maxZ, it.meta.posY + it.meta.depth / 2 + 1.5);
    }
    const slabW = Math.max(18, maxX - minX);
    const slabD = Math.max(14, maxZ - minZ);
    const slabCenterX = (minX + maxX) / 2;
    const slabCenterZ = (minZ + maxZ) / 2;

    for (const fl of floors) {
      const y = (fl - baseFloorIndex) * floorGap;
      floorPositions.set(fl, y);
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(slabW, 0.25, slabD),
        new THREE.MeshStandardMaterial({
          color: 0x1e293b,
          transparent: true,
          opacity: 0.72,
          roughness: 0.85,
        }),
      );
      slab.position.set(slabCenterX, y, slabCenterZ);
      slab.receiveShadow = true;
      building.add(slab);

      // Lift / stairs core marker
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 2.3, 2.4),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6 }),
      );
      core.position.set(slabCenterX, y + 1.25, slabCenterZ);
      building.add(core);
      const coreLabel = makeRoomLabelSprite("LIFT", `F${fl}`);
      coreLabel.position.set(slabCenterX, y + 3.0, slabCenterZ);
      coreLabel.scale.set(2.2, 1.1, 1);
      building.add(coreLabel);
    }

    // Room 3D boxes + view arrows + labels
    const pickables: THREE.Mesh[] = [];
    const clusterSet = new Set(highlightClusterIds);
    const clusterPoints: THREE.Vector3[] = [];
    const roomCenters = new Map<string, THREE.Vector3>();

    for (const it of visibleItems) {
      const y = floorPositions.get(it.room.floor) ?? 0;
      const roomH = 2.35;
      const isCluster = clusterSet.has(it.room.id);
      const isSelected = Boolean(it.selected);
      const hex = roomColorHex(it, colorMode);

      const geom = new THREE.BoxGeometry(it.meta.width, roomH, it.meta.depth);
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(hex),
        emissive: new THREE.Color(isSelected ? 0xfbbf24 : isCluster ? 0x38bdf8 : 0x000000),
        emissiveIntensity: isSelected ? 0.5 : isCluster ? 0.42 : 0,
        roughness: 0.42,
        metalness: 0.08,
        transparent: true,
        opacity: isSelected || isCluster || clusterSet.size === 0 ? 0.92 : 0.32,
      });

      const mesh = new THREE.Mesh(geom, mat);
      const cx = it.meta.posX;
      const cz = it.meta.posY;
      mesh.position.set(cx, y + roomH / 2 + 0.14, cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { roomId: it.room.id };
      building.add(mesh);
      pickables.push(mesh);

      const center = new THREE.Vector3(cx, y + roomH + 0.65, cz);
      roomCenters.set(it.room.id, center);
      if (isCluster) clusterPoints.push(center);

      // Edge wireframe for crisp architectural look
      const edges = new THREE.EdgesGeometry(geom);
      const line = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
          color: isSelected ? 0xfde047 : isCluster ? 0x7dd3fc : 0xffffff,
          transparent: true,
          opacity: isSelected || isCluster ? 0.95 : 0.25,
        }),
      );
      mesh.add(line);

      // Window view direction vector arrow
      if (it.meta.viewType !== "none") {
        const rad = (it.meta.facingDeg * Math.PI) / 180;
        const dirVec = new THREE.Vector3(Math.sin(rad), 0, -Math.cos(rad)).normalize();
        const origin = new THREE.Vector3(cx, y + 1.3, cz).addScaledVector(
          dirVec,
          Math.min(it.meta.width, it.meta.depth) / 2 + 0.1,
        );
        const arrow = new THREE.ArrowHelper(
          dirVec,
          origin,
          1.45,
          new THREE.Color(viewTypeColor(it.meta.viewType)).getHex(),
          0.45,
          0.3,
        );
        building.add(arrow);
      }

      // Room number label sprite
      const sub = colorMode === "view" ? `★${it.meta.viewScore}` : it.room.typeCode;
      const label = makeRoomLabelSprite(it.room.number, sub);
      label.position.set(cx, y + roomH + 0.9, cz);
      label.scale.set(2.4, 1.2, 1);
      building.add(label);
    }

    // Draw glowing connector lines between highlighted friends & family cluster rooms
    if (clusterPoints.length >= 2) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints(clusterPoints);
      const lineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 2 });
      building.add(new THREE.Line(lineGeo, lineMat));
    }

    // Draw connecting doors link lines
    const drawnPairs = new Set<string>();
    for (const it of visibleItems) {
      if (!it.meta.connectingRoomId) continue;
      const pairKey = [it.room.id, it.meta.connectingRoomId].sort().join(":");
      if (drawnPairs.has(pairKey)) continue;
      const a = roomCenters.get(it.room.id);
      const b = roomCenters.get(it.meta.connectingRoomId);
      if (a && b) {
        drawnPairs.add(pairKey);
        const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
        building.add(
          new THREE.Line(geo, new THREE.LineDashedMaterial({ color: 0xfbbf24, dashSize: 0.4, gapSize: 0.25 })),
        );
      }
    }

    // Auto-frame camera target vertically
    const maxY = floors.length > 0 ? (floors.length - 1) * floorGap : 2;
    controls.target.set(slabCenterX, maxY / 2 + 1, slabCenterZ);

    // Raycast tap/click selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      const first = hits[0]?.object?.userData?.roomId;
      if (typeof first === "string") {
        onSelectRef.current(first);
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 360;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      renderer.dispose();
    };
  }, [items, bearingDeg, explodeFactor, isolatedFloor, colorMode, highlightClusterIds, modelUrl]);

  return (
    <div className="relative h-[min(62dvh,560px)] w-full overflow-hidden rounded-2xl border border-[var(--hos-line)] bg-[#0f172a]">
      <div
        ref={hostRef}
        className="h-full w-full touch-none"
        aria-label="Interactive 3D property map"
      />
      {lat != null && lng != null ? (
        <div className="pointer-events-none absolute bottom-3 left-3 max-w-[min(92%,28rem)] rounded-lg bg-slate-900/80 px-2.5 py-1 text-[11px] font-semibold text-white">
          Pin · {placeName?.trim() || "Property"} · {lat.toFixed(5)}, {lng.toFixed(5)}
        </div>
      ) : null}
      {lidarState !== "idle" ? (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-slate-900/80 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
          {lidarState === "loading"
            ? "Loading LiDAR 3D scan…"
            : lidarState === "loaded"
              ? "LiDAR scan active"
              : "LiDAR model failed to load (CORS/URL)"}
        </div>
      ) : null}
    </div>
  );
}
