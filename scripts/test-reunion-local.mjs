import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";

// Read only this disposable stack's API credentials; never log or persist them.
const [studio] = JSON.parse(execFileSync("/usr/local/bin/docker", ["inspect", "supabase_studio_reunion-supabase"], { encoding: "utf8" }));
const variables = Object.fromEntries(studio.Config.Env.map((entry) => {
  const index = entry.indexOf("=");
  return [entry.slice(0, index), entry.slice(index + 1)];
}));
if (!variables.SUPABASE_ANON_KEY || !variables.SUPABASE_SERVICE_KEY) throw new Error("The isolated Reunion stack is missing its local API credentials.");
const files = process.argv.slice(2);
if (files.some((file) => !/^tests\/[a-z0-9-]+\.mjs$/.test(file))) throw new Error("Only explicit repository test files are allowed.");
const child = spawn(process.execPath, ["--experimental-strip-types", "--test", ...(files.length ? files : ["tests/reunion-e2e.mjs", "tests/payment-publication-e2e.mjs"])], {
  cwd: resolve("."),
  env: {
    PATH: process.env.PATH, HOME: process.env.HOME,
    CARDORA_E2E_ISOLATED: "yes", CARDORA_E2E_SUPABASE_URL: "http://127.0.0.1:55321",
    CARDORA_E2E_SUPABASE_ANON_KEY: variables.SUPABASE_ANON_KEY,
    CARDORA_E2E_SUPABASE_SERVICE_KEY: variables.SUPABASE_SERVICE_KEY,
  },
  stdio: "inherit",
});
child.on("exit", (code) => { process.exitCode = code ?? 1; });
child.on("error", () => { console.error("Could not launch the local test runner."); process.exitCode = 1; });
