import { defineConfig } from "vite";

export default defineConfig({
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
