import { defineConfig } from "vite";

export default defineConfig({
  server: {
    allowedHosts: true,
    hmr: false,
  },
  resolve: {
    dedupe: ["three"],
  },
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three")) {
            return "three-vendor";
          }
        },
      },
    },
  },
});
