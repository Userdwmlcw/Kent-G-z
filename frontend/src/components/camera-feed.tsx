"use client";

import { VideoOff } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { CameraSummary } from "@/lib/types";
import { cn } from "./ui/cn";

export interface CameraFeedHandle {
  /** O anki kareyi JPEG olarak döndürür (rapora eklemek için). Yayın CORS'a kapalıysa null. */
  capture: () => Promise<Blob | null>;
}

type Profile = "clear" | "clear_traffic" | "snow_light" | "snow_heavy" | "ice" | "roof_ice";

interface SceneConfig {
  sky: [string, string];
  snowCover: number;
  flakes: number;
  cars: number;
  carSpeed: number;
  ice: boolean;
  roofIce: boolean;
}

const SCENES: Record<Profile, SceneConfig> = {
  clear: { sky: ["#9fb7d1", "#dbe6f0"], snowCover: 0.12, flakes: 0, cars: 5, carSpeed: 1, ice: false, roofIce: false },
  clear_traffic: { sky: ["#9fb7d1", "#dbe6f0"], snowCover: 0.1, flakes: 0, cars: 14, carSpeed: 0.45, ice: false, roofIce: false },
  snow_light: { sky: ["#8e9aa8", "#c9d1da"], snowCover: 0.35, flakes: 90, cars: 6, carSpeed: 0.7, ice: false, roofIce: false },
  snow_heavy: { sky: ["#7d8794", "#b9c1ca"], snowCover: 0.82, flakes: 260, cars: 3, carSpeed: 0.25, ice: false, roofIce: false },
  ice: { sky: ["#93a6ba", "#d3dde8"], snowCover: 0.25, flakes: 15, cars: 4, carSpeed: 0.45, ice: true, roofIce: false },
  roof_ice: { sky: ["#8f9db0", "#ccd6e0"], snowCover: 0.45, flakes: 40, cars: 4, carSpeed: 0.6, ice: false, roofIce: true },
};

