import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const cases = [
  { name: "development without a flag or database override", mode: "development", flag: "", database: "https://configured.example.test", enabled: true },
  { name: "development without a configured database", mode: "development", flag: "", database: "", enabled: true },
  { name: "production without the local verification flag", mode: "production", flag: "", database: "http://127.0.0.1:55321", enabled: false },
  { name: "production with a flag but a non-local database", mode: "production", flag: "local", database: "https://configured.example.test", enabled: false },
  { name: "production with the existing isolated verification configuration", mode: "production", flag: "local", database: "http://127.0.0.1:55321", enabled: true },
];

for (const scenario of cases) test(`Reunion visibility: ${scenario.name}`, () => {
  const result = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", `
    import { reunionEnabled, templates, getTemplatePackage } from "./src/lib/catalog.ts";
    console.log(JSON.stringify({
      enabled: reunionEnabled,
      registered: templates.some((template) => template.slug === "the-reunion"),
      plan: getTemplatePackage("the-reunion").id,
      database: process.env.NEXT_PUBLIC_SUPABASE_URL,
    }));
  `], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, NODE_ENV: scenario.mode, NEXT_PUBLIC_CARDORA_REUNION: scenario.flag, NEXT_PUBLIC_SUPABASE_URL: scenario.database },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    enabled: scenario.enabled,
    registered: scenario.enabled,
    plan: "basic",
    database: scenario.database,
  });
});
