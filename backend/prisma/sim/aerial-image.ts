/**
 * Demo: drone tespitleri için sentetik kuşbakışı görüntü üretir (gerçek drone kamerası yerine).
 * Görüntüde "SİMÜLASYON" filigranı ve tespit kutusu bulunur.
 */
import sharp from "sharp";

export type AerialType =
  | "SNOW_ACCUMULATION"
  | "ROAD_BLOCKED_SNOW"
  | "ICE"
  | "ROOF_ICE"
  | "LITTERING"
  | "ILLEGAL_DUMPING"
  | "CONTAINER_OVERFLOW"
  | "FLOOD"
  | "ROAD_DAMAGE"
  | "FALLEN_TREE"
  | "TRAFFIC_CONGESTION";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function aerialImage(type: AerialType, label: string, seed: number): Promise<Buffer> {
  const r = rng(seed);
  const W = 960;
  const H = 640;
  const snowy = ["SNOW_ACCUMULATION", "ROAD_BLOCKED_SNOW", "ICE", "ROOF_ICE"].includes(type);
  const ground = snowy ? "#eef2f5" : "#8f9a7c";
  const parts: string[] = [`<rect width="${W}" height="${H}" fill="${ground}"/>`];
  // Bina blokları
  for (let i = 0; i < 14; i++) {
    const x = Math.floor(r() * W);
    const y = r() < 0.5 ? Math.floor(r() * 180) : 420 + Math.floor(r() * 200);
    const w = 70 + Math.floor(r() * 90);
    const h = 50 + Math.floor(r() * 70);
    const roof = snowy ? "#f8fafc" : ["#9b4f3a", "#6b7280", "#a16207"][i % 3];
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${roof}" stroke="#4b5563" stroke-width="2"/>`);
  }
  // Yol
  parts.push(`<rect x="0" y="250" width="${W}" height="140" fill="${snowy ? "#d9e1e7" : "#4b5563"}"/>`);
  if (!snowy) for (let x = 20; x < W; x += 80) parts.push(`<rect x="${x}" y="317" width="44" height="6" fill="#f3f4f6"/>`);
  let box = { x: 380, y: 240, w: 220, h: 160 };
  switch (type) {
    case "SNOW_ACCUMULATION":
    case "ROAD_BLOCKED_SNOW":
      parts.push(`<rect x="300" y="250" width="${type === "ROAD_BLOCKED_SNOW" ? 420 : 300}" height="140" fill="#ffffff"/>`);
      for (let i = 0; i < 4; i++) parts.push(`<path d="M0 ${280 + i * 25} Q 240 ${270 + i * 30} 300 ${285 + i * 22}" stroke="#9ca3af" stroke-width="5" fill="none"/>`);
      box = { x: 290, y: 240, w: type === "ROAD_BLOCKED_SNOW" ? 440 : 320, h: 160 };
      break;
    case "ICE":
      parts.push(`<rect x="340" y="250" width="280" height="140" fill="#bfe3f5" opacity="0.85"/>`);
      for (let i = 0; i < 8; i++) parts.push(`<line x1="${350 + i * 30}" y1="260" x2="${370 + i * 30}" y2="380" stroke="#ffffff" stroke-width="3" opacity="0.8"/>`);
      box = { x: 330, y: 240, w: 300, h: 160 };
      break;
    case "ROOF_ICE":
      parts.push(`<rect x="400" y="80" width="200" height="140" fill="#f8fafc" stroke="#4b5563" stroke-width="3"/>`);
      for (let x = 405; x < 600; x += 12) parts.push(`<polygon points="${x},220 ${x + 7},220 ${x + 3.5},${236 + (x % 9)}" fill="#a5d8f3"/>`);
      box = { x: 390, y: 70, w: 220, h: 180 };
      break;
    case "LITTERING":
    case "CONTAINER_OVERFLOW":
    case "ILLEGAL_DUMPING": {
      if (type !== "ILLEGAL_DUMPING") parts.push(`<rect x="440" y="395" width="70" height="40" fill="#166534" stroke="#052e16" stroke-width="3"/>`);
      const n = type === "ILLEGAL_DUMPING" ? 60 : 34;
      for (let i = 0; i < n; i++) {
        const cx = 400 + r() * 200;
        const cy = 380 + r() * 90;
        const color = type === "ILLEGAL_DUMPING" ? ["#a8a29e", "#78716c", "#d6d3d1"][i % 3] : ["#111827", "#f59e0b", "#e5e7eb", "#2563eb"][i % 4];
        parts.push(`<rect x="${cx}" y="${cy}" width="${8 + r() * 14}" height="${6 + r() * 12}" fill="${color}" transform="rotate(${Math.floor(r() * 90)} ${cx} ${cy})"/>`);
      }
      box = { x: 385, y: 370, w: 240, h: 120 };
      break;
    }
    case "FLOOD":
      parts.push(`<ellipse cx="480" cy="320" rx="230" ry="110" fill="#3b82f6" opacity="0.75"/>`);
      box = { x: 240, y: 200, w: 480, h: 240 };
      break;
    case "ROAD_DAMAGE":
      parts.push(`<ellipse cx="480" cy="330" rx="40" ry="26" fill="#1f2937"/><ellipse cx="560" cy="300" rx="22" ry="15" fill="#1f2937"/>`);
      box = { x: 420, y: 270, w: 180, h: 100 };
      break;
    case "FALLEN_TREE":
      parts.push(`<rect x="380" y="300" width="260" height="22" fill="#78350f" transform="rotate(-12 510 311)"/><circle cx="630" cy="285" r="60" fill="#15803d"/>`);
      box = { x: 360, y: 220, w: 340, h: 160 };
      break;
    case "TRAFFIC_CONGESTION":
      for (let i = 0; i < 26; i++) {
        const x = 20 + i * 36;
        const lane = i % 2 ? 268 : 335;
        parts.push(`<rect x="${x}" y="${lane}" width="28" height="44" rx="5" fill="${["#ef4444", "#e5e7eb", "#1f2937", "#3b82f6"][i % 4]}"/>`);
      }
      box = { x: 10, y: 255, w: 940, h: 130 };
      break;
  }
  parts.push(`<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="none" stroke="#ef4444" stroke-width="5"/>`);
  parts.push(`<rect x="${box.x}" y="${box.y - 30}" width="${Math.max(140, label.length * 11)}" height="30" fill="#ef4444"/>`);
  parts.push(`<text x="${box.x + 8}" y="${box.y - 9}" font-family="monospace" font-size="18" fill="#ffffff">${label}</text>`);
  parts.push(`<rect x="${W - 190}" y="${H - 36}" width="190" height="36" fill="#000" opacity="0.55"/>`);
  parts.push(`<text x="${W - 180}" y="${H - 12}" font-family="monospace" font-size="18" fill="#fbbf24">SİMÜLASYON</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join("")}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
}
