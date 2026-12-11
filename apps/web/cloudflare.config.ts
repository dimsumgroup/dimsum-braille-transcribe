import { defineConfig } from "cf/config";

export default defineConfig(({ mode }) => {
  const isBeta = mode === "beta";
  return {
    worker: {
      name: isBeta ? "dimsum-braille-transcribe-beta" : "dimsum-braille-transcribe",
      compatibilityDate: "2026-12-11",
      domains: [isBeta ? "beta.transcribe.dimsumbrl.work" : "transcribe.dimsumbrl.work"],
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
  };
});
