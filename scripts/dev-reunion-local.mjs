import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const api = "http://127.0.0.1:55321";
const base = "http://127.0.0.1:3001";
const health = await fetch(`${api}/auth/v1/health`, { signal: AbortSignal.timeout(5000) });
if (!health.ok) throw new Error("The existing isolated Supabase stack is not ready.");
const [studio] = JSON.parse(execFileSync("/usr/local/bin/docker", ["inspect", "supabase_studio_reunion-supabase"], { encoding: "utf8" }));
const variables = Object.fromEntries(studio.Config.Env.map(entry => {
  const index = entry.indexOf("=");
  return [entry.slice(0, index), entry.slice(index + 1)];
}));
if (!variables.SUPABASE_ANON_KEY || !variables.SUPABASE_SERVICE_KEY) {
  throw new Error("The isolated stack is missing its local API credentials.");
}

// Exclude production environment files and avoid sharing the running app's Next cache.
const directory = mkdtempSync(join(tmpdir(), "cardora-reunion-manual-"));
try {
  execFileSync("rsync", ["-a", "--exclude=.next", "--exclude=.git", "--exclude=node_modules", "--exclude=.env*",
    "--exclude=test-results", "--exclude=playwright-report", `${process.cwd()}/`, `${directory}/`]);
  symlinkSync(resolve("node_modules"), join(directory, "node_modules"));
  const child = spawn(process.execPath, [join(directory, "node_modules/next/dist/bin/next"), "dev",
    "--webpack", "--hostname", "127.0.0.1", "--port", "3001"], {
    cwd: directory,
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "development",
      NEXT_PUBLIC_SUPABASE_URL: api,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: variables.SUPABASE_ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: variables.SUPABASE_SERVICE_KEY,
      NEXT_PUBLIC_CARDORA_REUNION: "local",
      APP_BASE_URL: base,
    },
    stdio: "inherit",
  });
  const stop = () => child.kill("SIGTERM");
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  console.log(`Reunion manual UI: ${base} | isolated Supabase: ${api}`);
  console.log("Production environment files are excluded. Live payment credentials are not loaded.");
  try {
    const [code] = await once(child, "exit");
    process.exitCode = code ?? 0;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
