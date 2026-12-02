import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
const server = {
  host: "127.0.0.1",
  port: 5178,
  strictPort: true,
  proxy: { "/api": "http://127.0.0.1:4318" },
};
export default defineConfig({ plugins: [tailwind()], server, preview: server });
