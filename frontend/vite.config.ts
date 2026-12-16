import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// In development, Vite plays the role nginx plays in production: one origin that
// routes /api/<service> to each independently running backend service.
const svc = (port: number, ws = false) => ({ target: `http://localhost:${port}`, changeOrigin: false, ws });

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: {
    rollupOptions: {
      output: { manualChunks: { react: ["react", "react-dom", "react-router-dom"], charts: ["recharts"], query: ["@tanstack/react-query", "axios"] } },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api/identity": svc(8001),
      "/api/catalog": svc(8002),
      "/api/inventory": svc(8003),
      "/api/orders": svc(8004),
      "/api/analytics": svc(8005, true),
      "/uploads": svc(8001),
    },
  },
});
