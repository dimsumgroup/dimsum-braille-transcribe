import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "dimsum-braille-translator",
    compatibilityDate: "2026-12-10",
    domains: ["translate.dimsumbrl.work"],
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
