import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5175 },
  // Three pages: the office app, and the driver's and vendors' pages their private links open.
  build: { rollupOptions: { input: { main: "index.html", driver: "driver.html", vendor: "vendor.html" } } },
});
