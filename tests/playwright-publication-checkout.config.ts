import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: ["independent-publication-ui.spec.ts", "publishing-dialog.spec.ts"],
  workers: 1,
  timeout: 90000,
  expect: { timeout: 15000 },
  use: { baseURL: "http://127.0.0.1:3101", viewport: { width: 390, height: 844 }, trace: "retain-on-failure" },
});
