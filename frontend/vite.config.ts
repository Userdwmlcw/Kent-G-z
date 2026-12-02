import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const api = env.API_URL ?? "http://localhost:8000";
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: {
      port: 5173,
      // Geliştirmede API aynı kökenden sunulur: çerez (yenileme anahtarı) ve CORS sorunsuz çalışır
      proxy: { "/api": { target: api, changeOrigin: false } },
    },
    preview: { port: 4173, proxy: { "/api": { target: api, changeOrigin: false } } },
    build: {
      target: "es2022",
      chunkSizeWarningLimit: 700,
      sourcemap: true,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes("node_modules/recharts") || id.includes("node_modules/d3-")) return "charts";
            if (id.includes("node_modules/leaflet")) return "maps";
            if (id.includes("node_modules/hls.js")) return "video";
            return undefined;
          },
        },
      },
    },
  };
});
