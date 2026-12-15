import { defineConfig } from "vite";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "three/addons/loaders/OBJLoader.js": path.resolve(__dirname, "vendor/OBJLoader.js"),
      three: path.resolve(__dirname, "vendor/three.module.js"),
    },
  },
  build: {
    outDir: "dist",
  },
  server: {
    proxy: {
      "/api": {
        target: "http://localhost:8765",
        changeOrigin: true,
      },
    },
  },
});