function seeded(seedText: string): () => number {
  let h = 2166136261;
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const W = 480;
const H = 270;
const HORIZON = 120;

/**
 * Demo kamera görüntüsü: gerçek yayın yokken, kameranın senaryosuna göre (kar, buzlanma,
 * çatı buzu, trafik) tarayıcıda canlı bir sahne çizer. Ekranda "SİMÜLASYON" etiketi bulunur.
 */
function useSimulation(canvas: React.RefObject<HTMLCanvasElement | null>, camera: CameraSummary, active: boolean) {
  useEffect(() => {
    const el = canvas.current;
    if (!el || !active) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const scene = SCENES[(camera.simulationProfile as Profile) ?? "clear"] ?? SCENES.clear;
    const rand = seeded(camera.code);

    const buildings = Array.from({ length: 11 }, (_, i) => ({
      x: i * 46 - 10 + rand() * 10,
      w: 38 + rand() * 18,
      h: 40 + rand() * 60,
      shade: 70 + Math.floor(rand() * 50),
    }));
    const flakes = Array.from({ length: scene.flakes }, () => ({ x: rand() * W, y: rand() * H, r: 0.6 + rand() * 1.8, v: 0.5 + rand() * 1.4 }));
    const cars = Array.from({ length: scene.cars }, (_, i) => ({
      t: rand(),
      lane: i % 2,
      color: ["#c0392b", "#2c3e50", "#ecf0f1", "#7f8c8d", "#2980b9", "#16a085"][Math.floor(rand() * 6)] ?? "#7f8c8d",
      speed: (0.0015 + rand() * 0.0015) * scene.carSpeed,
    }));

    let frame = 0;
    let raf = 0;
    let last = 0;

    const roadX = (t: number, side: -1 | 1) => W / 2 + side * (18 + t * 230);

    const draw = (time: number) => {
      raf = requestAnimationFrame(draw);
      if (time - last < 70) return; // ~14 fps yeterli
      last = time;
      frame++;

      const sky = ctx.createLinearGradient(0, 0, 0, HORIZON);
      sky.addColorStop(0, scene.sky[0]);
      sky.addColorStop(1, scene.sky[1]);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, HORIZON);

      // Binalar (+ çatı karı / saçak buzu)
      for (const b of buildings) {
        const top = HORIZON - b.h;
        ctx.fillStyle = `rgb(${b.shade},${b.shade + 6},${b.shade + 14})`;
        ctx.fillRect(b.x, top, b.w, b.h);
        ctx.fillStyle = "rgba(255,236,170,0.55)";
        for (let wy = top + 6; wy < HORIZON - 6; wy += 10) for (let wx = b.x + 4; wx < b.x + b.w - 6; wx += 9) ctx.fillRect(wx, wy, 4, 5);
        const cap = scene.roofIce ? 7 : scene.snowCover > 0.3 ? 4 : 2;
        ctx.fillStyle = "#f4f8fb";
        ctx.fillRect(b.x - 2, top - cap, b.w + 4, cap);
        if (scene.roofIce) {
          ctx.fillStyle = "rgba(210,235,250,0.95)";
          for (let ix = b.x; ix < b.x + b.w; ix += 5) {
            const len = 5 + ((ix * 13 + b.h) % 11);
            ctx.beginPath();
            ctx.moveTo(ix, top);
            ctx.lineTo(ix + 3, top);
            ctx.lineTo(ix + 1.5, top + len);
            ctx.fill();
          }
        }
      }

      // Zemin (kaldırım + kar)
      ctx.fillStyle = scene.snowCover > 0.3 ? "#e9eef2" : "#9aa3ab";
      ctx.fillRect(0, HORIZON, W, H - HORIZON);

      // Yol (perspektif)
      ctx.beginPath();
      ctx.moveTo(roadX(0, -1), HORIZON);
      ctx.lineTo(roadX(0, 1), HORIZON);
      ctx.lineTo(roadX(1, 1), H);
      ctx.lineTo(roadX(1, -1), H);
      ctx.closePath();
      ctx.fillStyle = "#3b4148";
      ctx.fill();
      ctx.fillStyle = `rgba(245,248,250,${scene.snowCover})`;
      ctx.fill();
      if (scene.ice) {
        ctx.fillStyle = "rgba(170,215,240,0.28)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        for (let i = 0; i < 6; i++) {
          const t = ((i * 0.17 + frame * 0.002) % 1) ** 1.2;
          ctx.beginPath();
          ctx.moveTo(roadX(t, -1) + 20, HORIZON + t * (H - HORIZON));
          ctx.lineTo(roadX(t, 1) - 40, HORIZON + t * (H - HORIZON) + 3);
          ctx.stroke();
        }
      }

      // Şerit çizgileri (yoğun karda görünmez)
      if (scene.snowCover < 0.7) {
        ctx.fillStyle = "rgba(240,240,220,0.8)";
        for (let i = 0; i < 9; i++) {
          const t = ((i / 9 + frame * 0.004 * scene.carSpeed) % 1) ** 2;
          const y = HORIZON + t * (H - HORIZON);
          const w = 1 + t * 4;
          ctx.fillRect(W / 2 - w / 2, y, w, 4 + t * 14);
        }
      } else {
        // tekerlek izleri
        ctx.strokeStyle = "rgba(90,98,108,0.35)";
        ctx.lineWidth = 3;
        for (const off of [-60, -30, 30, 60]) {
          ctx.beginPath();
          ctx.moveTo(W / 2 + off * 0.1, HORIZON);
          ctx.lineTo(W / 2 + off * 1.6, H);
          ctx.stroke();
        }
        ctx.lineWidth = 1;
      }

      // Araçlar
      for (const car of [...cars].sort((a, b) => a.t - b.t)) {
        car.t += car.speed;
        if (car.t > 1) car.t = 0;
        const t = car.t ** 2;
        const y = HORIZON + t * (H - HORIZON);
        const scale = 0.15 + t * 1.2;
        const laneOffset = (car.lane === 0 ? -0.5 : 0.5) * (12 + t * 110);
        const cw = 34 * scale;
        const ch = 18 * scale;
        const x = W / 2 + laneOffset - cw / 2;
        ctx.fillStyle = car.color;
        ctx.fillRect(x, y - ch, cw, ch);
        ctx.fillStyle = "rgba(30,40,50,0.7)";
        ctx.fillRect(x + cw * 0.15, y - ch * 0.95, cw * 0.7, ch * 0.35);
        if (scene.snowCover > 0.3) {
          ctx.fillStyle = "#f8fbfd";
          ctx.fillRect(x + cw * 0.1, y - ch - 2 * scale, cw * 0.8, 3 * scale);
        }
        ctx.fillStyle = "rgba(255,200,80,0.9)";
        ctx.fillRect(x + 1, y - ch * 0.35, 3 * scale, 2 * scale);
        ctx.fillRect(x + cw - 4 * scale, y - ch * 0.35, 3 * scale, 2 * scale);
      }

      // Kar taneleri
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      for (const f of flakes) {
        f.y += f.v * (scene.flakes > 150 ? 2.2 : 1.3);
        f.x += Math.sin((f.y + frame) * 0.03) * 0.6 + 0.4;
        if (f.y > H) {
          f.y = -4;
          f.x = Math.random() * W;
        }
        if (f.x > W) f.x = 0;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (scene.flakes > 150) {
        ctx.fillStyle = "rgba(220,226,232,0.22)";
        ctx.fillRect(0, 0, W, H);
      }

      // Kamera bindirmeleri
      const now = new Date();
      ctx.font = "600 11px ui-monospace, Menlo, monospace";
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(0, 0, W, 18);
      ctx.fillStyle = "#fff";
      ctx.fillText(`${camera.code}  ${camera.name}`.slice(0, 52), 6, 13);
      const ts = now.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
      ctx.fillText(ts, W - ctx.measureText(ts).width - 6, 13);
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(W - 76, H - 16, 76, 16);
      ctx.fillStyle = "#fbbf24";
      ctx.font = "700 9px ui-monospace, Menlo, monospace";
      ctx.fillText("SİMÜLASYON", W - 70, H - 5);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [canvas, camera, active]);
}

/** Ekranda görünmeyen yayınları duraklat (12+ kamera aynı anda açıkken işlemciyi korur) */
function useVisible(ref: React.RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? false), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return visible;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.88);
    } catch {
      resolve(null); // CORS ile "kirlenmiş" tuval
    }
  });
}

