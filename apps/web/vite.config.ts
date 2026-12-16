import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `pnpm dev` (scripts/dev.mjs) runs the core on KODO_PORT with KODO_TOKEN and
// points this proxy at it; the built UI is served by the core itself.
const core = `http://127.0.0.1:${process.env.KODO_PORT ?? "7420"}`;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    proxy: {
      "/api": {
        target: core,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on("proxyReq", (req) => req.setHeader("host", core.replace("http://", "")));
        },
      },
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
