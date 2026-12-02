import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || "0.0.0"),
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vendor-react",
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: "vendor-router",
              test: /[\\/]node_modules[\\/](react-router|react-router-dom)[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-icons",
              test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
              priority: 15,
            },
            {
              name: "vendor",
              test: /[\\/]node_modules[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      "/api": {
        target: "http://localhost:3312",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://localhost:3312",
        ws: true,
        configure: (proxy) => {
          proxy.on("error", (err: any) => {
            if (err?.code === "EPIPE" || err?.code === "ECONNRESET") {
              return;
            }
            console.error("[Vite WS Proxy Error]:", err.message);
          });
          proxy.on("proxyReqWs", (_proxyReq, _req, socket) => {
            socket.on("error", (err: any) => {
              if (err?.code === "EPIPE" || err?.code === "ECONNRESET") {
                return;
              }
            });
          });
        },
      },
    },
  },
});