export const CameraFeed = forwardRef<CameraFeedHandle, { camera: CameraSummary; className?: string }>(function CameraFeed(
  { camera, className },
  ref,
) {
  const wrapper = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const media = useRef<HTMLImageElement & HTMLVideoElement>(null);
  const visible = useVisible(wrapper);
  const [tick, setTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const offline = camera.status !== "ONLINE";

  useSimulation(canvas, camera, visible && camera.streamType === "SIMULATED" && !offline);

  // Anlık görüntü kameraları 5 sn'de bir yenilenir
  useEffect(() => {
    if (camera.streamType !== "SNAPSHOT" || !visible) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 5000);
    return () => window.clearInterval(id);
  }, [camera.streamType, visible]);

  // HLS: Safari yerel destekler, diğer tarayıcılar için hls.js yüklenir
  useEffect(() => {
    if (camera.streamType !== "HLS" || !camera.streamUrl || !media.current || offline) return;
    const video = media.current;
    let destroy: (() => void) | undefined;
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = camera.streamUrl;
    } else {
      void import("hls.js").then(({ default: Hls }) => {
        if (!Hls.isSupported()) return setFailed(true);
        const hls = new Hls({ lowLatencyMode: true });
        hls.loadSource(camera.streamUrl ?? "");
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_e, data) => data.fatal && setFailed(true));
        destroy = () => hls.destroy();
      });
    }
    return () => destroy?.();
  }, [camera.streamType, camera.streamUrl, offline]);

  useImperativeHandle(ref, () => ({
    capture: async () => {
      if (camera.streamType === "SIMULATED" && canvas.current) return canvasToBlob(canvas.current);
      const el = media.current;
      if (!el) return null;
      const c = document.createElement("canvas");
      c.width = (el as HTMLVideoElement).videoWidth || el.naturalWidth || 1280;
      c.height = (el as HTMLVideoElement).videoHeight || el.naturalHeight || 720;
      const g = c.getContext("2d");
      if (!g) return null;
      try {
        g.drawImage(el, 0, 0, c.width, c.height);
      } catch {
        return null;
      }
      return canvasToBlob(c);
    },
  }));

  return (
    <div ref={wrapper} className={cn("relative aspect-video overflow-hidden bg-slate-900", className)}>
      {offline || failed || (camera.streamType !== "SIMULATED" && !camera.streamUrl) ? (
        <div className="flex h-full flex-col items-center justify-center gap-1 text-slate-400">
          <VideoOff className="size-6" />
          <span className="text-xs">{camera.status === "MAINTENANCE" ? "Bakımda" : "Yayın alınamıyor"}</span>
        </div>
      ) : camera.streamType === "SIMULATED" ? (
        <canvas ref={canvas} width={W} height={H} className="size-full" aria-label={`${camera.name} canlı görüntü (simülasyon)`} />
      ) : camera.streamType === "HLS" ? (
        <video ref={media} className="size-full object-cover" muted autoPlay playsInline crossOrigin="anonymous" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- canlı MJPEG / anlık görüntü akışı
        <img
          ref={media}
          src={camera.streamType === "SNAPSHOT" ? `${camera.streamUrl}${camera.streamUrl?.includes("?") ? "&" : "?"}t=${tick}` : (camera.streamUrl ?? "")}
          alt={`${camera.name} canlı görüntü`}
          crossOrigin="anonymous"
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
      {!offline && !failed && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-bold text-white">
          <span className="size-1.5 animate-pulse rounded-full bg-red-500" /> CANLI
        </span>
      )}
    </div>
  );
});
