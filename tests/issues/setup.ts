// Restarts local Supabase from a copy of the current code, with an empty database, before each run.
// The copy exists because packages/core imports "./x.js" for "./x.ts", which Deno cannot resolve,
// so the functions do not start from the repo as it is. This WIPES the local infralert database.
import { execSync } from "node:child_process";
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { STAGE } from "./stage.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));

export default function setup(): void {
  rmSync(STAGE, { recursive: true, force: true });
  cpSync(join(repo, "supabase"), join(STAGE, "supabase"), {
    recursive: true, filter: (path) => ![".temp", ".branches"].includes(basename(path))
  });
  cpSync(join(repo, "packages"), join(STAGE, "packages"), { recursive: true });
  const core = join(STAGE, "packages", "core");
  for (const name of readdirSync(core).filter((f) => f.endsWith(".ts"))) {
    const path = join(core, name);
    writeFileSync(path, readFileSync(path, "utf8").replace(/(from\s+["']\.\/[\w-]+)\.js(["'])/g, "$1.ts$2"));
  }
  const run = (command: string) => execSync(`supabase ${command} --workdir "${STAGE}"`, { stdio: "inherit" });
  run("stop --no-backup");
  run("start -x studio,imgproxy,logflare,vector,realtime,supavisor,mailpit,postgres-meta");
}
