// Leaflet'i uygulamanın içine gömer: harita WebView'ı internetten kütüphane indirmeden açılır.
// Kullanım: node scripts/embed-leaflet.mjs  (leaflet sürümü değişince yeniden çalıştırın)
import { readFileSync, writeFileSync } from "node:fs";

const js = readFileSync("node_modules/leaflet/dist/leaflet.js", "utf8").replace(/\/\/# sourceMappingURL=.*$/m, "");
const css = readFileSync("node_modules/leaflet/dist/leaflet.css", "utf8");
const version = JSON.parse(readFileSync("node_modules/leaflet/package.json", "utf8")).version;
writeFileSync(
  "src/components/leaflet-assets.ts",
  `// Otomatik üretildi: scripts/embed-leaflet.mjs (Leaflet ${version}, BSD-2-Clause)\nexport const LEAFLET_JS = ${JSON.stringify(js)};\nexport const LEAFLET_CSS = ${JSON.stringify(css)};\n`,
);
console.log(`Leaflet ${version} gömüldü (${Math.round((js.length + css.length) / 1024)} KB)`);
