import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the API runs separately (pnpm server); Vite forwards /api to it.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": process.env.MYTHOS_API ?? "http://127.0.0.1:3000" } },
  build: { outDir: "dist", sourcemap: true },
});
