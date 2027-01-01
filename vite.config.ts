import { fileURLToPath, URL } from "node:url";
import fs from "node:fs";
import VueI18nPlugin from "@intlify/unplugin-vue-i18n/vite";
import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";
import ViteYaml from "@modyfi/vite-plugin-yaml";
import path from "path";
import { nodePolyfills } from "vite-plugin-node-polyfills";

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  let publicPath = "/";

  switch (env.VITE_NODE_ENV) {
    case "staging":
      publicPath = "/web-wallet-vuejs";
      break;
    case "production":
      publicPath = "";
      break;
    case "development":
      publicPath = "/";
      break;
  }
  return {
    define: {
      BUILD_YEAR :new Date().getFullYear()
    },
    base: publicPath,
    plugins: [
      {
        name: "mainnet-csp-and-guardian-pin-inject",
        closeBundle() {
          const distDir = path.resolve(__dirname, "dist");
          const mainnetApiRaw = String(env.VITE_CLOB_MAINNET_API_URL || process.env.VITE_CLOB_MAINNET_API_URL || "").trim();
          const mainnetVaultRaw = String(env.VITE_BSC_MAINNET_VAULT_ADDRESS || process.env.VITE_BSC_MAINNET_VAULT_ADDRESS || "").trim();

          // 1. Inject VITE_CLOB_MAINNET_API_URL https:// + wss:// origins into dist/_headers CSP connect-src!
          if (mainnetApiRaw) {
            try {
              const parsed = new URL(mainnetApiRaw);
              if (parsed.protocol === "https:") {
                const httpsOrigin = parsed.origin;
                const wssOrigin = `wss://${parsed.host}`;
                const headersPath = path.join(distDir, "_headers");
                if (fs.existsSync(headersPath)) {
                  let hdr = fs.readFileSync(headersPath, "utf8");
                  if (!hdr.includes(httpsOrigin)) {
                    hdr = hdr.replace(
                      "connect-src 'self'",
                      `connect-src 'self' ${httpsOrigin} ${wssOrigin}`
                    );
                    fs.writeFileSync(headersPath, hdr, "utf8");
                  }
                }
              }
            } catch (_) {}
          }

          // 2. Inject VITE_BSC_MAINNET_VAULT_ADDRESS into dist/guardian-pause.js & default dist/guardian-pause.html to Mainnet (56)!
          if (/^0x[0-9a-fA-F]{40}$/.test(mainnetVaultRaw) && !/^0x0{40}$/i.test(mainnetVaultRaw)) {
            const gpPath = path.join(distDir, "guardian-pause.js");
            if (fs.existsSync(gpPath)) {
              let gp = fs.readFileSync(gpPath, "utf8");
              gp = gp.replace(
                "defaultVault: '',",
                `defaultVault: '${mainnetVaultRaw}',`
              );
              fs.writeFileSync(gpPath, gp, "utf8");
            }
            const gpHtmlPath = path.join(distDir, "guardian-pause.html");
            if (fs.existsSync(gpHtmlPath)) {
              let html = fs.readFileSync(gpHtmlPath, "utf8");
              html = html
                .replace(
                  '<option value="97" selected>BSC Testnet (Chain ID 97)</option>\n      <option value="56">BSC Mainnet (Chain ID 56)</option>',
                  '<option value="56" selected>BSC Mainnet (Chain ID 56)</option>\n      <option value="97">BSC Testnet (Chain ID 97)</option>'
                )
                .replace(
                  'value="0x1602f94cB0e3A989F2C6e3bAd99c2C85b21860f3"',
                  `value="${mainnetVaultRaw}"`
                )
                .replace(
                  'href="https://testnet.bscscan.com/address/0x1602f94cB0e3A989F2C6e3bAd99c2C85b21860f3#writeContract"',
                  `href="https://bscscan.com/address/${mainnetVaultRaw}#writeContract"`
                );
              fs.writeFileSync(gpHtmlPath, html, "utf8");
            }
          }
        },
      },
      {
        name: "block-admin-api",
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const url = req.url || "";
            // Security Invariant: Block sensitive internal Cockpit and Admin endpoints from public exposure
            if (
              url.startsWith("/api/action/") ||
              url.startsWith("/api/admin/") ||
              url.startsWith("/api/logs")
            ) {
              res.statusCode = 403;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, error: "Forbidden: Endpoint is restricted to internal localhost operator" }));
              return;
            }
            next();
          });
        },
      },
      //experimental features
      vue({
        script:{
          defineModel:true,
          propsDestructure: true
        }
      }),
      VueI18nPlugin({
        include: path.resolve(__dirname, "./src/assets/locales/**"),
      }),
      ViteYaml(),
      nodePolyfills({
        // Whether to polyfill `node:` protocol imports.
        protocolImports: true,
      }),
    ],
    resolve: {
      alias: {
        vue: "vue/dist/vue.esm-bundler.js",
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      host: "0.0.0.0",
      port: 3030,
      proxy: {
        "/api": {
          target: "http://127.0.0.1:8088",
          changeOrigin: true,
        },
      },
    },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 2500,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("node_modules")) {
              if (
                id.includes("tsjs-xpx-chain-sdk") ||
                id.includes("crypto-js") ||
                id.includes("jose") ||
                id.includes("ethers") ||
                id.includes("@noble") ||
                id.includes("@js-joda") ||
                id.includes("decimal.js") ||
                id.includes("bn.js") ||
                id.includes("rxjs") ||
                id.includes("tslib")
              ) {
                return "vendor-chain-core";
              }
              if (
                id.includes("mathjs") ||
                id.includes("typed-function") ||
                id.includes("complex.js") ||
                id.includes("fraction.js")
              ) {
                return "vendor-math";
              }
              if (id.includes("primevue") || id.includes("@fortawesome")) {
                return "vendor-ui";
              }
              if (
                id.includes("vue-router") ||
                id.includes("vue-i18n") ||
                id.includes("@intlify") ||
                id.includes("/vue/") ||
                id.includes("/@vue/")
              ) {
                return "vendor-vue";
              }
            }
          },
        },
      },
    },
  };
});
