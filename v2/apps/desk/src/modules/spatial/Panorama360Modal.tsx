import { Compass, RotateCcw, Smartphone, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

type Props = {
  title: string;
  subtitle?: string;
  imageUrl: string;
  onClose: () => void;
};

/**
 * Phase 2 — Built-in 360° equirectangular walkthrough viewer using Three.js.
 * Supports touch/mouse look-around, wheel zoom (FOV), and mobile gyroscope.
 */
export function Panorama360Modal({ title, subtitle, imageUrl, onClose }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [gyroOn, setGyroOn] = useState(false);
  const gyroOnRef = useRef(false);
  gyroOnRef.current = gyroOn;

  const lonRef = useRef(0);
  const latRef = useRef(0);
  const fovRef = useRef(72);

  const toggleGyro = async () => {
    if (gyroOn) {
      setGyroOn(false);
      return;
    }
    const devOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<"granted" | "denied">;
    };
    if (typeof devOrient?.requestPermission === "function") {
      try {
        const res = await devOrient.requestPermission();
        if (res !== "granted") return;
      } catch {
        return;
      }
    }
    setGyroOn(true);
  };

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    setStatus("loading");
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(fovRef.current, width / height, 0.1, 1100);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const sphereGeo = new THREE.SphereGeometry(500, 60, 40);
    sphereGeo.scale(-1, 1, 1);

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    let mesh: THREE.Mesh | null = null;
    loader.load(
      imageUrl,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshBasicMaterial({ map: tex });
        mesh = new THREE.Mesh(sphereGeo, mat);
        scene.add(mesh);
        setStatus("ready");
      },
      undefined,
      () => setStatus("error"),
    );

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startLon = 0;
    let startLat = 0;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      startLon = lonRef.current;
      startLat = latRef.current;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      lonRef.current = (startX - e.clientX) * 0.14 + startLon;
      latRef.current = Math.max(-85, Math.min(85, (e.clientY - startY) * 0.14 + startLat));
    };
    const onUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      fovRef.current = Math.max(35, Math.min(100, fovRef.current + e.deltaY * 0.04));
      camera.fov = fovRef.current;
      camera.updateProjectionMatrix();
    };
    const onGyro = (e: DeviceOrientationEvent) => {
      if (!gyroOnRef.current || e.alpha == null || e.beta == null) return;
      lonRef.current = -e.alpha;
      latRef.current = Math.max(-85, Math.min(85, e.beta - 90));
    };

    const el = renderer.domElement;
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    el.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("deviceorientation", onGyro);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    const target = new THREE.Vector3();
    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const phi = THREE.MathUtils.degToRad(90 - latRef.current);
      const theta = THREE.MathUtils.degToRad(lonRef.current);
      target.set(
        500 * Math.sin(phi) * Math.cos(theta),
        500 * Math.cos(phi),
        500 * Math.sin(phi) * Math.sin(theta),
      );
      camera.lookAt(target);
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("deviceorientation", onGyro);
      if (mesh) {
        sphereGeo.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      renderer.dispose();
    };
  }, [imageUrl]);

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-slate-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={`360 view ${title}`}
    >
      <header className="flex items-center justify-between gap-2 border-b border-white/10 bg-slate-900/90 px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <Compass className="size-4 text-sky-400" aria-hidden />
            <span className="truncate">{title} · 360°</span>
          </div>
          {subtitle ? (
            <p className="m-0 truncate text-[11px] text-slate-300">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void toggleGyro()}
            className={`inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ${
              gyroOn ? "bg-sky-500 text-slate-950" : "bg-white/10 text-white"
            }`}
          >
            <Smartphone className="size-3.5" aria-hidden />
            {gyroOn ? "Gyro ON" : "Gyro"}
          </button>
          <button
            type="button"
            onClick={() => {
              lonRef.current = 0;
              latRef.current = 0;
              fovRef.current = 72;
            }}
            aria-label="Reset view"
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg bg-white/10"
          >
            <RotateCcw className="size-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close 360 viewer"
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg bg-white/15"
          >
            <X className="size-4" />
          </button>
        </div>
      </header>

      <div className="relative flex-1 touch-none">
        <div ref={hostRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
        {status === "loading" ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-200">
            Loading 360° panorama…
          </div>
        ) : null}
        {status === "error" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 p-6 text-center text-sm text-slate-200">
            <p className="m-0 font-semibold">Could not load 360° panorama</p>
            <p className="m-0 max-w-md text-xs text-slate-400">
              Make sure the image URL is publicly accessible with CORS enabled (e.g., an equirectangular JPG/PNG from your bucket or CDN).
            </p>
          </div>
        ) : null}
      </div>

      <footer className="border-t border-white/10 bg-slate-900/90 px-4 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] text-center text-[11px] text-slate-300">
        Drag to look around · Scroll to zoom · Tap Gyro on phone to walk in augmented mode
      </footer>
    </div>
  );
}
