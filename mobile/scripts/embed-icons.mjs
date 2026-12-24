// Harita işaretleri (WebView/Leaflet) için lucide ikonlarını SVG metni olarak gömer.
// Kullanım: node scripts/embed-icons.mjs  (lucide-react-native sürümü değişince yeniden çalıştırın)
import { readFileSync, writeFileSync } from "node:fs";

const ICONS = { INFRASTRUCTURE: "droplets", WASTE: "trash-2", ROAD: "construction", LIGHTING: "lightbulb", PARKS: "trees", WEATHER: "snowflake", OTHER: "map-pin", RECURRING: "rotate-cw", RESOLVED: "check" };
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const out = {};
for (const [key, name] of Object.entries(ICONS)) {
  let src = readFileSync(`node_modules/lucide-react-native/dist/esm/icons/${name}.mjs`, "utf8");
  // Takma ad dosyaları asıl ikona yönlendirir (ör. trash-2 → trash)
  const alias = /export \{ default \} from '\.\/([\w-]+)\.mjs'/.exec(src);
  if (alias) src = readFileSync(`node_modules/lucide-react-native/dist/esm/icons/${alias[1]}.mjs`, "utf8");
  const literal = /const __iconData = (\{[\s\S]*?\n\});/.exec(src)?.[1];
  if (!literal) throw new Error(`${name}: ikon verisi bulunamadı`);
  const data = Function(`"use strict"; return (${literal});`)();
  out[key] = data.node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== "key").map(([k, v]) => `${k}="${esc(v)}"`).join(" ")}/>`).join("");
}
const version = JSON.parse(readFileSync("node_modules/lucide-react-native/package.json", "utf8")).version;
writeFileSync(
  "src/components/marker-icons.ts",
  `// Otomatik üretildi: scripts/embed-icons.mjs (lucide ${version}, ISC lisansı)\n/** Harita işaretleri için ikon gövdeleri (24×24 viewBox, çizgi ikon) */\nexport const MARKER_ICON_BODY = ${JSON.stringify(out, null, 2)} as const;\n`,
);
console.log(`${Object.keys(out).length} ikon gömüldü (lucide ${version})`);
