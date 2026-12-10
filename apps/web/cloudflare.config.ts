import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "dimsum-braille-transcribe",
    compatibilityDate: "2026-12-10",
    domains: ["transcribe.dimsumbrl.work"],
    assets: {
      notFoundHandling: "single-page-application",
    },
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
  },
});
