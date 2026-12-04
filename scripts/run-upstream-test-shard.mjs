// Deterministic exhaustive partition of the existing tests/*.test.mjs suite.
// Run this script on isolated CI runners; no tests are skipped.
import {readdirSync} from "node:fs";
import {resolve} from "node:path";
import {spawnSync} from "node:child_process";
const [indexArg,countArg] = process.argv.slice(2);
const index = Number(indexArg), count = Number(countArg);
if (!Number.isSafeInteger(index) || !Number.isSafeInteger(count) || count < 1 || count > 32 || index < 0 || index >= count) {
  console.error("Usage: node scripts/run-upstream-test-shard.mjs SHARD_INDEX SHARD_COUNT");
  process.exit(2);
}
const all = readdirSync(resolve("tests")).filter(name => name.endsWith(".test.mjs")).sort();
if (!all.length) throw new Error("No upstream test files found");
const selected = all.filter((_, i) => i % count === index).map(name => resolve("tests",name));
if (!selected.length) throw new Error("Empty upstream shard");
console.log(JSON.stringify({shard:index+1,shards:count,selectedFiles:selected.length,allFiles:all.length}));
const child = spawnSync(process.execPath, ["--test","--test-concurrency=2","--test-timeout=90000",...selected],{stdio:"inherit",env:process.env});
if (child.error) throw child.error;
if (child.signal) throw new Error("Test process exited on signal: "+child.signal);
process.exitCode=child.status??1;
