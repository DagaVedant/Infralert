// Replays a recorded run through the phone's detector and scores it against the marks (issue #17).
// Unzip the exported run, then: node scripts/replay-run.ts <folder> [--no-speed-gate] [--csv]
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { replayEventsCsv, replayRun, replaySummary, scoreReplay } from "../app/src/lib/runs/replay.ts";
import { runFromCsv } from "../app/src/lib/runs/run.ts";

const args = process.argv.slice(2);
const folder = args.find((a) => !a.startsWith("--"));
if (!folder || !existsSync(join(folder, "imu.csv"))) {
  console.error("Usage: node scripts/replay-run.ts <folder with imu.csv> [--no-speed-gate] [--csv]");
  process.exit(1);
}
const read = (name: string) => (existsSync(join(folder, name)) ? readFileSync(join(folder, name), "utf8") : undefined);
const meta = JSON.parse(read("run.json") ?? "{}");
const name = meta.name ?? basename(resolve(folder));
const run = runFromCsv(
  { imu: read("imu.csv")!, gps: read("gps.csv"), marks: read("marks.csv") },
  { id: name, name, vehicle: meta.vehicle, startedAt: meta.startedAt },
);
const result = replayRun(run, { speedGate: !args.includes("--no-speed-gate") });
const score = scoreReplay(result.detections, run.marks);
console.log(args.includes("--csv") ? replayEventsCsv(run, score) : JSON.stringify(replaySummary(run, result, score), null, 2));
