import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "electron/**/*.test.ts"],
    // The mock-client integration suite waits on real sockets; under a full parallel run the
    // default 5 s per test is too tight.
    testTimeout: 20000,
  },
});
