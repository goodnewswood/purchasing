import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5175 },
  // Two pages: the office app, and the driver's page that his private link opens.
  build: { rollupOptions: { input: { main: "index.html", driver: "driver.html" } } },
});
