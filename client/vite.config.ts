import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// https://vite.dev/config/
export default defineConfig({
  envDir: path.resolve(__dirname, ".."),
  plugins: [react()],
  resolve: {
    alias: {
      shared: path.resolve(__dirname, "../shared/types"),
    },
  },
  server: {
    port: 5173,
    host: "localhost",
    strictPort: true,
    fs: {
      allow: [__dirname, path.resolve(__dirname, "../shared/types")],
    },
  },
});
