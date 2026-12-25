import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "portfolio-v2",
    entrypoint: "src/server.ts",
    compatibilityDate: "2025-09-02",
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: true },
    // The custom domain is set in the dashboard. Without this, a second copy of the site is served at workers.dev.
    workersDev: false,
    // The value lives in Cloudflare (`cf workers secrets update`), never here.
    env: { UMAMI_PROXY_SECRET: bindings.secret() },
  },
});
